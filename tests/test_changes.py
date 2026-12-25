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
