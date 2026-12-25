"""Lossless PNGs from opaque WebKit frames."""

import io
import struct
import zlib

try:
    from zlib_ng import zlib_ng
except ImportError:
    zlib_ng = None

try:
    from ._pixels import bounds, compress_rows, pack_flat
except ImportError:
    compress_rows = None

    def bounds(a, b, width, height):
        from PIL import Image, ImageChops

        frames = [Image.frombytes("RGB", (width, height), data, "raw", "BGRX") for data in (a, b)]
        return ImageChops.difference(*frames).getbbox()


def _chunk(name, data):
    crc = zlib.crc32(data, zlib.crc32(name))
    return struct.pack(">I", len(data)) + name + data + struct.pack(">I", crc)


def _flat(pixels, width, height):
    # On smaller viewports, extra compression calls can cost more than
    # packing the frame in one pass.
    if width * height < 2_000_000:
        rows = pack_flat(pixels, width, height)
        return zlib_ng.compress(rows, 3) if rows is not None else None
    # A single stream keeps compression history across strips without
    # staging the entire 24 MiB of RGB scanlines for a 4K capture.
    step = max(1, 262144 // (width * 3 + 1))
    first = pack_flat(pixels, width, height, 0, step)
    if first is None:
        return None
    stream = zlib_ng.compressobj(3)
    parts = [stream.compress(first)]
    for y in range(step, height, step):
        parts.append(stream.compress(pack_flat(pixels, width, height, y, min(y + step, height))))
    parts.append(stream.flush())
    return b"".join(parts)


def encode(pixels, size, box, *, allow_flat=True):
    left, top, right, bottom = box
    if compress_rows is None:
        from PIL import Image

        image = Image.frombytes("RGB", size, pixels, "raw", "BGRX")
        stream = io.BytesIO()
        image.crop(box).save(stream, format="PNG", compress_level=1)
        return stream.getvalue()
    data = _flat(pixels, *size) if allow_flat and zlib_ng and box == (0, 0, *size) else None
    if data is None:
        data = compress_rows(pixels, *size, *box)
    header = struct.pack(">IIBBBBB", right - left, bottom - top, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", header)
        + _chunk(b"IDAT", data)
        + _chunk(b"IEND", b"")
    )
