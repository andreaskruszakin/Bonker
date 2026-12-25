"""Measure fresh Linux CLI processes on controlled changes to one 4K screenshot."""

import hashlib
import json
import os
import resource
import subprocess
import sys
import tempfile
from pathlib import Path
from time import perf_counter

from PIL import Image, ImageChops


def fixtures(source, root):
    with Image.open(source) as image:
        if image.size != (3840, 2160) or image.mode != "RGB":
            raise ValueError("Expected a 3840 × 2160 RGB screenshot")
        inverted = ImageChops.invert(image)
        inverted.save(root / "all.png", compress_level=1)
        point = (3000, 1300)
        image.putpixel(point, inverted.getpixel(point))
        image.save(root / "one.png", compress_level=1)


def cpu():
    usage = resource.getrusage(resource.RUSAGE_CHILDREN)
    return usage.ru_utime + usage.ru_stime


def trial(exe, root, case, source):
    other = source if case == "same" else root / ("all.png" if case == "all" else "one.png")
    command = [
        "/usr/bin/time",
        "-q",
        "-f",
        "%M",
        "-o",
        "rss",
        exe,
        "compare",
        source,
        other,
        "--check",
    ]
    pair = root / "pair.png"
    if case == "pair":
        pair.unlink(missing_ok=True)
        command.extend(["-o", pair])
    start_cpu = cpu()
    start = perf_counter()
    result = subprocess.run(command, cwd=root, stdout=subprocess.PIPE, check=False)
    elapsed = perf_counter() - start
    cost = cpu() - start_cpu
    changed, bounds = {
        "same": (0, None),
        "all": (8294400, [0, 0, 3840, 2160]),
    }.get(case, (1, [3000, 1300, 3001, 1301]))
    expected = {"pixels": 8294400, "changed": changed, "bounds": bounds}
    if result.returncode != int(bool(changed)) or json.loads(result.stdout) != expected:
        raise ValueError(f"Incorrect comparison for {case}")
    stats = {
        "ms": round(elapsed * 1000, 2),
        "cpu_ms": round(cost * 1000, 2),
        "peak_rss_mib": round(int((root / "rss").read_text()) / 1024, 2),
    }
    if case == "pair":
        with Image.open(pair) as image:
            if image.size != (7680, 2160) or image.mode != "RGBA":
                raise ValueError("Wrong pair dimensions or mode")
            for x, original in [(0, source), (3840, other)]:
                with Image.open(original) as frame:
                    half = image.crop((x, 0, x + 3840, 2160))
                    if half.tobytes() != frame.convert("RGBA").tobytes():
                        raise ValueError("Pair changed the source pixels")
        stats.update(
            bytes=pair.stat().st_size, sha256=hashlib.sha256(pair.read_bytes()).hexdigest()
        )
    return stats


if __name__ == "__main__":
    source = Path(sys.argv[1]).resolve()
    builds = {"baseline": os.environ["CRUNCHER_BASELINE"], "current": "cruncher"}
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        fixtures(source, root)
        for index in range(6):
            for case in ("same", "one", "all", "pair"):
                results = {
                    name: trial(builds[name], root, case, source)
                    for name in (builds if index % 2 else reversed(builds))
                }
                if case == "pair" and results["baseline"]["sha256"] != results["current"]["sha256"]:
                    raise ValueError("Encoded pair changed")
                print(json.dumps(dict(trial=index, case=case, **results)), flush=True)
