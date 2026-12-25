import base64
import io
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image, ImageChops

from cruncher import Session, png


class PatchTests(unittest.TestCase):
    @unittest.skipUnless(png.compress_rows, "native packer unavailable")
    def test_rgb_rows_end_exactly_at_each_width(self):
        for width in range(256, 264):
            with self.subTest(width=width):
                # Keep most of each row flat but vary the last sixteen pixels.
                # Every possible four-pixel tail sees distinct RGB values.
                rows = [
                    bytes([y % 256, 34, 97, 255]) * (width - 16) + bytes(range(64))
                    for y in range(257)
                ]
                pixels = b"".join(rows)
                packed = png.pack_flat(pixels, width, len(rows))
                expected = Image.frombytes("RGB", (width, len(rows)), pixels, "raw", "BGRX")
                self.assertEqual(len(packed), (width * 3 + 1) * len(rows))
                for y in range(len(rows)):
                    start = y * (width * 3 + 1)
                    row = expected.crop((0, y, width, y + 1))
                    self.assertEqual(packed[start : start + width * 3 + 1], b"\0" + row.tobytes())

    def test_flat_rows_match_full_rgb_even_at_odd_width(self):
        size = (513, 257)
        box = (0, 0, *size)
        frame = Image.new("RGB", size, (12, 130, 248))
        frame.paste((143, 2, 23), (1, 1, 512, 256))
        frame.putpixel((512, 256), (201, 33, 98))
        pixels = frame.tobytes("raw", "BGRX")
        encoded = png.encode(pixels, size, box)
        with patch.object(png, "zlib_ng", None):
            reference = png.encode(pixels, size, box)
        for data in (encoded, reference):
            with Image.open(io.BytesIO(data)) as decoded:
                self.assertEqual(decoded.tobytes(), frame.tobytes())

    @unittest.skipUnless(png.compress_rows and png.zlib_ng, "native flat encoder unavailable")
    def test_only_large_flat_viewports_use_fast_path(self):
        size = (320, 240)
        flat = bytes(320 * 240 * 4)
        with patch.object(png.zlib_ng, "compress", wraps=png.zlib_ng.compress) as compress:
            png.encode(flat, size, (0, 0, *size))
            png.encode(flat, size, (1, 1, *size))
            png.encode(bytes(range(256)) * 1200, size, (0, 0, *size))
            png.encode(bytes(64 * 64 * 4), (64, 64), (0, 0, 64, 64))
            self.assertEqual(compress.call_count, 1)
        with self.assertRaises(ValueError):
            png.encode(flat[:-1], size, (0, 0, *size))

    def test_lossless_edges_and_fallback(self):
        for size in [(1, 1), (39, 7), (321, 101)]:
            pixels = os.urandom(size[0] * size[1] * 4)
            expected = Image.frombytes("RGB", size, pixels, "raw", "BGRX")
            box = (size[0] // 3, size[1] // 2, *size)
            native = png.encode(pixels, size, box)
            with patch.object(png, "compress_rows", None):
                portable = png.encode(pixels, size, box)
            for data in (native, portable):
                decoded = Image.open(io.BytesIO(data))
                self.assertEqual(decoded.tobytes(), expected.crop(box).tobytes())
            self.assertIsNone(png.bounds(pixels, pixels, *size))
            for index in {0, len(pixels) // 8, len(pixels) // 4 - 1}:
                other = bytearray(pixels)
                other[index * 4] ^= 3
                y, x = divmod(index, size[0])
                self.assertEqual(png.bounds(pixels, bytes(other), *size), (x, y, x + 1, y + 1))

    def test_reconstruct_every_step(self):
        with tempfile.TemporaryDirectory() as folder, Session(800, 450, 2) as page:
            page.open("examples/counter.html")
            canvas = Image.new("RGB", (1600, 900))
            for i in range(11):
                if i:
                    page.click("#next")
                    page.wait("#value", str(i))
                result = page.changes(instant=True)
                self.assertEqual(result["frame"], i + 1)
                self.assertEqual(result["base"], i or None)
                image = Image.open(io.BytesIO(base64.b64decode(result["png"])))
                canvas.paste(image, result["bounds"][:2])
                file = Path(folder) / "full.png"
                page.capture(file, instant=True)
                with Image.open(file) as expected:
                    self.assertIsNone(ImageChops.difference(canvas, expected).getbbox())
            self.assertNotIn("png", page.changes(instant=True))
            self.assertIsNone(page.changes(reset=True, instant=True)["base"])
            page.open("examples/checkout.html")
            self.assertIsNone(page.changes(instant=True)["base"])
