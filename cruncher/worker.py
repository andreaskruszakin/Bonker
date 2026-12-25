"""One private socket per view. Browser output cannot corrupt the protocol."""

import base64
import json
import math
import socket
import sys
import time
from pathlib import Path

from . import media, png
from .wpe import View

PAGE = Path(__file__).with_name("page.js").read_text()
TICK = "await new Promise(r=>requestAnimationFrame(r));return 'ok'"


class Browser:
    def __init__(self, width, height, scale, timeout):
        self.size = width * scale, height * scale
        self.scale = scale
        self.timeout = timeout
        self.view = View(width, height, scale, timeout)
        self.generation = 0
        self.previous = None
        self.sequence = 0
        self.loaded = False
        self.parked = False

    def js(self, op, **args):
        data = json.dumps({"op": op, "args": args, "timeout": self.timeout * 950}, allow_nan=False)
        # Navigation creates a new global. Install the helper once there.
        key = 'globalThis[Symbol.for("cruncher.run")]'
        result = self.view.evaluate(f"return {key}?.({data}) ?? ''")
        if not result:
            result = self.view.evaluate(
                f"{key} = async request => {{{PAGE}\n}};return {key}({data})"
            )
        return json.loads(result)

    def region(self, selector, *, ready=False):
        x, y, w, h = self.js("ready" if ready else "measure", region=selector)
        bounds = (
            max(0, math.floor(x * self.scale)),
            max(0, math.floor(y * self.scale)),
            min(self.size[0], math.ceil((x + w) * self.scale)),
            min(self.size[1], math.ceil((y + h) * self.scale)),
        )
        if bounds[2] <= bounds[0] or bounds[3] <= bounds[1]:
            raise ValueError("Region outside viewport.")
        return bounds

    def image(self, selector, instant):
        if instant:
            if selector:
                raise ValueError("Instant capture requires the full viewport.")
            return self.view.snapshot(), (0, 0, *self.size)

        self.view.track(True)
        try:
            return self.settled(selector)
        finally:
            self.view.track(False)

    def settled(self, selector):
        # A heading often paints before its page. Drain pending draws and
        # compare only the requested rectangle, so unrelated motion can run.
        deadline = time.monotonic() + self.timeout
        box = self.region(selector, ready=True)
        view = self.view
        # An idle page may never submit a buffer after tracking starts.
        # Two missing buffers tell us nothing about the pixels.
        last = view.frame() or view.snapshot()
        stable = 0
        while time.monotonic() < deadline:
            if selector:
                next_box = self.region(selector)
                if next_box != box:
                    box = next_box
                    stable = 0
                    last = view.frame() or view.snapshot()
                    continue
            else:
                view.evaluate(TICK)
            presented = view.frame()
            current = presented or view.snapshot()
            same = current == last
            if selector and not same:
                stride = self.size[0] * 4
                x, y, right, bottom = box
                a, b = current, last
                same = all(
                    a[j * stride + x * 4 : j * stride + right * 4]
                    == b[j * stride + x * 4 : j * stride + right * 4]
                    for j in range(y, bottom)
                )
            stable = stable + 1 if same else 0
            last = current
            if stable >= 2:
                # The first presented buffer can still be blank on a slow
                # renderer. A fresh snapshot is authoritative for a still.
                return (view.snapshot() if presented else current), box
        raise TimeoutError("Pixels kept changing. Choose a stable region.")

    def handle(self, op, args, progress):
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
            self.generation += 1
            return self.js(op, generation=self.generation)
        if op == "click":
            point = self.js(op, **args)
            self.view.click(point["x"], point["y"])
            return dict(clicked=True, **point)
        if op in ("fill", "wait"):
            return self.js(op, **args)
        if op == "changes":
            pixels, full = self.image(None, args.get("instant", False))
            reset = args.get("reset", False) or self.previous is None
            box = full if reset else png.bounds(self.previous, pixels, *self.size)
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
            self.previous = pixels
            self.sequence += 1
            return result
        if op in ("capture", "png"):
            pixels, box = self.image(args.get("region"), args.get("instant", False))
            data = png.encode(pixels, self.size, box)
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
            return media.record(self.view, self.size, progress=progress, **args)
        raise ValueError(f"Unknown operation {op}")


def main():
    fd, w, h, scale, timeout = sys.argv[1:]
    with socket.socket(fileno=int(fd)) as sock:
        sock.set_inheritable(False)

        def send(**fields):
            sock.sendall(json.dumps(fields, allow_nan=False).encode() + b"\n")

        try:
            browser = Browser(int(w), int(h), int(scale), float(timeout))
        except (RuntimeError, OSError, ValueError) as exc:
            send(error=str(exc))
            return
        try:
            send(result=True)
            with sock.makefile("rb") as reader:
                for line in reader:
                    op, args = json.loads(line)
                    try:
                        result = browser.handle(op, args, lambda index: send(progress=index))
                    except Exception as exc:  # noqa: BLE001 - serialize failures at the IPC boundary
                        send(error=str(exc))
                    else:
                        send(result=result)
        finally:
            browser.view.close()


if __name__ == "__main__":
    main()
