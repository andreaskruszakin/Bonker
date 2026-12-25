"""Compare rendered RGB, including controls that a box comparison can miss."""

import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from layout import query
from PIL import Image, ImageChops, ImageStat

from cruncher import Session

PAGES = ["bench/dashboard.html", "examples/counter.html", "examples/checkout.html"]
SIZE = (1600, 900)


def compare(reference, candidate):
    with Image.open(reference) as a, Image.open(candidate) as b:
        if a.size != SIZE or b.size != SIZE:
            raise ValueError("All captures must use the same 1600 × 900 viewport")
        diff = ImageChops.difference(a.convert("RGB"), b.convert("RGB"))
    red, green, blue = diff.split()
    mask = ImageChops.lighter(red, ImageChops.lighter(green, blue))
    command = [
        "ffmpeg",
        "-hide_banner",
        "-i",
        reference,
        "-i",
        candidate,
        "-lavfi",
        "[0:v]format=gbrp[a];[1:v]format=gbrp[b];[a][b]ssim",
        "-f",
        "null",
        "-",
    ]
    report = subprocess.run(command, text=True, capture_output=True, check=True)
    match = re.search(r"\bAll:([\d.]+)", report.stderr)
    if not match:
        raise ValueError("FFmpeg did not produce a finite RGB similarity score")
    return {
        "changed": sum(mask.histogram()[1:]),
        "bounds": diff.getbbox(),
        "mean_channel_error": round(sum(ImageStat.Stat(diff).mean) / 3, 6),
        "rgb_ssim": float(match[1]),
    }


def capture(source, folder):
    images = {"cruncher": folder / "cruncher.png"}
    with Session(800, 450, 2) as page:
        page.open(source)
        page.capture(images["cruncher"])
    drivers = {
        name: ["node", "bench/driver.cjs", name, source]
        for name in ("webkit", "chromium", "chromium-fast")
    }
    if library := os.environ.get("DORMER_SCENE"):
        drivers["scene"] = [sys.executable, "bench/scene.py", library, source]
    for name, command in drivers.items():
        path = folder / f"{name}.png"
        query(command, [{"op": "capture", "path": str(path)}])
        images[name] = path
    return images


def run(folder):
    for source in PAGES:
        images = capture(source, folder)
        for reference in ("webkit", "chromium"):
            for name in ("cruncher", "chromium-fast", "scene"):
                if name not in images:
                    continue
                metrics = compare(images[reference], images[name])
                print(
                    json.dumps({"page": source, "reference": reference, "engine": name, **metrics}),
                    flush=True,
                )
                if name == "cruncher" and reference == "webkit" and metrics["rgb_ssim"] < 0.995:
                    raise ValueError(f"{source}: check the WebKit paint difference")
        if source == "examples/checkout.html" and "scene" in images:
            # The illustration is a preview only. All comparisons use native resolution.
            strip = Image.new("RGB", (3 * 640, 360))
            for i, name in enumerate(("webkit", "cruncher", "scene")):
                with Image.open(images[name]) as image:
                    strip.paste(
                        image.convert("RGB").resize((640, 360), Image.Resampling.LANCZOS),
                        (i * 640, 0),
                    )
            strip.save("assets/checkout-comparison.png")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        run(Path(folder))
