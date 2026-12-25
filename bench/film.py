"""Measure both paths through the same page, renderer and FFmpeg build."""

import hashlib
import json
import resource
import subprocess as sp
import sys
import tempfile
import time
from pathlib import Path

from cruncher import png
from cruncher.session import environment

WIDTH, HEIGHT = 1920, 1080
FRAMES, FPS = 48, 6


def pipe_png(view, output):
    args = [
        "ffmpeg",
        "-v",
        "error",
        "-nostdin",
        "-y",
        "-f",
        "image2pipe",
        "-c:v",
        "png",
        "-framerate",
        str(FPS),
        "-i",
        "pipe:0",
        "-an",
        "-vf",
        "format=bgra,scale=out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int",
        "-c:v",
        "libx264",
        "-threads",
        "4",
        "-preset",
        "veryfast",
        "-profile:v",
        "high",
        "-crf",
        "14",
        "-pix_fmt",
        "yuv420p",
        "-colorspace",
        "bt709",
        "-color_primaries",
        "bt709",
        "-color_trc",
        "iec61966-2-1",
        "-movflags",
        "+faststart",
        output,
    ]
    with sp.Popen(args, stdin=sp.PIPE) as encoder:
        for index in range(FRAMES):
            view.evaluate(
                f"await window.render({index}/{FPS}); await document.fonts.ready; return 'ok'"
            )
            pixels = view.snapshot()
            encoder.stdin.write(png.encode(pixels, (WIDTH, HEIGHT), (0, 0, WIDTH, HEIGHT)))
        encoder.stdin.close()
        if encoder.wait(timeout=30):
            raise RuntimeError("FFmpeg failed")


def run(kind, output):
    from cruncher.media import record
    from cruncher.wpe import View

    view = View(WIDTH, HEIGHT, 1, 10)
    try:
        view.open(Path("film/index.html").resolve().as_uri())
        start = time.perf_counter()
        if kind == "png":
            pipe_png(view, output)
        else:
            record(view, (WIDTH, HEIGHT), output, FRAMES, FPS, 14, lambda _: None)
        print((time.perf_counter() - start) * 1000)
    finally:
        view.close()


def cpu():
    usage = resource.getrusage(resource.RUSAGE_CHILDREN)
    return 1000 * (usage.ru_utime + usage.ru_stime)


def measure(kind, trial, folder):
    path = Path(folder) / f"{kind}.mp4"
    start = cpu()
    elapsed = float(sp.check_output([sys.executable, __file__, kind, path], env=environment()))
    cost = cpu() - start
    result = sp.check_output(["ffmpeg", "-v", "error", "-i", path, "-f", "framehash", "-"])
    hashes = [line.split()[-1] for line in result.splitlines() if not line.startswith(b"#")]
    if len(hashes) != FRAMES:
        raise ValueError(f"Expected {FRAMES} frames, decoded {len(hashes)}")
    return {
        "trial": trial,
        "path": kind,
        "elapsed_ms": round(elapsed, 2),
        "cpu_ms": round(cost, 2),
        "bytes": path.stat().st_size,
        "frames": len(hashes),
        "unique": len(set(hashes)),
        "decoded_sha256": hashlib.sha256(b"".join(hashes)).hexdigest(),
    }


if __name__ == "__main__":
    if len(sys.argv) == 3:
        run(sys.argv[1], sys.argv[2])
    else:
        with tempfile.TemporaryDirectory() as folder:
            for index in range(int(sys.argv[1]) if len(sys.argv) > 1 else 6):
                pair = [
                    measure(kind, index, folder)
                    for kind in (["png", "raw"] if index % 2 else ["raw", "png"])
                ]
                for result in pair:
                    print(json.dumps(result), flush=True)
                if pair[0]["decoded_sha256"] != pair[1]["decoded_sha256"]:
                    raise ValueError("Decoded frames differ")
