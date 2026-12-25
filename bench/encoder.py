"""Compare encoders on the exact same BGRA frames, without running a browser."""

import json
import sys
from io import BytesIO
from pathlib import Path
from statistics import median
from time import process_time_ns
from unittest.mock import patch

from PIL import Image

from cruncher import png


def measure(path):
    with Image.open(path) as image:
        rgb = image.convert("RGB")
    pixels = rgb.tobytes("raw", "BGRX")
    expected = rgb.tobytes()
    times = {"original": [], "adaptive": []}
    sizes = {}
    for index in range(20):
        order = list(times) if index % 2 else list(reversed(times))
        for mode in order:
            backend = png.zlib_ng if mode == "adaptive" else None
            with patch.object(png, "zlib_ng", backend):
                start = process_time_ns()
                data = png.encode(pixels, rgb.size, (0, 0, *rgb.size))
                times[mode].append((process_time_ns() - start) / 1e6)
            sizes[mode] = len(data)
            with Image.open(BytesIO(data)) as decoded:
                if decoded.size != rgb.size or decoded.tobytes() != expected:
                    raise ValueError(f"{path.name}: {mode} changed pixels")
    return {
        "fixture": path.stem,
        "size": rgb.size,
        "bytes": sizes,
        "cpu_ms": {k: round(median(v), 3) for k, v in times.items()},
    }


if __name__ == "__main__":
    if not png.compress_rows or not png.zlib_ng:
        raise SystemExit("Install the native encoder and zlib-ng before benchmarking.")
    if not sys.argv[1:]:
        raise SystemExit("Usage: python bench/encoder.py one.png [two.png ...]")
    for name in sys.argv[1:]:
        print(json.dumps(measure(Path(name))), flush=True)
