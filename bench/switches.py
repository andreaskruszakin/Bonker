"""Time verified switches on a trusted site. Keep private URLs and images local."""

import argparse
import json
import os
import subprocess
import tempfile
from pathlib import Path
from statistics import mean, median, quantiles

from compare import now, usage, worker_peak
from PIL import Image, ImageChops


def run(
    exe,
    config,
    root,
    cycles,
    reference,
    browser=None,
    *,
    together=False,
    region=None,
    low_memory=False,
    state_only=False,
):
    width, height, scale = config["viewport"]
    if browser:
        options = {
            "viewport": config["viewport"],
            "reduced_motion": config.get("reduced_motion", False),
        }
        command = [
            "node",
            Path(__file__).with_name("driver.cjs").resolve(),
            browser,
            config["url"],
            json.dumps(options),
        ]
    else:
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
        if low_memory:
            command.append("--low-memory")
    launched = now()
    proc = subprocess.Popen(
        command, cwd=root, text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE
    )

    def ask(op=None, **params):
        if op:
            print(json.dumps({"op": op, **params}), file=proc.stdin, flush=True)
        line = proc.stdout.readline()
        if not line:
            raise RuntimeError(f"{browser or 'Cruncher'} stopped during {op or 'startup'}")
        reply = json.loads(line)
        if "error" in reply:
            raise RuntimeError(reply["error"])
        return reply["result"]

    files = []
    times = []
    capture_options = {"region": region} if region else {}
    crop_stats = {}
    try:
        ask()
        ask("wait", **config["ready"])
        ready_ms = now() - launched
        start_cpu = usage(proc.pid)
        semantic = []
        for cycle in range(cycles):
            for i, step in enumerate(config["steps"]):
                path = root / f"{cycle}-{i}.png"
                start = now()
                targets = [x for x in ask("inspect")["controls"] if x["name"] == step["name"]]
                if len(targets) != 1:
                    raise ValueError("Expected one matching navigation control")
                ask("click", target=targets[0]["id"])
                if together:
                    ask("wait_all", checks=step["wait"])
                else:
                    for condition in step["wait"]:
                        ask("wait", **condition)
                semantic.append(round(now() - start, 2))
                if state_only:
                    times.append(semantic[-1])
                    continue
                shot = ask("capture", path=str(path), **capture_options)
                times.append(round(now() - start, 2))
                size = (
                    (shot["width"], shot["height"]) if region else (width * scale, height * scale)
                )
                files.append((i, path, size))
        cpu = usage(proc.pid) - start_cpu
        memory = usage(proc.pid, True)
        if region:
            crop_stats = {
                "worker_peak_rss_mib": worker_peak(proc.pid),
                "crop_sizes": [size for _, _, size in files],
            }
    finally:
        proc.stdin.close()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
            raise
    if proc.returncode != 0:
        raise RuntimeError(f"{browser or 'Cruncher'} did not exit cleanly")

    changes = []
    for i, path, size in files:
        with Image.open(path) as image:
            if image.size != size or (i in reference and reference[i].size != size):
                raise ValueError("Unexpected capture dimensions")
            rgb = image.convert("RGB")
        diff = ImageChops.difference(reference.setdefault(i, rgb), rgb)
        bounds = diff.getbbox()
        if bounds:
            changes.append(bounds)
        if not region and "ignore" in config:
            diff.paste((0, 0, 0), tuple(config["ignore"]))
        if diff.getbbox():
            raise ValueError(f"Unexpected change in step {i} at {diff.getbbox()}")
    return {
        "together": together,
        "state_only": state_only,
        "ready_ms": round(ready_ms, 2),
        "state_ms": semantic,
        "switch_ms": times,
        "median_ms": round(median(times), 2),
        "cpu_ms": cpu,
        "pss_mib": memory,
        "png_bytes": sum(p.stat().st_size for _, p, _ in files),
        **crop_stats,
        "changed_bounds": changes,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("config", type=Path)
    parser.add_argument("--rounds", type=int, default=4)
    parser.add_argument("--cycles", type=int, default=4)
    parser.add_argument("--together", action="store_true", help="require one consistent page state")
    parser.add_argument(
        "--compare-memory", action="store_true", help="also run Cruncher with --low-memory"
    )
    parser.add_argument(
        "--state-only", action="store_true", help="verify page state without screenshots"
    )
    parser.add_argument(
        "--region", help="compare the visible part of a selector in two Cruncher builds"
    )
    parser.add_argument(
        "--browsers",
        action="store_true",
        help="include Playwright Chromium, tuned Chromium and WebKit",
    )
    args = parser.parse_args()
    if args.region and args.browsers:
        parser.error("Region checks support Cruncher only. Omit --browsers.")
    if args.region and args.state_only:
        parser.error("State-only runs cannot capture a region.")
    config = json.loads(args.config.read_text())
    if args.rounds < 1 or args.cycles < 2 or len(config["steps"]) < 2:
        parser.error("Set at least one round, two cycles and two steps")
    builds = {"current": "cruncher"}
    if args.compare_memory:
        builds["low-memory"] = "cruncher"
    if "CRUNCHER_BASELINE" in os.environ:
        builds["baseline"] = os.environ["CRUNCHER_BASELINE"]
    browsers = ["chromium-fast", "webkit", "chromium"] if args.browsers else []
    order = [*builds, *browsers]
    # Share one reference per step across all runs and installations, so a
    # consistent rendering regression in either build cannot pass unnoticed.
    reference = {}
    references = {name: {} for name in browsers}
    latencies = {label: [] for label in order}
    with tempfile.TemporaryDirectory() as folder:
        for index in range(args.rounds):
            if browsers:
                offset = index % len(order)
                labels = order[offset:] + order[:offset]
            else:
                labels = list(builds) if index % 2 else list(reversed(builds))
            for label in labels:
                result = run(
                    builds.get(label),
                    config,
                    Path(folder),
                    args.cycles,
                    references.get(label, reference),
                    label if label in browsers else None,
                    together=args.together,
                    region=args.region,
                    low_memory=label == "low-memory",
                    state_only=args.state_only,
                )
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
