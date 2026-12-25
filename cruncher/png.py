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


def encode(pixels, size, box):
    left, top, right, bottom = box
    if compress_rows is None:
        from PIL import Image

        image = Image.frombytes("RGB", size, pixels, "raw", "BGRX")
        stream = io.BytesIO()
        image.crop(box).save(stream, format="PNG", compress_level=1)
        return stream.getvalue()
    rows = pack_flat(pixels, *size) if zlib_ng and box == (0, 0, *size) else None
    data = zlib_ng.compress(rows, 3) if rows is not None else compress_rows(pixels, *size, *box)
    header = struct.pack(">IIBBBBB", right - left, bottom - top, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", header)
        + _chunk(b"IDAT", data)
        + _chunk(b"IEND", b"")
    )
