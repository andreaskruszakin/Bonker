"""Check each launch film timestamp against a new, visible WebKit render."""

import json
import math
import re
import subprocess
import sys
import tempfile
from fractions import Fraction
from pathlib import Path
from statistics import mean

from cruncher.media import encoder_input
from cruncher.session import environment
from cruncher.wpe import View

MASTER = Path("exports/cruncher-8s.mp4")
FPS, FRAMES = 60, 480
MIN_SSIM = 0.95


def check_timing(path):
    probe = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "stream=codec_name,profile,width,height,pix_fmt,color_space,color_primaries,color_transfer,time_base,duration_ts:frame=pts",
            "-of",
            "json",
            path,
        ]
    )
    info = json.loads(probe)
    (stream,) = info["streams"]
    expected = {
        "codec_name": "h264",
        "profile": "High",
        "width": 3840,
        "height": 2160,
        "pix_fmt": "yuv420p",
        "color_space": "bt709",
        "color_primaries": "bt709",
        "color_transfer": "iec61966-2-1",
    }
    if any(stream.get(k) != v for k, v in expected.items()):
        raise ValueError(f"Unexpected master format: {stream}")
    unit = Fraction(stream["time_base"])
    timestamps = [frame["pts"] * unit for frame in info["frames"]]
    if timestamps != [Fraction(i, FPS) for i in range(FRAMES)] or stream["duration_ts"] * unit != 8:
        raise ValueError("Expected exactly 480 frames at 60 fps from timestamp zero")


def scores(path):
    values = []
    for number, line in enumerate(path.read_text().splitlines(), 1):
        match = re.fullmatch(r"n:(\d+)\s+.*\bAll:(\S+)\s+.*", line)
        if not match or int(match[1]) != number:
            raise ValueError(f"Missing or invalid SSIM record at frame {number}")
        score = float(match[2])
        if not math.isfinite(score) or not MIN_SSIM <= score <= 1:
            raise ValueError(f"{path.name} frame {number} has SSIM {score}")
        values.append(score)
    if len(values) != FRAMES:
        raise ValueError(f"Only {len(values)} frame comparisons")
    return {
        "minimum": min(values),
        "worst_frame": values.index(min(values)) + 1,
        "mean": round(mean(values), 6),
    }


def visible_reference(command):
    view = View(1920, 1080, 2, 30)
    try:
        view.open(Path("film/index.html").resolve().as_uri())
        with encoder_input(command, 30) as send:
            for index in range(FRAMES):
                view.evaluate(
                    f"await window.render({index}/{FPS}); await document.fonts.ready; return 'ready'"
                )
                view.snapshot(write=send)
    finally:
        view.close()


def measure(master, *, png_reference=None):
    check_timing(master)
    source = (
        ["-f", "image2pipe", "-c:v", "png"]
        if png_reference
        else ["-f", "rawvideo", "-pixel_format", "bgra", "-video_size", "3840x2160"]
    )
    with tempfile.TemporaryDirectory(dir="/tmp") as folder:
        rgb = Path(folder) / "rgb.log"
        yuv = Path(folder) / "yuv.log"
        filters = (
            "[0:v]split[decoded][decoded_rgb];[1:v]format=bgra,split[source][source_rgb];"
            "[source]scale=out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int,format=yuv420p[ref];"
            f"[decoded][ref]ssim=stats_file={yuv}:shortest=1:repeatlast=0[yuv_score];"
            "[decoded_rgb]format=gbrp[video];[source_rgb]format=gbrp[original];"
            f"[video][original]ssim=stats_file={rgb}:shortest=1:repeatlast=0[rgb_score]"
        )
        command = [
            "ffmpeg",
            "-nostdin",
            "-v",
            "error",
            "-threads",
            "3",
            "-i",
            str(master),
            *source,
            "-framerate",
            str(FPS),
            "-i",
            "pipe:0",
            "-filter_complex_threads",
            "3",
            "-filter_complex",
            filters,
            "-map",
            "[yuv_score]",
            "-map",
            "[rgb_score]",
            "-f",
            "null",
            "-",
        ]
        (png_reference or visible_reference)(command)
        return {
            "frames": FRAMES,
            "fps": FPS,
            "bytes": master.stat().st_size,
            "yuv420p": scores(yuv),
            "rgb": scores(rgb),
        }


if __name__ == "__main__":
    if sys.argv[1:] != ["--worker"]:
        subprocess.run([sys.executable, __file__, "--worker"], env=environment(), check=True)
    else:
        print(json.dumps(measure(MASTER), indent=2))
