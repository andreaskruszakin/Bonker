"""Time a whole browser job from launch to exit, next to Playwright.

Run `python bench/job.py` from the repo root after `npm ci --prefix bench`. Pass a
JSON file shaped like JOBS to time your own app, with a `ready` selector to wait for
when the page fills in after it loads. Needs a systemd user session,
which counts the CPU and memory of every browser process.
"""

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parent.parent
DRIVERS = ("bonker", "bonker-instant", "chromium", "webkit")
VIEW = {"viewport": [1280, 720], "scale": 2}
JOBS = {
    "checkout": {
        **VIEW,
        "page": str(ROOT / "examples/checkout.html"),
        "steps": [
            {
                "fill": ["Name", "Alex"],
                "click": ["button", "Place order"],
                "checks": [
                    {"selector": "#receipt", "text": "Paid by Alex", "exact": True},
                    {"selector": "main strong", "text": "$12", "exact": True},
                ],
            }
        ],
    },
    "counter": {
        **VIEW,
        "page": str(ROOT / "examples/counter.html"),
        "steps": [
            {
                "click": ["button", "Next step"],
                "checks": [{"selector": "#value", "text": str(n), "exact": True}],
            }
            for n in range(1, 11)
        ],
    },
}


def group():
    return Path("/sys/fs/cgroup" + Path("/proc/self/cgroup").read_text().split("::")[1].strip())


def memory():
    """Proportional memory in MiB of everything this job started."""
    total = 0
    for pid in (group() / "cgroup.procs").read_text().split():
        try:
            stats = Path(f"/proc/{pid}/smaps_rollup").read_text()
            total += int(re.search(r"^Pss:\s+(\d+)", stats, re.MULTILINE)[1])
        except (OSError, TypeError):
            continue
    return round(total / 1024)


def bonker(driver, file, out, pause):
    from bonker import Session

    job = json.loads(Path(file).read_text())
    steps = []
    with Session(*job["viewport"], job["scale"]) as page:
        page.open(job["page"])
        if "ready" in job:
            page.wait(job["ready"])
        for i, step in enumerate(job["steps"]):
            start = time.perf_counter()
            names = {c["name"]: c["id"] for c in page.inspect()["controls"]}
            if fill := step.get("fill"):
                page.fill(names[fill[0]], fill[1])
            page.click(names[step["click"][1]])
            if driver == "bonker":
                page.capture(f"{out}/{i}.png", checks=step["checks"])
            else:
                page.wait_all(step["checks"])
                page.capture(f"{out}/{i}.png", instant=True)
            if pause:
                time.sleep(pause / 1000)
                page.capture(f"{out}/{i}.png", checks=step["checks"])
            steps.append(round((time.perf_counter() - start) * 1000, 1))
        print(json.dumps({"steps": steps, "pss": memory()}))


def trial(driver, file, out, pause=0):
    out.mkdir(parents=True, exist_ok=True)
    if driver.startswith("bonker"):
        command = [sys.executable, __file__, "--child", driver]
    else:
        command = ["node", str(ROOT / "bench/job.cjs"), driver]
    # Chromium asks systemd for a group of its own when it can reach the session
    # bus. Hide the bus so its processes stay in the group we measure.
    shell = 'env -u DBUS_SESSION_BUS_ADDRESS XDG_RUNTIME_DIR=/nonexistent "$@" && ' + (
        "cat /sys/fs/cgroup$(cut -d: -f3 /proc/self/cgroup)/cpu.stat"
    )
    scope = ["systemd-run", "--user", "--scope", "--quiet", "sh", "-c", shell, "job"]
    start = time.perf_counter()
    done = subprocess.run(  # noqa: PLW1510 - the failure below shows more
        [*scope, *command, str(file), str(out), str(pause)],
        env={**os.environ, "PYTHONSAFEPATH": "1"},
        capture_output=True,
        text=True,
    )
    elapsed = time.perf_counter() - start
    if done.returncode:
        raise RuntimeError(f"{driver} failed: {done.stderr[-600:]}")
    reply, usage = done.stdout.split("\n", 1)
    return {
        "driver": driver,
        "job_ms": round(elapsed * 1000, 1),
        "cpu_ms": round(int(usage.split()[1]) / 1000, 1),
        **json.loads(reply),
        "bytes": [path.stat().st_size for path in pictures(out)],
    }


def pictures(folder):
    return sorted(folder.glob("*.png"), key=lambda path: int(path.stem))


def moved(folder, settled):
    """Percent of pixels in each picture that differ from the page at rest."""
    from bonker.media import compare

    shares = []
    for a, b in zip(pictures(folder), pictures(settled), strict=True):
        result = compare(a, b, None)
        shares.append(round(100 * result["changed"] / result["pixels"], 3))
    return shares


def summary(rows):
    base = [r for r in rows if r["driver"] == "chromium"]
    for driver in DRIVERS:
        mine = [r for r in rows if r["driver"] == driver]
        wins = sum(a["job_ms"] < b["job_ms"] for a, b in zip(mine, base, strict=True))
        job, cpu, pss = (median(r[key] for r in mine) for key in ("job_ms", "cpu_ms", "pss"))
        step = median(ms for r in mine for ms in r["steps"])
        size = median(sum(r["bytes"]) / len(r["bytes"]) for r in mine)
        early = sum(share > 0.1 for r in mine for share in r["moved"])
        print(
            f"{driver:15} job {job:6.0f} ms  step {step:5.0f} ms  CPU {cpu:6.0f} ms  "
            f"{pss:4.0f} MiB  PNG {size / 1000:4.0f} KB  sooner than chromium {wins}/{len(mine)}  "
            f"mid-motion pictures {early}/{sum(len(r['moved']) for r in mine)}",
            file=sys.stderr,
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", nargs="?", default="checkout", help="checkout, counter or a file")
    parser.add_argument("--rounds", type=int, default=20)
    args = parser.parse_args()
    job = JOBS.get(args.job) or json.loads(Path(args.job).read_text())
    rows = []
    with tempfile.TemporaryDirectory() as temp:
        temp = Path(temp)
        file = temp / "job.json"
        file.write_text(json.dumps(job))
        for driver in DRIVERS:
            trial(driver, file, temp / "settled" / driver, pause=1500)
        for index in range(args.rounds):
            turn = index % len(DRIVERS)
            for driver in DRIVERS[turn:] + DRIVERS[:turn]:
                out = temp / str(index) / driver
                row = {"round": index, **trial(driver, file, out)}
                row["moved"] = moved(out, temp / "settled" / driver)
                rows.append(row)
                print(json.dumps(row), flush=True)
    summary(rows)


if __name__ == "__main__":
    if "--memory" in sys.argv:
        print(memory())
    elif "--child" in sys.argv:
        driver, file, out, pause = sys.argv[2:]
        bonker(driver, file, out, int(pause))
    else:
        main()
