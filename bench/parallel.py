"""Measure three agents completing the same read-only flow, with all pages still open."""

import argparse
import json
import select
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor, wait
from contextlib import ExitStack
from pathlib import Path

from compare import now, usage
from idle import cpu_sample
from PIL import Image, ImageChops

from bonker import Session

DRIVERS = ("current", "low-memory", "chromium", "chromium-fast", "webkit")


def worker(engine, agents, site, cycles, simultaneous):
    def barrier(name):
        print(name, flush=True)
        input()

    def open_page(page):
        page.open(site["url"])
        page.wait_all([site["ready"]])

    def check(page):
        for step in site["steps"] * cycles:
            targets = [c for c in page.inspect()["controls"] if c["name"] == step["name"]]
            (link,) = targets
            page.click(link["id"])
            page.wait_all(step["wait"])

    def save(item):
        index, page = item
        page.capture(f"{index}.png", checks=site["steps"][-1]["wait"])

    with ExitStack() as stack, ThreadPoolExecutor(max_workers=agents) as pool:

        def start():
            return Session(
                *site["viewport"],
                low_memory=engine == "low-memory",
                reduced_motion=site.get("reduced_motion", False),
            )

        jobs = [pool.submit(start) for _ in range(agents)]
        wait(jobs)
        # Register every successful sibling before propagating a startup failure.
        for job in jobs:
            if job.exception() is None:
                stack.enter_context(job.result())
        pages = [job.result() for job in jobs]
        list(pool.map(open_page, pages))
        barrier("ready")
        list(pool.map(check, pages))
        barrier("checked")
        if simultaneous:
            list(pool.map(save, enumerate(pages)))
        else:
            for entry in enumerate(pages):
                save(entry)
        barrier("saved")


def trial(engine, site, agents, cycles, reference, simultaneous=False):
    command = (
        [sys.executable, str(Path(__file__).resolve()), "--worker"]
        if engine in ("current", "low-memory")
        else ["node", str(Path(__file__).resolve().with_suffix(".cjs"))]
    )
    with tempfile.TemporaryDirectory() as folder:
        start = now()
        with subprocess.Popen(
            command, cwd=folder, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True
        ) as proc:

            def receive(expected):
                if not select.select([proc.stdout], [], [], 60)[0]:
                    proc.kill()
                    raise TimeoutError(f"{engine} did not reach {expected}")
                if proc.stdout.readline().strip() != expected:
                    raise RuntimeError(f"{engine} stopped before {expected}")

            config = {
                "engine": engine,
                "site": site,
                "agents": agents,
                "cycles": cycles,
                "simultaneous": simultaneous,
            }
            print(json.dumps(config), file=proc.stdin, flush=True)
            receive("ready")
            result = {"ready_ms": round(now() - start, 2)}
            for stage in ("checked", "saved"):
                cpu = cpu_sample(proc.pid)
                start = now()
                print("go", file=proc.stdin, flush=True)
                receive(stage)
                result[f"{stage}_ms"] = round(now() - start, 2)
                end = cpu_sample(proc.pid)
                # Chromium can start another renderer during the first click.
                # New clocks start at zero. Missing clocks cannot be recovered.
                if cpu.keys() - end.keys():
                    raise RuntimeError("A measured child exited before sampling")
                result[f"{stage}_cpu_ms"] = round(sum(end[p] - cpu.get(p, 0) for p in end) / 1e6, 2)
                result[f"{stage}_pss_mib"] = usage(proc.pid, True)
            print("done", file=proc.stdin, flush=True)
            proc.stdin.close()
            try:
                status = proc.wait(timeout=15)
            except subprocess.TimeoutExpired:
                proc.kill()
                raise
            if status:
                raise RuntimeError("Driver did not exit cleanly")

        width, height, scale = site["viewport"]
        total = 0
        for index in range(agents):
            path = Path(folder) / f"{index}.png"
            with Image.open(path) as image:
                if image.size != (width * scale, height * scale):
                    raise ValueError("Wrong screenshot dimensions")
                rgb = image.convert("RGB")
            key = "current" if engine == "low-memory" else engine
            diff = ImageChops.difference(reference.setdefault(key, rgb), rgb)
            if "ignore" in site:
                diff.paste((0, 0, 0), tuple(site["ignore"]))
            if diff.getbbox():
                raise ValueError(f"{engine}: different pixels at {diff.getbbox()}")
            total += path.stat().st_size
        return dict(
            agents=agents,
            actions=agents * cycles * len(site["steps"]),
            png_bytes=total,
            simultaneous=simultaneous,
            **result,
        )


if __name__ == "__main__":
    if sys.argv[1:] == ["--worker"]:
        worker(**json.loads(input()))
    else:
        parser = argparse.ArgumentParser()
        parser.add_argument("config", type=Path)
        parser.add_argument("--rounds", type=int, default=5)
        parser.add_argument(
            "--simultaneous",
            action="store_true",
            help="also take the final screenshots in parallel",
        )
        args = parser.parse_args()
        site = json.loads(args.config.read_text())
        if args.rounds < 1 or len(site["steps"]) < 2 or not all(s["wait"] for s in site["steps"]):
            parser.error("Use at least one round and two links with state checks")
        references = {}
        for i in range(args.rounds):
            offset = i % len(DRIVERS)
            for engine in DRIVERS[offset:] + DRIVERS[:offset]:
                row = trial(engine, site, 3, 4, references, args.simultaneous)
                print(json.dumps(dict(driver=engine, trial=i, **row)), flush=True)
