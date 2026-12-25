"""Time the same ten trusted clicks, including the first full image in both runs."""

import argparse
import base64
import json
from io import BytesIO
from time import perf_counter

from compare import COUNTER, usage
from idle import cpu_sample
from PIL import Image, ImageChops

from cruncher import Session


def run(page, patches, settled):
    page.open(COUNTER)
    cpu = cpu_sample(page.process.pid)
    start = perf_counter()
    results = []
    for step in range(1, 11):
        (button,) = page.inspect()["controls"]
        page.click(button["id"])
        page.wait("#value", str(step))
        results.append(
            page.changes(instant=not settled)
            if patches
            else page.request("png", instant=not settled)
        )
    elapsed = (perf_counter() - start) * 1000
    end = cpu_sample(page.process.pid)
    if cpu.keys() != end.keys():
        raise RuntimeError("Process tree changed during measurement")
    cost = sum(end[pid] - cpu[pid] for pid in cpu) / 1e6
    stats = {
        "ms": round(elapsed, 2),
        "worker_cpu_ms": round(cost, 2),
        "pss_mib": usage(page.process.pid, True),
    }
    return stats, results


def decode(data):
    return Image.open(BytesIO(base64.b64decode(data, validate=True))).convert("RGB")


def trial(page, index, *, settled=False):
    measurements = {}
    results = {}
    for kind in ["full", "patch"] if index % 2 else ["patch", "full"]:
        measurements[kind], results[kind] = run(page, kind == "patch", settled)
    canvas = Image.new("RGB", (page.width * page.scale, page.height * page.scale))
    previous = None
    for step, (full, patch) in enumerate(
        zip(results["full"], results["patch"], strict=True), 1
    ):
        if (
            patch["base"] != previous
            or not patch["bytes"]
            or (patch["width"], patch["height"]) != canvas.size
        ):
            raise ValueError(f"Missing change at step {step}")
        previous = patch["frame"]
        canvas.paste(decode(patch["png"]), patch["bounds"])
        reference = decode(full)
        if (
            canvas.size != reference.size
            or ImageChops.difference(canvas, reference).getbbox()
        ):
            raise ValueError(f"Reconstructed pixels differ at step {step}")
    measurements["full"]["png_bytes"] = sum(
        len(base64.b64decode(p)) for p in results["full"]
    )
    measurements["patch"]["png_bytes"] = sum(p["bytes"] for p in results["patch"])
    return dict(trial=index, settled=settled, verified_steps=step, **measurements)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("rounds", type=int, nargs="?", default=10)
    parser.add_argument(
        "--settled", action="store_true", help="wait for stable pixels on each step"
    )
    args = parser.parse_args()
    with Session(800, 450, 2) as page:
        for index in range(args.rounds):
            print(json.dumps(trial(page, index, settled=args.settled)), flush=True)
