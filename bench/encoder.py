"""Compare encoders on the exact same BGRA frames, without running a browser."""

import argparse
import json
from io import BytesIO
from pathlib import Path
from statistics import median
from time import process_time_ns
from unittest.mock import patch

from PIL import Image

from cruncher import png


def whole_frame(pixels, width, height):
    rows = png.pack_flat(pixels, width, height)
    if rows is None:
        raise ValueError("Expected a flat UI screenshot")
    return png.zlib_ng.compress(rows, 3)


def measure(path, *, stream=False):
    with Image.open(path) as image:
        rgb = image.convert("RGB")
    pixels = rgb.tobytes("raw", "BGRX")
    expected = rgb.tobytes()
    backends = (
        {"whole": whole_frame, "current": png._flat}
        if stream
        else {"original": None, "adaptive": png.zlib_ng}
    )
    times = {name: [] for name in backends}
    sizes = {}
    reference = None
    for index in range(20):
        order = list(times) if index % 2 else list(reversed(times))
        for mode in order:
            with patch.object(png, "_flat" if stream else "zlib_ng", backends[mode]):
                start = process_time_ns()
                data = png.encode(pixels, rgb.size, (0, 0, *rgb.size))
                times[mode].append((process_time_ns() - start) / 1e6)
            if stream:
                reference = reference or data
                if reference != data:
                    raise ValueError(f"{path.name}: encoded PNG differs")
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
    parser = argparse.ArgumentParser()
    parser.add_argument("--stream", action="store_true", help="compare whole and streamed RGB")
    parser.add_argument("images", type=Path, nargs="+")
    args = parser.parse_args()
    for path in args.images:
        print(json.dumps(measure(path, stream=args.stream)), flush=True)
