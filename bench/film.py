"""Compare PNG, raw pipe and local stream with identical WebKit and x264 settings."""

import hashlib
import json
import os
import resource
import subprocess as sp
import sys
import tempfile
import time
from pathlib import Path

from compare import usage

from cruncher import png
from cruncher.session import environment

SCALE = int(os.getenv("FILM_SCALE", "1"))
WIDTH, HEIGHT = 1920 * SCALE, 1080 * SCALE
FRAMES, FPS = int(os.getenv("FILM_FRAMES", "48")), int(os.getenv("FILM_FPS", "6"))
PATHS = ("png", "raw", "socket", "hidden")


def pipe_command(output, kind):
    source = (
        ["-f", "image2pipe", "-c:v", "png"]
        if kind == "png"
        else ["-f", "rawvideo", "-pixel_format", "bgra", "-video_size", f"{WIDTH}x{HEIGHT}"]
    )
    return [
        "ffmpeg",
        "-v",
        "error",
        "-nostdin",
        "-y",
        *source,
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


def pipe_frames(view, output, kind, progress):
    with sp.Popen(pipe_command(output, kind), stdin=sp.PIPE) as encoder:
        for index in range(FRAMES):
            view.evaluate(
                f"await window.render({index}/{FPS}); await document.fonts.ready; return 'ok'"
            )
            if kind == "png":
                pixels = view.snapshot()
                encoder.stdin.write(png.encode(pixels, (WIDTH, HEIGHT), (0, 0, WIDTH, HEIGHT)))
            else:
                view.snapshot(write=encoder.stdin.write)
            progress(index + 1)
        encoder.stdin.close()
        if encoder.wait(timeout=30):
            raise RuntimeError("FFmpeg failed")


def run(kind, output):
    from cruncher.media import record
    from cruncher.wpe import View

    view = View(1920, 1080, SCALE, 10)

    def progress(frame):
        if frame == 1 or frame % 16 == 0 or frame == FRAMES:
            print("sample", flush=True)

    try:
        view.open(Path("film/index.html").resolve().as_uri())
        if kind == "socket":
            view.evaluate("window.render.canRunHidden = false; return 'ok'")
        if kind == "hidden" and view.evaluate("return window.render.canRunHidden") != "true":
            raise ValueError("The film has not opted in to hidden rendering.")
        start_cpu = usage(os.getpid()) + cpu()
        start = time.perf_counter()
        if kind in ("socket", "hidden"):
            record(view, (WIDTH, HEIGHT), output, FRAMES, FPS, 14, progress)
        else:
            pipe_frames(view, output, kind, progress)
        elapsed = (time.perf_counter() - start) * 1000
        print(json.dumps([elapsed, usage(os.getpid()) + cpu() - start_cpu]))
    finally:
        view.close()


def cpu():
    usage = resource.getrusage(resource.RUSAGE_CHILDREN)
    return 1000 * (usage.ru_utime + usage.ru_stime)


def measure(kind, trial, folder, *, driver=None):
    path = Path(folder) / f"{kind}.mp4"
    command = [sys.executable, driver or __file__, kind, path]
    samples = []
    result = None
    env = None if driver else environment()
    with sp.Popen(command, env=env, stdout=sp.PIPE, text=True) as job:
        for line in job.stdout:
            if line.strip() == "sample":
                samples.append(usage(job.pid, memory=True))
            else:
                result = json.loads(line)
        if job.wait() or result is None:
            raise RuntimeError(f"Failed to render {kind}")
    elapsed, cost = result
    result = sp.check_output(["ffmpeg", "-v", "error", "-i", path, "-f", "framehash", "-"])
    hashes = [line.split()[-1] for line in result.splitlines() if not line.startswith(b"#")]
    if len(hashes) != FRAMES:
        raise ValueError(f"Expected {FRAMES} frames, decoded {len(hashes)}")
    return {
        "trial": trial,
        "path": kind,
        "width": WIDTH,
        "height": HEIGHT,
        "fps": FPS,
        "sampled_max_pss_mib": max(samples),
        "elapsed_ms": round(elapsed, 2),
        "cpu_ms": round(cost, 2),
        "bytes": path.stat().st_size,
        "frames": len(hashes),
        "unique": len(set(hashes)),
        "decoded_sha256": hashlib.sha256(b"".join(hashes)).hexdigest(),
    }


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] in PATHS:
        run(sys.argv[1], sys.argv[2])
    else:
        modes = os.getenv("FILM_PATHS", ",".join(PATHS)).split(",")
        if (
            len(set(modes)) != len(modes)
            or len(modes) < 2
            or not set(modes) <= set(PATHS)
            or SCALE not in (1, 2)
            or not 1 <= FRAMES <= 216000
            or not 1 <= FPS <= 120
        ):
            raise SystemExit("Choose valid film settings and at least two different paths.")
        with tempfile.TemporaryDirectory() as folder:
            digest = None
            for index in range(int(sys.argv[1]) if len(sys.argv) > 1 else 6):
                offset = index % len(modes)
                for kind in modes[offset:] + modes[:offset]:
                    result = measure(kind, index, folder)
                    print(json.dumps(result), flush=True)
                    digest = digest or result["decoded_sha256"]
                    if digest != result["decoded_sha256"]:
                        raise ValueError("Decoded frames differ")
