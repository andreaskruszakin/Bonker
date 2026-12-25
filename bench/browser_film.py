"""Compare actual Playwright screenshot pipes with the timed WPE launch film."""

import hashlib
import json
import os
import select
import subprocess as sp
import sys
import tempfile
import time
from pathlib import Path

import fidelity
from compare import usage

import film

BROWSERS = ("chromium", "chromium-fast", "webkit")


def stream(kind, command, *, timed=False):
    # Send PNGs straight from Node to FFmpeg. The control channel carries
    # only frame times and receipts. WebKit also keeps the original PNGs.
    source = Path("film/reference.html").resolve().as_uri()
    read_fd, write_fd = os.pipe()
    options = {"viewport": [1920, 1080, 2], "filmFd": write_fd}
    driver = ["node", "bench/driver.cjs", kind, source, json.dumps(options)]
    receipts = []
    with (
        os.fdopen(read_fd, "rb") as pipe,
        os.fdopen(write_fd, "wb") as writer,
        sp.Popen(driver, pass_fds=(write_fd,), stdin=sp.PIPE, stdout=sp.PIPE, text=True) as browser,
    ):
        writer.close()

        def ask(**params):
            if params:
                print(json.dumps(params), file=browser.stdin, flush=True)
            if not select.select([browser.stdout], [], [], 60)[0]:
                raise TimeoutError(f"{kind} stopped responding")
            line = browser.stdout.readline()
            if not line:
                raise RuntimeError(f"{kind} stopped after {len(receipts)} frames")
            return json.loads(line)["result"]

        version = ask()["version"]
        start_cpu = usage(os.getpid()) + film.cpu()
        start = time.perf_counter()
        with sp.Popen(command, stdin=pipe) as encoder:
            pipe.close()
            try:
                for index in range(film.FRAMES):
                    receipts.append(ask(op="frame", seconds=index / film.FPS))
                    if timed and (index == 0 or (index + 1) % 16 == 0 or index + 1 == film.FRAMES):
                        print("sample", flush=True)
                ask(op="finish")
                if encoder.wait(timeout=30):
                    raise RuntimeError("FFmpeg failed")
            finally:
                if encoder.poll() is None:
                    encoder.kill()
        elapsed = (time.perf_counter() - start) * 1000
        cost = usage(os.getpid()) + film.cpu() - start_cpu
        browser.stdin.close()
        if browser.wait(timeout=15):
            raise RuntimeError("Browser failed")
    if timed:
        print(json.dumps([elapsed, cost]))
    return {
        "version": version,
        "hashes": [row["hash"] for row in receipts],
        "retries": sum(row["retries"] for row in receipts),
    }


def copy_pngs(folder, name):
    return ["-map", "0:v", "-c:v", "copy", "-start_number", "0", folder / f"{name}-%d.png"]


def webkit_quality(movie, first):
    # A second WebKit process can paint differently. Score only the exact
    # PNG packets from the timed pass, verified against Node's frame hashes.
    from PIL import Image, ImageChops

    folder = movie.parent

    def original(command):
        with sp.Popen(command, stdin=sp.PIPE) as scorer:
            for index, digest in enumerate(first["hashes"]):
                data = (folder / f"original-{index}.png").read_bytes()
                if hashlib.sha256(data).hexdigest() != digest:
                    raise ValueError(f"Wrong source packet at frame {index}")
                scorer.stdin.write(data)
            scorer.stdin.close()
            if scorer.wait(timeout=30):
                raise RuntimeError("FFmpeg scoring failed")

    quality = fidelity.measure(movie, png_reference=original)
    command = [
        "ffmpeg",
        "-nostdin",
        "-v",
        "error",
        "-f",
        "image2pipe",
        "-c:v",
        "png",
        "-i",
        "pipe:0",
    ]
    second = stream("webkit", command + copy_pngs(folder, "replay"))
    changed = {}
    for index, (a, b) in enumerate(zip(first["hashes"], second["hashes"], strict=True)):
        if a == b:
            continue
        with (
            Image.open(folder / f"original-{index}.png") as one,
            Image.open(folder / f"replay-{index}.png") as two,
        ):
            diff = ImageChops.difference(one.convert("RGBA"), two.convert("RGBA"))
            changed[index] = diff.getbbox(alpha_only=False)
    return quality, changed


def compare(kind, folder):
    movie = folder / f"{kind}.mp4"
    stats = film.measure(kind, 0, folder, driver=__file__ if kind in BROWSERS else None)
    if kind in BROWSERS:
        first = json.loads(movie.with_suffix(".json").read_text())

        def reference(command):
            second = stream(kind, command)
            if first["version"] != second["version"] or first["hashes"] != second["hashes"]:
                raise ValueError("The reference render changed before scoring")

        stats.update(version=first["version"], retries=first["retries"])
        if kind == "webkit":
            quality, stats["replay_differences"] = webkit_quality(movie, first)
        else:
            quality = fidelity.measure(movie, png_reference=reference)
    else:
        if movie.read_bytes() != fidelity.MASTER.read_bytes():
            raise ValueError("WPE render differs from the master")
        quality = json.loads(sp.check_output([sys.executable, "bench/fidelity.py"]))
    return {**stats, "quality": quality}


if __name__ == "__main__":
    if (film.SCALE, film.FRAMES, film.FPS) != (2, 480, 60):
        raise SystemExit("Set FILM_SCALE=2 FILM_FRAMES=480 FILM_FPS=60")
    if len(sys.argv) == 3 and sys.argv[1] in BROWSERS:
        output = Path(sys.argv[2])
        command = film.pipe_command(output, "png")
        if sys.argv[1] == "webkit":
            command.extend(copy_pngs(output.parent, "original"))
        receipt = stream(sys.argv[1], command, timed=True)
        output.with_suffix(".json").write_text(json.dumps(receipt))
    else:
        modes = os.getenv("FILM_PATHS", "hidden,socket,chromium-fast,chromium,webkit").split(",")
        if len(set(modes)) != len(modes) or not set(modes) <= {"hidden", "socket", *BROWSERS}:
            raise SystemExit("Choose distinct supported film paths")
        with tempfile.TemporaryDirectory() as folder:
            for kind in modes:
                print(f"Rendering and scoring {kind}", file=sys.stderr, flush=True)
                print(json.dumps(compare(kind, Path(folder))), flush=True)
