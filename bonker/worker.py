"""One private socket per view. Browser output cannot corrupt the protocol."""

import base64
import ctypes
import json
import math
import socket
import sys
import time
from pathlib import Path

from . import media, png
from .wpe import DocumentChanged, PageError, View

PAGE = Path(__file__).with_name("page.js").read_text()
# These only read the page, so they can start again on the page that replaced it.
RESUMABLE = {"inspect", "wait", "wait_all", "changes", "capture", "png"}
TICK = "await new Promise(r=>requestAnimationFrame(r));return 'ok'"


class Browser:
    def __init__(self, width, height, scale, timeout, *, reduced_motion=False, low_memory=False):
        self.size = width * scale, height * scale
        self.scale = scale
        self.timeout = timeout
        self.until = math.inf
        self.low_memory = low_memory
        self.view = View(
            width, height, scale, timeout, reduced_motion=reduced_motion, low_memory=low_memory
        )
        self.generation = 0
        self.previous = None
        self.sequence = 0
        self.loaded = False
        self.parked = False

    def js(self, op, **args):
        left = min(self.timeout, max(0, self.until - time.monotonic()))
        data = json.dumps({"op": op, "args": args, "timeout": left * 950}, allow_nan=False)
        # Navigation creates a new global. Install the helper once there.
        key = 'globalThis[Symbol.for("bonker.run")]'
        result = self.view.evaluate(f"return {key}?.({data}) ?? ''")
        if not result:
            result = self.view.evaluate(
                f"{key} = async request => {{{PAGE}\n}};return {key}({data})"
            )
        return json.loads(result)

    def region(self, selector, *, ready=False, checks=None):
        x, y, w, h = self.js("ready" if ready else "measure", region=selector, checks=checks)
        bounds = (
            max(0, math.floor(x * self.scale)),
            max(0, math.floor(y * self.scale)),
            min(self.size[0], math.ceil((x + w) * self.scale)),
            min(self.size[1], math.ceil((y + h) * self.scale)),
        )
        if bounds[2] <= bounds[0] or bounds[3] <= bounds[1]:
            raise ValueError("Region outside viewport.")
        return bounds

    def sample(self, box, previous=None):
        if box == (0, 0, *self.size):
            return self.view.snapshot(previous=previous, retain=True)

        # Copy only the selected rows while WebKit owns the full export.
        # Adjacent animation must neither hold up the crop nor enter the PNG.
        def crop(pixels):
            left, top, right, bottom = box
            stride = self.size[0] * 4
            data = memoryview(pixels).cast("B")
            row_bytes = (right - left) * 4
            start = top * stride + left * 4
            offsets = range(start, start + (bottom - top) * stride, stride)
            # startswith compares a buffer at an offset without copying
            # either row. A matching second capture needs no second crop.
            if previous is not None and all(
                previous.startswith(data[pos : pos + row_bytes], i * row_bytes)
                for i, pos in enumerate(offsets)
            ):
                return previous
            return b"".join(data[pos : pos + row_bytes] for pos in offsets)

        return self.view.snapshot(encode=crop)

    def image(self, selector, instant, *, checks=None):
        if instant:
            if selector:
                raise ValueError("Instant capture requires the full viewport.")
            return self.view.snapshot(previous=self.previous, retain=True), (0, 0, *self.size)

        deadline = min(time.monotonic() + self.timeout, self.until)
        box = self.region(selector, ready=True, checks=checks)
        view = self.view
        last = self.sample(box, None if selector else self.previous)
        initial = view.presentations
        ticks = 0
        stable = 0
        changed = False
        try:
            while time.monotonic() < deadline:
                ticks += 1
                if selector or checks:
                    next_box = self.region(selector, checks=checks)
                    if next_box != box:
                        box = next_box
                        stable = 0
                        last = self.sample(box)
                        ticks = 0
                        initial = view.presentations
                        continue
                else:
                    view.evaluate(TICK)
                # A non-composited paint sends no presentation signal. In that
                # mode we must sample the middle frame to detect a two-frame cycle.
                if not self.low_memory and ticks == 1 and initial == view.presentations:
                    continue
                current = self.sample(box, last)
                same = current == last
                last = current
                if same:
                    stable += 1
                    if stable >= 2 or (
                        not self.low_memory and ticks >= 2 and initial == view.presentations
                    ):
                        return current, box
                else:
                    changed = True
                    stable = ticks = 0
                    initial = view.presentations
        except TimeoutError:
            # The budget ran out inside a step. Say why if the page never held still.
            if not changed:
                raise
        raise TimeoutError("Pixels kept changing. Choose a stable region.")

    def handle(self, op, args, progress):
        # Retries and multi-step commands share one budget. The client gives up
        # two seconds after it.
        self.until = math.inf if op == "record" else time.monotonic() + self.timeout
        self.view.until = self.until
        while True:
            try:
                return self.perform(op, args, progress)
            except DocumentChanged as exc:
                # The page moved on by itself, such as a redirect after login.
                self.previous = None
                if op not in RESUMABLE:
                    raise DocumentChanged("The page changed. Inspect it again.") from exc

    def perform(self, op, args, progress):
        if op == "park" and self.parked:
            return {"parked": True}
        if self.parked:
            self.view.wake()
            self.parked = False
        if op == "open":
            self.previous = None
            self.loaded = False
            self.view.open(args["url"])
            self.loaded = True
            return self.js("open")
        if not self.loaded:
            raise ValueError("Open a page first.")
        if op == "inspect":
            self.generation = max(self.generation + 1, args.get("generation", 0))
            return self.js(op, generation=self.generation)
        if op == "click":
            point = self.js(op, **args)
            self.view.move(**point)
            link = self.js("checkPress", **point)
            self.loaded = False
            navigated = self.view.press(**point)
            if link and not navigated:
                try:
                    navigated = self.js("checkLink")
                except DocumentChanged:
                    navigated = True
            if navigated:
                try:
                    if self.view.wait_for_document():
                        self.previous = None
                except PageError as exc:
                    # The error page is what a person would see, so the agent
                    # can read it. Other failures leave the previous page up.
                    self.loaded = True
                    self.previous = None
                    raise PageError(f"{exc}. The page it returned is open.") from exc
            self.loaded = True
            return dict(clicked=True, **point)
        if op in ("fill", "scroll", "wait", "wait_all"):
            return self.js(op, **args)
        if op == "changes":
            pixels, full = self.image(None, args.get("instant", False))
            reset = args.get("reset", False) or self.previous is None
            if reset:
                box = full
            elif pixels is self.previous:
                box = None
            else:
                box = png.bounds(self.previous, pixels, *self.size)
            result = {
                "frame": self.sequence + 1,
                "base": None if reset else self.sequence,
                "width": self.size[0],
                "height": self.size[1],
                "bounds": box,
                "bytes": 0,
            }
            if box:
                data = png.encode(pixels, self.size, box)
                result["bytes"] = len(data)
                result["png"] = base64.b64encode(data).decode()
                # Advance the owned baseline only after encoding succeeds.
                # A single slice copies the changed rows without a Python loop.
                if self.previous is None:
                    self.previous = (ctypes.c_ubyte * len(pixels)).from_buffer_copy(pixels)
                elif pixels is not self.previous:
                    stride = self.size[0] * 4
                    rows = slice(box[1] * stride, box[3] * stride)
                    memoryview(self.previous).cast("B")[rows] = memoryview(pixels).cast("B")[rows]
            self.sequence += 1
            return result
        if op in ("capture", "png"):
            selector, instant = args.get("region"), args.get("instant", False)
            checks = args.get("checks")
            if type(instant) is not bool:
                raise ValueError("instant must be a boolean.")
            if instant and not selector:
                box = (0, 0, *self.size)
                data = self.view.snapshot(encode=lambda raw: png.encode(raw, self.size, box))
            else:
                pixels, box = self.image(selector, instant, checks=checks)
                if checks:
                    # Never wait for a later recovery to validate an older image.
                    self.js("verifyCapture", checks=checks)
                size = box[2] - box[0], box[3] - box[1]
                data = png.encode(pixels, size, (0, 0, *size), allow_flat=size == self.size)
            if op == "capture":
                with media.output(args["path"], ".png") as tmp:
                    tmp.write_bytes(data)
                return {
                    "path": args["path"],
                    "width": box[2] - box[0],
                    "height": box[3] - box[1],
                    "bytes": len(data),
                }
            return base64.b64encode(data).decode()
        if op == "park":
            self.view.park()
            self.parked = True
            return {"parked": True}
        if op == "record":
            return media.record(
                self.view, self.size, progress=progress, timeout=self.timeout, **args
            )
        raise ValueError(f"Unknown operation {op}")


def main():
    fd, w, h, scale, timeout, motion, memory = sys.argv[1:]
    with socket.socket(fileno=int(fd)) as sock:
        sock.set_inheritable(False)

        def send(**fields):
            sock.sendall(json.dumps(fields, allow_nan=False).encode() + b"\n")

        try:
            browser = Browser(
                int(w),
                int(h),
                int(scale),
                float(timeout),
                reduced_motion=motion == "reduce",
                low_memory=memory == "low",
            )
        except (RuntimeError, OSError, ValueError) as exc:
            send(error=str(exc))
            return
        try:
            send(result=True)
            with sock.makefile("rb") as reader:
                while True:
                    browser.view.run_until_readable(sock.fileno())
                    line = reader.readline()
                    if not line:
                        break
                    op, args = json.loads(line)
                    try:
                        result = browser.handle(op, args, lambda index: send(progress=index))
                    except Exception as exc:  # noqa: BLE001 - serialize failures at the IPC boundary
                        send(error=str(exc))
                    else:
                        if isinstance(result, dict) and browser.view.notices:
                            result["notices"] = browser.view.notices
                            browser.view.notices = []
                        send(result=result)
                        del result  # Do not retain a large inline image until the next request.
        finally:
            browser.view.close()


if __name__ == "__main__":
    main()
