"""Write completed files atomically. Never stage PNGs on the film path."""

import os
import socket
import subprocess
import tempfile
from contextlib import contextmanager
from pathlib import Path
from time import monotonic

from .session import CrunchError


@contextmanager
def output(path, suffix):
    dest = Path(path)
    if dest.suffix.lower() != suffix:
        raise ValueError(f"Expected a {suffix} output.")
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=dest.parent, suffix=suffix, delete=False) as tmp:
        name = Path(tmp.name)
    try:
        yield name
        os.replace(name, dest)
    finally:
        name.unlink(missing_ok=True)


def save(image, path):
    with output(path, ".png") as tmp:
        image.save(tmp, compress_level=1)
    return {
        "path": str(path),
        "width": image.width,
        "height": image.height,
        "bytes": Path(path).stat().st_size,
    }


def _changes(first, second):
    from PIL import ImageChops

    diff = ImageChops.difference(first, second)
    # Pillow normally checks only alpha on RGBA. Hidden RGB changes count too.
    bounds = diff.getbbox(alpha_only=False)
    if not bounds:
        return 0, None
    if bounds != (0, 0, *diff.size):
        diff = diff.crop(bounds)
    mask = diff.getchannel(0)
    for channel in range(1, len(diff.getbands())):
        mask = ImageChops.lighter(mask, diff.getchannel(channel))
    return mask.width * mask.height - mask.histogram()[0], bounds


def compare(before, after, path):
    from PIL import Image

    with Image.open(before) as a, Image.open(after) as b:
        if a.size != b.size:
            raise ValueError("Compare images with the same pixel dimensions.")
        width, height = a.size
        pair = Image.new("RGBA", (width * 2, height)) if path else None
        # Bound scratch space to a strip. PNG transparency can be stored
        # in a colour key instead of an explicit alpha channel.
        rows = max(1, 262144 // width)
        rgb = all(img.mode == "RGB" and "transparency" not in img.info for img in (a, b))

        def strip(image, area):
            part = image.crop(area)
            return part if rgb or part.mode == "RGBA" else part.convert("RGBA")

        left, top, right, bottom = width, height, 0, 0
        changed = 0
        for y in range(0, height, rows):
            area = (0, y, width, min(y + rows, height))
            first, second = strip(a, area), strip(b, area)
            if pair:
                pair.paste(first, (0, y))
                pair.paste(second, (width, y))
            count, bounds = _changes(first, second)
            if not bounds:
                continue
            changed += count
            x0, y0, x1, y1 = bounds
            left, top = min(left, x0), min(top, y + y0)
            right, bottom = max(right, x1), y + y1
        if pair:
            save(pair, path)
        bounds = (left, top, right, bottom) if changed else None
        return {"changed": changed, "pixels": width * height, "bounds": bounds}


@contextmanager
def encoder_input(command, timeout):
    """Keep each borrowed WebKit frame alive until the kernel accepts every byte."""
    writer, reader = socket.socketpair()
    with writer, reader:
        writer.settimeout(timeout)

        def send(pixels):
            try:
                writer.sendall(pixels)
            except TimeoutError as exc:
                raise CrunchError("FFmpeg stopped reading frames.") from exc
            except (BrokenPipeError, ConnectionResetError) as exc:
                raise CrunchError("FFmpeg closed the stream before the last frame.") from exc

        with subprocess.Popen(command, stdin=reader) as encoder:
            reader.close()
            try:
                yield send
                writer.close()
                if encoder.wait(timeout=timeout):
                    raise CrunchError("FFmpeg could not finish the movie.")
            except subprocess.TimeoutExpired as exc:
                raise CrunchError("FFmpeg took too long to finish the movie.") from exc
            finally:
                if encoder.poll() is None:
                    encoder.kill()


@contextmanager
def film_view(view):
    # Hidden pages may stop requestAnimationFrame. Only the scene author
    # knows whether render() can produce every frame from its time argument.
    hidden = view.evaluate("return window.render.canRunHidden === true") == "true"
    if hidden:
        view.park()
    try:
        yield
    finally:
        if hidden:
            view.wake()


def record(view, size, path, frames, fps, crf, progress, timeout=10):
    if any(type(n) is not int for n in (frames, fps, crf)):
        raise ValueError("Frames, fps and crf must be integers.")
    if not 1 <= frames <= 216000 or not 1 <= fps <= 120 or not 1 <= crf <= 30:
        raise ValueError("Expected 1–216000 frames, 1–120 fps and CRF 1–30.")
    w, h = size
    if w % 2 or h % 2:
        raise ValueError("H.264 output needs even dimensions.")
    if view.evaluate("return typeof window.render") != "function":
        raise CrunchError("Recording needs a page with window.render(seconds).")
    start = monotonic()
    with output(path, ".mp4") as tmp:
        command = [
            "ffmpeg",
            "-nostdin",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "rawvideo",
            "-pixel_format",
            "bgra",
            "-video_size",
            f"{w}x{h}",
            "-framerate",
            str(fps),
            "-i",
            "pipe:0",
            "-an",
            "-vf",
            "scale=out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int",
            "-c:v",
            "libx264",
            "-threads",
            "4",
            "-preset",
            "veryfast",
            "-profile:v",
            "high",
            "-crf",
            str(crf),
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
            str(tmp),
        ]
        with film_view(view), encoder_input(command, timeout) as send:
            for index in range(frames):
                view.evaluate(
                    f"await window.render({index}/{fps}); await document.fonts.ready; return 'ok'"
                )
                view.snapshot(write=send)
                progress(index + 1)
        length = tmp.stat().st_size
        if not length:
            raise CrunchError("FFmpeg produced an empty movie.")
    return {
        "path": path,
        "frames": frames,
        "fps": fps,
        "width": w,
        "height": h,
        "seconds": frames / fps,
        "elapsed": round(monotonic() - start, 3),
        "bytes": length,
    }
