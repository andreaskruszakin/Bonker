"""Keep native libraries and tab state inside one process per job."""

import json
import math
import os
import socket
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit


class BonkError(RuntimeError):
    """The operation failed or exceeded its time budget."""


MAX_CHECKS = 32
STOPPED = "WebKit worker stopped. Start a new session, or check the runtime with bonker doctor."


def validate_checks(checks, *, instant=False):
    if instant:
        raise ValueError("Checked captures require settled pixels. Omit instant.")
    if not isinstance(checks, list) or not 1 <= len(checks) <= MAX_CHECKS:
        raise ValueError(f"Expected 1 to {MAX_CHECKS} checks.")
    for index, check in enumerate(checks, 1):
        if (
            not isinstance(check, dict)
            or check.keys() - {"selector", "text", "exact"}
            or not isinstance(check.get("selector"), str)
            or not check["selector"].strip()
            or not isinstance(check.get("text", ""), str)
            or not isinstance(check.get("exact", False), bool)
            or ("exact" in check and "text" not in check)
        ):
            raise ValueError(f"Invalid check {index}. Use selector, optional text and exact.")


def runtime():
    if not sys.platform.startswith("linux") or sys.byteorder != "little":
        raise BonkError("Bonker needs little-endian Linux.")
    cache = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache"))
    browsers = Path(os.environ.get("PLAYWRIGHT_BROWSERS_PATH", cache / "ms-playwright"))
    custom = os.environ.get("BONKER_WPE") or os.environ.get("CRUNCHER_WPE")
    root = Path(custom or browsers / "webkit-2413/minibrowser-wpe").resolve()
    for path in ["bin/WPEWebProcess", "bin/WPENetworkProcess", "lib/libWPEWebKit-2.0.so.1"]:
        if not (root / path).is_file():
            raise BonkError(
                f"Missing {root / path}. Run npx -y playwright@1.66.1 install webkit "
                "or set BONKER_WPE to the minibrowser-wpe directory."
            )
    return root


def environment():
    root = runtime()
    env = os.environ.copy()
    for key in ("DISPLAY", "WAYLAND_DISPLAY", "LD_PRELOAD"):
        env.pop(key, None)
    env.update(
        WEBKIT_EXEC_PATH=str(root / "bin"),
        WEBKIT_INJECTED_BUNDLE_PATH=str(root / "lib"),
        WEBKIT_INSPECTOR_RESOURCES_PATH=str(root / "share"),
        LD_LIBRARY_PATH=f"{root}/lib:{root}/sys/lib",
        WPE_PLATFORM="headless",
        WEBKIT_SKIA_ENABLE_CPU_RENDERING="1",
        WEBKIT_FORCE_COMPLEX_TEXT="1",
        LP_NUM_THREADS="2",
    )
    return env


def address(source):
    text = os.fspath(source)
    parts = urlsplit(text)
    if parts.scheme in ("http", "https") and parts.hostname:
        return text
    if not parts.scheme and Path(text).is_file():
        return Path(text).resolve().as_uri()
    raise BonkError("Expected an HTML file that exists or a URL that starts with http://.")


class Session:
    """Use as a context manager. One request at a time, one ephemeral view."""

    def __init__(
        self, width=1280, height=720, scale=1, timeout=10, *, reduced_motion=False, low_memory=False
    ):
        if not isinstance(reduced_motion, bool):
            raise TypeError("reduced_motion must be a boolean.")
        if not isinstance(low_memory, bool):
            raise TypeError("low_memory must be a boolean.")
        if any(type(n) is not int or n < 1 for n in (width, height, scale)):
            raise ValueError("Viewport dimensions and scale must be positive integers.")
        if scale > 3 or max(width, height) * scale > 8192 or width * height * scale**2 > 16777216:
            raise ValueError("Maximum scale 3, 8192 pixels per side, 16 megapixels.")
        if not math.isfinite(timeout) or not 0 < timeout <= 300:
            raise ValueError("Timeout must be between 0 and 300 seconds.")
        self.timeout = timeout
        self.width, self.height, self.scale = width, height, scale
        env = environment()
        self.sock, child = socket.socketpair()
        self.sock.settimeout(timeout + 2)
        try:
            self.process = subprocess.Popen(
                [
                    sys.executable,
                    "-m",
                    "bonker.worker",
                    str(child.fileno()),
                    str(width),
                    str(height),
                    str(scale),
                    str(timeout),
                    "reduce" if reduced_motion else "default",
                    "low" if low_memory else "default",
                ],
                # Resolve -m against the same package as the client. A source
                # checkout in the caller's cwd can lack the installed native module.
                cwd=Path(__file__).resolve().parent.parent,
                env=env,
                pass_fds=(child.fileno(),),
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
            )
        except BaseException:
            self.sock.close()
            raise
        finally:
            child.close()
        self.reader = self.sock.makefile("rb")
        try:
            self._receive()
        except BaseException:
            self.close()
            raise

    def _receive(self):
        while True:
            try:
                line = self.reader.readline()
            except TimeoutError as exc:
                self.close()
                raise BonkError("Browser stopped responding. Session closed.") from exc
            except ConnectionResetError:
                line = b""
            if not line:
                self.close()
                raise BonkError(STOPPED)
            reply = json.loads(line)
            if "progress" in reply:
                continue
            if "error" in reply:
                raise BonkError(reply["error"])
            return reply["result"]

    def request(self, op, **args):
        if self.sock.fileno() < 0:
            raise BonkError("Session closed.")
        if op == "wait_all" or (op in ("capture", "png") and "checks" in args):
            validate_checks(args.get("checks"), instant=args.get("instant", False))
        message = json.dumps([op, args], allow_nan=False)
        try:
            self.sock.sendall(message.encode() + b"\n")
        except (BrokenPipeError, ConnectionResetError) as exc:
            self.close()
            raise BonkError(STOPPED) from exc
        return self._receive()

    def open(self, source):
        return self.request("open", url=address(source))

    def inspect(self):
        return self.request("inspect")

    def click(self, target):
        return self.request("click", target=target)

    def scroll(self, target):
        """Bring an element to the middle of the viewport."""
        return self.request("scroll", target=target)

    def fill(self, target, value):
        return self.request("fill", target=target, value=value)

    def wait(self, selector, text=None):
        return self.request("wait", selector=selector, text=text)

    def wait_all(self, checks):
        """Require every selector and text check to match in one document sample."""
        return self.request("wait_all", checks=checks)

    def capture(self, path, *, region=None, instant=False, checks=None):
        return self.request(
            "capture",
            path=str(Path(path).absolute()),
            region=region,
            instant=instant,
            **({"checks": checks} if checks is not None else {}),
        )

    def changes(self, *, reset=False, instant=False):
        """Get a full PNG, then just the changed rectangle in subsequent calls."""
        if type(reset) is not bool or type(instant) is not bool:
            raise ValueError("reset and instant must be booleans.")
        return self.request("changes", reset=reset, instant=instant)

    def record(self, path, *, frames, fps=60, crf=14):
        return self.request(
            "record", path=str(Path(path).absolute()), frames=frames, fps=fps, crf=crf
        )

    def close(self):
        if self.sock.fileno() < 0:
            return
        self.reader.close()
        self.sock.close()
        try:
            self.process.wait(timeout=1)
        except subprocess.TimeoutExpired:
            self.process.terminate()
            try:
                self.process.wait(timeout=1)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
