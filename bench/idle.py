"""Measure a retained tab independently of releasing the whole browser."""

import hashlib
import json
import os
import subprocess
import tempfile
from pathlib import Path

from compare import now, usage
from PIL import Image


def trial(executable, folder):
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
        return ask(op="capture", instant=True, path=str(folder / name))

    try:
        ask()
        capture("before.png")
        start_cpu = usage(proc.pid)
        start = now()
        repeats = [f"repeat-{i}.png" for i in range(6)]
        for name in repeats:
            capture(name)
        elapsed = (now() - start) / 6
        cpu = (usage(proc.pid) - start_cpu) / 6
        active = usage(proc.pid, True)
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
    for name in ("before.png", *repeats, "resumed.png"):
        with Image.open(folder / name) as image:
            if image.size != (3840, 2160):
                raise ValueError("Expected a 4K still")
            hashes.append(hashlib.sha256(image.convert("RGB").tobytes()).hexdigest())
    if len(set(hashes)) != 1:
        raise ValueError("Pixels changed after parking")
    return {
        "repeat_ms": round(elapsed, 2),
        "cpu_ms": round(cpu, 2),
        "active_pss_mib": active,
        "parked_pss_mib": parked,
        "park_ms": round(parking, 2),
        "resume_ms": round(resume, 2),
        "bytes": info["bytes"],
        "rgb_sha256": hashes[0],
    }


if __name__ == "__main__":
    builds = {"current": "cruncher", "baseline": os.environ["CRUNCHER_BASELINE"]}
    with tempfile.TemporaryDirectory() as directory:
        reference = None
        for index in range(6):
            for name in builds if index % 2 else reversed(builds):
                result = trial(builds[name], Path(directory))
                reference = reference or result["rgb_sha256"]
                if result["rgb_sha256"] != reference:
                    raise ValueError("Baseline and current screenshots differ")
                print(json.dumps({"trial": index, "build": name, **result}), flush=True)
