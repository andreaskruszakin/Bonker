"""Time verified switches on a trusted site. Keep private URLs and images local."""

import argparse
import json
import os
import subprocess
import tempfile
from pathlib import Path
from statistics import mean, median, quantiles

from compare import now, usage
from PIL import Image, ImageChops


def run(exe, config, root, cycles, reference):
    width, height, scale = config["viewport"]
    command = [
        exe,
        "session",
        config["url"],
        "--width",
        str(width),
        "--height",
        str(height),
        "--scale",
        str(scale),
    ]
    if config.get("reduced_motion"):
        command.append("--reduced-motion")
    proc = subprocess.Popen(
        command, cwd=root, text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE
    )

    def ask(op=None, **params):
        if op:
            print(json.dumps({"op": op, **params}), file=proc.stdin, flush=True)
        reply = json.loads(proc.stdout.readline())
        if "error" in reply:
            raise RuntimeError(reply["error"])
        return reply["result"]

    files = []
    times = []
    try:
        ask()
        ask("wait", **config["ready"])
        start_cpu = usage(proc.pid)
        for cycle in range(cycles):
            for i, step in enumerate(config["steps"]):
                path = root / f"{cycle}-{i}.png"
                start = now()
                targets = [x for x in ask("inspect")["controls"] if x["name"] == step["name"]]
                if len(targets) != 1:
                    raise ValueError("Expected one matching navigation control")
                ask("click", target=targets[0]["id"])
                for condition in step["wait"]:
                    ask("wait", **condition)
                ask("capture", path=str(path))
                times.append(round(now() - start, 2))
                files.append((i, path))
        cpu = usage(proc.pid) - start_cpu
        memory = usage(proc.pid, True)
    finally:
        proc.stdin.close()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
            raise

    changes = []
    for i, path in files:
        with Image.open(path) as image:
            if image.size != (width * scale, height * scale):
                raise ValueError("Unexpected capture dimensions")
            rgb = image.convert("RGB")
        diff = ImageChops.difference(reference.setdefault(i, rgb), rgb)
        bounds = diff.getbbox()
        if bounds:
            changes.append(bounds)
        if "ignore" in config:
            diff.paste((0, 0, 0), tuple(config["ignore"]))
        if diff.getbbox():
            raise ValueError(f"Unexpected change in step {i} at {diff.getbbox()}")
    return {
        "switch_ms": times,
        "median_ms": round(median(times), 2),
        "cpu_ms": cpu,
        "pss_mib": memory,
        "png_bytes": sum(p.stat().st_size for _, p in files),
        "changed_bounds": changes,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("config", type=Path)
    parser.add_argument("--rounds", type=int, default=4)
    parser.add_argument("--cycles", type=int, default=4)
    args = parser.parse_args()
    config = json.loads(args.config.read_text())
    if args.rounds < 1 or args.cycles < 2 or len(config["steps"]) < 2:
        parser.error("Set at least one round, two cycles and two steps")
    builds = {"current": "cruncher"}
    if "CRUNCHER_BASELINE" in os.environ:
        builds["baseline"] = os.environ["CRUNCHER_BASELINE"]
    # Share one reference per step across all runs and installations, so a
    # consistent rendering regression in either build cannot pass unnoticed.
    reference = {}
    latencies = {label: [] for label in builds}
    with tempfile.TemporaryDirectory() as folder:
        for index in range(args.rounds):
            for label in builds if index % 2 else reversed(builds):
                result = run(builds[label], config, Path(folder), args.cycles, reference)
                latencies[label].extend(result["switch_ms"])
                print(json.dumps({"build": label, "round": index, **result}), flush=True)
    for label, times in latencies.items():
        print(
            json.dumps(
                {
                    "summary": label,
                    "switches": len(times),
                    "mean_ms": round(mean(times), 2),
                    "median_ms": round(median(times), 2),
                    "p95_ms": round(quantiles(times, n=20, method="inclusive")[-1], 2),
                    "max_ms": max(times),
                }
            )
        )
