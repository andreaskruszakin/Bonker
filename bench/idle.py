"""Measure a retained tab independently of releasing the whole browser."""

import argparse
import ctypes as c
import hashlib
import json
import os
import subprocess
import tempfile
import time
from pathlib import Path

from compare import now, processes, usage
from PIL import Image

ROUNDS, REPEATS = 10, 20
process_clock = c.CDLL(None).clock_getcpuclockid
process_clock.argtypes = [c.c_int, c.POINTER(c.c_int)]
process_clock.restype = c.c_int


def cpu_sample(pid):
    """One /proc tick is 10 ms here, enough to reverse the measured change."""
    sample = {}
    for child in set(processes(pid)):
        clock_id = c.c_int()
        error = process_clock(child, c.byref(clock_id))
        if error:
            raise OSError(error, os.strerror(error))
        sample[child] = time.clock_gettime_ns(clock_id.value)
    return sample


def trial(executable, folder, *, settled=False):
    scene = Path("film/index.html").resolve()
    command = [executable, "session", scene, "--width", "1920", "--height", "1080", "--scale", "2"]
    proc = subprocess.Popen(
        command, cwd=folder, text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE
    )

    def ask(**message):
        if message:
            print(json.dumps(message), file=proc.stdin, flush=True)
        reply = json.loads(proc.stdout.readline())
        if "error" in reply:
            raise RuntimeError(reply["error"])
        return reply["result"]

    def capture(name):
        return ask(op="capture", instant=not settled, path=str(folder / name))

    try:
        ask()
        warmups = [f"warm-{i}.png" for i in range(3)]
        repeats = [f"repeat-{i}.png" for i in range(REPEATS)]
        for name in warmups:
            capture(name)
        start_cpu = cpu_sample(proc.pid)
        start = now()
        for name in repeats:
            capture(name)
        elapsed = (now() - start) / REPEATS
        end_cpu = cpu_sample(proc.pid)
        if start_cpu.keys() != end_cpu.keys():
            raise RuntimeError("Process tree changed during measurement")
        cpu = sum(end_cpu[pid] - start_cpu[pid] for pid in start_cpu) / (REPEATS * 1e6)
        active = usage(proc.pid, True)
        # WebKit paints in a child process. Measure the encoder worker's
        # own high-water mark separately from retained process-tree PSS.
        (worker,) = Path(f"/proc/{proc.pid}/task/{proc.pid}/children").read_text().split()
        status = Path(f"/proc/{worker}/status").read_text()
        peak = int(status.split("VmHWM:")[1].split()[0]) / 1024
        start = now()
        ask(op="park")
        parking = now() - start
        parked = usage(proc.pid, True)
        start = now()
        info = capture("resumed.png")
        resume = now() - start
    finally:
        proc.stdin.close()
        try:
            status = proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
            raise
        if status:
            raise RuntimeError("Browser failed to exit cleanly")
    hashes = []
    encoded = set()
    for name in (*warmups, *repeats, "resumed.png"):
        encoded.add(hashlib.sha256((folder / name).read_bytes()).hexdigest())
        with Image.open(folder / name) as image:
            if image.size != (3840, 2160):
                raise ValueError("Expected a 4K still")
            hashes.append(hashlib.sha256(image.convert("RGB").tobytes()).hexdigest())
    if len(set(hashes)) != 1 or len(encoded) != 1:
        raise ValueError("Screenshots changed across captures or after parking")
    return {
        "repeat_ms": round(elapsed, 2),
        "cpu_ms": round(cpu, 2),
        "active_pss_mib": active,
        "worker_peak_rss_mib": round(peak, 2),
        "parked_pss_mib": parked,
        "park_ms": round(parking, 2),
        "resume_ms": round(resume, 2),
        "bytes": info["bytes"],
        "rgb_sha256": hashes[0],
        "png_sha256": encoded.pop(),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--settled", action="store_true", help="check the default verified capture path"
    )
    args = parser.parse_args()
    builds = {"current": "cruncher", "baseline": os.environ["CRUNCHER_BASELINE"]}
    with tempfile.TemporaryDirectory() as directory:
        reference = None
        for index in range(ROUNDS):
            for name in builds if index % 2 else reversed(builds):
                result = trial(builds[name], Path(directory), settled=args.settled)
                reference = reference or result["rgb_sha256"]
                if result["rgb_sha256"] != reference:
                    raise ValueError("Baseline and current screenshots differ")
                print(
                    json.dumps({"trial": index, "build": name, "settled": args.settled, **result}),
                    flush=True,
                )
