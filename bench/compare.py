"""From the repo root, run python bench/compare.py after npm ci --prefix bench."""

import hashlib
import json
import os
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from PIL import Image

DASHBOARD = "bench/dashboard.html"
COUNTER = "examples/counter.html"
ENGINES = ["cruncher", "chromium", "chromium-fast", "webkit"]


if os.environ.get("DORMER_SCENE"):
    ENGINES.append("scene")
if os.environ.get("CRUNCHER_BASELINE"):
    ENGINES.append("baseline")


def processes(pid):
    yield pid
    for task in Path(f"/proc/{pid}/task").glob("*/children"):
        try:
            children = task.read_text().split()
        except FileNotFoundError:
            continue
        for child in children:
            yield from processes(int(child))


def usage(pid, memory=False):
    total = 0
    for child in set(processes(pid)):
        try:
            if memory:
                stats = Path(f"/proc/{child}/smaps_rollup").read_text()
                total += int(stats.split("Pss:")[1].split()[0]) / 1024
            else:
                fields = Path(f"/proc/{child}/stat").read_text().rsplit(")", 1)[1].split()
                total += sum(map(int, fields[11:13])) * 1000 / os.sysconf("SC_CLK_TCK")
        except (OSError, IndexError):
            continue
    return round(total, 2)


def worker_peak(pid):
    """Encoder process high-water mark in MiB, separate from whole-tree PSS."""
    (worker,) = Path(f"/proc/{pid}/task/{pid}/children").read_text().split()
    status = Path(f"/proc/{worker}/status").read_text()
    return round(int(status.split("VmHWM:")[1].split()[0]) / 1024, 2)


def now():
    return time.perf_counter() * 1000


def digest(path):
    with Image.open(path) as image:
        if image.size != (1600, 900):
            raise ValueError(f"Bad resolution {image.size}")
        pixels = image.convert("RGB")
        if pixels.getextrema()[0][1] - pixels.getextrema()[0][0] < 60:
            raise ValueError("Blank capture")
        return hashlib.sha256(pixels.tobytes()).hexdigest()


def trial(engine, index, root):
    native = engine in ("cruncher", "baseline")
    if native:
        exe = os.environ["CRUNCHER_BASELINE"] if engine == "baseline" else "cruncher"
        command = [
            exe,
            "session",
            str(Path(DASHBOARD).resolve()),
            "--width",
            "800",
            "--height",
            "450",
            "--scale",
            "2",
        ]
    elif engine == "scene":
        command = [sys.executable, "bench/scene.py", os.environ["DORMER_SCENE"], DASHBOARD]
    else:
        command = ["node", "bench/driver.cjs", engine, DASHBOARD]
    start = now()
    # A Python worker launched in the checkout would import that checkout
    # even when the baseline executable belongs to a different environment.
    proc = subprocess.Popen(
        command,
        cwd=root if native else None,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )

    def ask(op=None, **args):
        if op:
            print(json.dumps(dict(op=op, **args)), file=proc.stdin, flush=True)
        reply = json.loads(proc.stdout.readline())
        if "error" in reply:
            raise RuntimeError(reply["error"])
        return reply["result"]

    retries = 0

    def snap(name, instant=True):
        nonlocal retries
        response = ask("capture", path=str(root / f"{name}.png"), instant=instant)
        retries += response.get("retries", 0)
        return response["bytes"]

    try:
        version = ask().get("version", "0.1.0")
        size = snap("initial")
        cold = now() - start
        first = digest(root / "initial.png")
        memory = usage(proc.pid, True)
        repeats = []
        cpu = usage(proc.pid)
        for i in range(8):
            start = now()
            snap(i)
            repeats.append(round(now() - start, 2))
        cost = usage(proc.pid) - cpu
        for i in range(8):
            if digest(root / f"{i}.png") != first:
                raise ValueError("Dashboard pixels changed")
        row = {
            "engine": engine,
            "version": version,
            "trial": index,
            "cold_ms": round(cold, 2),
            "dashboard_ms": repeats,
            "pss_mib": memory,
            "bytes": size,
            "dashboard_sha256": first,
            "dashboard_cpu_ms": round(cost / 8, 2),
        }
        if engine == "scene":
            return row
        if native:
            samples = []
            cpu = usage(proc.pid)
            for i in range(4):
                start = now()
                snap(f"settled{i}", instant=False)
                samples.append(round(now() - start, 2))
            row["settled_cpu_ms"] = round((usage(proc.pid) - cpu) / 4, 2)
            row["settled_pss_mib"] = usage(proc.pid, True)
            for i in range(4):
                if digest(root / f"settled{i}.png") != first:
                    raise ValueError("Instant and settled pixels differ")
            row["settled_ms"] = samples
        for all_steps in [True, False] if index % 2 else [False, True]:
            ask("open", source=str(Path(COUNTER).resolve()))
            cpu = usage(proc.pid)
            start = now()
            sent = 0
            for i in range(1, 11):
                (button,) = ask("inspect")["controls"]
                if button["name"] != "Next step":
                    raise ValueError("Wrong target")
                ask("click", target=button["id"])
                ask("wait", selector="#value", text=str(i))
                if all_steps or i == 10:
                    sent += snap(i)
            elapsed = now() - start
            cost = usage(proc.pid) - cpu
            key = "each" if all_steps else "final"
            row[key] = {"ms": round(elapsed, 2), "cpu_ms": round(cost, 2), "bytes": sent}
            hashes = [digest(root / f"{i}.png") for i in (range(1, 11) if all_steps else [10])]
            if len(set(hashes)) != len(hashes):
                raise ValueError("Repeated counter image")
            if all_steps:
                row["counter_sha256"] = hashlib.sha256("".join(hashes).encode("ascii")).hexdigest()
            snap("check")
            if hashes[-1] != digest(root / "check.png"):
                raise ValueError("Stale final capture")
            row[key]["final_sha256"] = hashes[-1]
        if row["each"]["final_sha256"] != row["final"]["final_sha256"]:
            raise ValueError("Different final screenshots")
        row["retries"] = retries
        return row
    finally:
        proc.stdin.close()
        if proc.wait(timeout=10):
            raise RuntimeError(f"{engine} failed")


def summarize(rows):
    """Check the paired builds before comparing their costs on a shared runner."""
    if "baseline" in ENGINES:
        for metric in ("dashboard_sha256", "counter_sha256"):
            hashes = {r[metric] for r in rows if r["engine"] in ("baseline", "cruncher")}
            if len(hashes) != 1:
                raise ValueError(f"Baseline and candidate disagree on {metric}")
    for engine in ENGINES:
        samples = [r for r in rows if r["engine"] == engine]
        report = {}
        for key in (
            "cold_ms",
            "dashboard_ms",
            "dashboard_cpu_ms",
            "pss_mib",
            "bytes",
            "settled_ms",
            "settled_cpu_ms",
            "settled_pss_mib",
        ):
            if key in samples[0]:
                values = [s[key] for s in samples]
                if isinstance(values[0], list):
                    values = [statistics.median(v) for v in values]
                report[key] = round(statistics.median(values), 2)
        for workflow in ("each", "final"):
            if workflow in samples[0]:
                for metric in ("ms", "cpu_ms", "bytes"):
                    report[f"{workflow}_{metric}"] = round(
                        statistics.median(s[workflow][metric] for s in samples), 2
                    )
        print(engine, json.dumps(report), file=sys.stderr)


if __name__ == "__main__":
    rows = []
    with tempfile.TemporaryDirectory() as folder:
        for i in range(int(sys.argv[1]) if len(sys.argv) > 1 else 10):
            offset = i % len(ENGINES)
            for engine in ENGINES[offset:] + ENGINES[:offset]:
                row = trial(engine, i, Path(folder))
                rows.append(row)
                print(json.dumps(row), flush=True)
                print(
                    i,
                    engine,
                    row["cold_ms"],
                    statistics.median(row["dashboard_ms"]),
                    row.get("each", {}).get("ms"),
                    row.get("final", {}).get("ms"),
                    file=sys.stderr,
                )
    summarize(rows)
