"""Time the same ten trusted clicks, including the first full image in both runs."""

import base64
import json
import sys
from io import BytesIO
from time import perf_counter

from compare import COUNTER, usage
from PIL import Image, ImageChops

from cruncher import Session


def run(page, patches):
    page.open(COUNTER)
    cpu = usage(page.process.pid)
    start = perf_counter()
    results = []
    for step in range(1, 11):
        (button,) = page.inspect()["controls"]
        page.click(button["id"])
        page.wait("#value", str(step))
        results.append(page.changes(instant=True) if patches else page.request("png", instant=True))
    elapsed = (perf_counter() - start) * 1000
    cost = usage(page.process.pid) - cpu
    stats = {"ms": round(elapsed, 2), "worker_cpu_ms": round(cost, 2)}
    return stats, results


def decode(data):
    return Image.open(BytesIO(base64.b64decode(data, validate=True))).convert("RGB")


def trial(page, index):
    measurements = {}
    results = {}
    for kind in ["full", "patch"] if index % 2 else ["patch", "full"]:
        measurements[kind], results[kind] = run(page, kind == "patch")
    canvas = Image.new("RGB", (1600, 900))
    previous = None
    for step, (full, patch) in enumerate(zip(results["full"], results["patch"], strict=True), 1):
        if patch["base"] != previous or not patch["bytes"]:
            raise ValueError(f"Missing change at step {step}")
        previous = patch["frame"]
        canvas.paste(decode(patch["png"]), patch["bounds"])
        if ImageChops.difference(canvas, decode(full)).getbbox():
            raise ValueError(f"Reconstructed pixels differ at step {step}")
    measurements["full"]["png_bytes"] = sum(len(base64.b64decode(p)) for p in results["full"])
    measurements["patch"]["png_bytes"] = sum(p["bytes"] for p in results["patch"])
    return dict(trial=index, verified_steps=step, **measurements)


if __name__ == "__main__":
    with Session(800, 450, 2) as page:
        for index in range(int(sys.argv[1]) if len(sys.argv) > 1 else 10):
            print(json.dumps(trial(page, index)), flush=True)
