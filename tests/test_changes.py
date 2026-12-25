import base64
import io
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image, ImageChops

from cruncher import CrunchError, Session, png
from cruncher.worker import Browser


class PatchTests(unittest.TestCase):
    def test_failed_encode_preserves_last_delivered_pixels_and_sequence(self):
        with patch("cruncher.worker.View") as view:
            browser = Browser(3, 5, 1, 1)
        browser.loaded = True
        black = b"\0\0\0\xff" * 15
        middle = black[:28] + b"\xff" + black[29:]
        corners = b"\xff" + middle[1:-2] + b"\xff\xff"
        view.return_value.snapshot.side_effect = [black, middle, middle, corners, corners]

        def capture():
            return browser.handle("changes", {"instant": True}, None)

        first = capture()
        with (
            patch.object(png, "encode", side_effect=RuntimeError("failed")),
            self.assertRaisesRegex(RuntimeError, "failed"),
        ):
            capture()
        retry = capture()
        self.assertEqual(retry["base"], first["frame"])
        self.assertEqual(retry["frame"], first["frame"] + 1)
        self.assertEqual(retry["bounds"], (1, 2, 2, 3))
        self.assertEqual(capture()["bounds"], (0, 0, 3, 5))
        self.assertNotIn("png", capture())

    def test_direct_png_matches_owned_frame_and_preserves_patch_history(self):
        with tempfile.TemporaryDirectory() as folder, Session(321, 239) as page:
            source = Path(folder) / "pattern.html"
            source.write_text("""<style>body{margin:0;overflow:hidden}</style>
                <canvas width=321 height=239></canvas><script>
                const g = document.querySelector("canvas").getContext("2d")
                const image = g.createImageData(321,239)
                for(let i=0;i<image.data.length;i+=4)
                    image.data.set([(i>>2)%251,(i>>4)%239,(i>>6)%211,255],i)
                g.putImageData(image,0,0)
                </script>""")
            page.open(source)
            settled = page.request("png")
            before = page.changes(instant=True)
            self.assertEqual(settled, before["png"])
            direct = Path(folder) / "direct.png"
            page.capture(direct, instant=True)
            self.assertEqual(base64.b64decode(before["png"]), direct.read_bytes())
            page.request("park")
            page.request("park")
            self.assertEqual(page.request("png", instant=True), before["png"])
            after = page.changes()
            self.assertEqual(after["base"], before["frame"])
            self.assertNotIn("png", after)
            with self.assertRaisesRegex(CrunchError, "boolean"):
                page.capture(direct, instant="false")
            with self.assertRaisesRegex(CrunchError, "full viewport"):
                page.capture(direct, instant=True, region="canvas")
            self.assertEqual(base64.b64decode(before["png"]), direct.read_bytes())

    def test_settled_export_never_overwrites_incremental_baseline(self):
        with Session(800, 450, 2) as page:
            page.open("examples/counter.html")
            first = page.changes()
            page.click("#next")
            page.wait("#value", "1")
            settled = page.request("png")
            self.assertEqual(settled, page.request("png", instant=True))
            change = page.changes()
            self.assertEqual(change["base"], first["frame"])
            self.assertGreater(change["bytes"], 0)
            self.assertLess(change["bytes"], first["bytes"])
            self.assertEqual(page.request("png"), settled)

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
    def test_stream_keeps_detailed_rows_and_final_pixel(self):
        width, height = 2049, 1025
        frame = Image.new("RGB", (width, height), (251, 242, 234))
        # One strip has no repeated pixels. The surrounding image still
        # qualifies for flat encoding and must keep the same filter.
        detail = Image.frombytes("RGB", (width, 85), bytes(range(255)) * width)
        frame.paste(detail, (0, 42))
        frame.putpixel((width - 1, height - 1), (1, 2, 3))
        pixels = frame.tobytes("raw", "BGRX")
        reference = png.pack_flat(pixels, width, height)
        with patch.object(png, "pack_flat", wraps=png.pack_flat) as pack:
            self.assertEqual(png._flat(pixels, width, height), png.zlib_ng.compress(reference, 3))
            self.assertGreater(pack.call_count, 1)
            for call in pack.call_args_list:
                start, stop = call.args[-2:]
                self.assertLessEqual((stop - start) * (width * 3 + 1), 256 * 1024)
        data = png.encode(pixels, frame.size, (0, 0, *frame.size))
        with Image.open(io.BytesIO(data)) as result:
            self.assertEqual(result.tobytes(), frame.tobytes())

    @unittest.skipUnless(png.compress_rows, "native packer unavailable")
    def test_strip_bounds_must_be_inside_the_original_buffer(self):
        pixels = bytes(321 * 245 * 4)
        for start, stop in [(-1, 4), (0, 246), (3, 2), (4, 4), (0, -1), (245, 246)]:
            with self.subTest(start=start, stop=stop), self.assertRaises(ValueError):
                png.pack_flat(pixels, 321, 245, start, stop)
        with self.assertRaises(ValueError):
            png.pack_flat(pixels[:-1], 321, 245, 0, 10)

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
