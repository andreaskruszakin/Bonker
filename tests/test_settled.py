import unittest
from unittest.mock import patch

from cruncher.worker import Browser


class SettledTests(unittest.TestCase):
    def setUp(self):
        driver = patch("cruncher.worker.View")
        self.view = driver.start().return_value
        self.addCleanup(driver.stop)
        self.browser = Browser(1, 1, 1, 1)
        self.view.evaluate.return_value = "[0,0,1,1]"
        self.view.presentations = 0

    def test_late_export_needs_a_second_matching_export(self):
        first = b"\x00\x00\xff\xff"
        last = b"\xff\x00\x00\xff"
        self.view.snapshot.side_effect = [first, last, last]
        pixels, _ = self.browser.image(None, False)
        self.assertEqual(pixels, last)
        self.assertEqual(self.view.snapshot.call_count, 3)
        self.assertEqual(self.view.evaluate.call_count, 5)

    def test_idle_export_needs_only_two_paints(self):
        self.view.snapshot.return_value = b"\x00\x00\x00\xff"
        self.browser.image(None, False)
        self.assertEqual(self.view.snapshot.call_count, 2)

    def test_state_lost_during_final_export_rejects_the_image(self):
        self.browser.loaded = True
        self.view.snapshot.return_value = bytes(4)

        def evaluate(_script):
            if self.view.snapshot.call_count == 2:
                raise RuntimeError("Check no longer matches")
            return "[0,0,1,1]"

        self.view.evaluate.side_effect = evaluate
        with self.assertRaisesRegex(RuntimeError, "no longer matches"):
            self.browser.handle("png", {"checks": [{"selector": "main"}]}, None)

    def test_low_memory_checks_the_middle_paint_even_without_a_display_signal(self):
        browser = Browser(1, 1, 1, 1, low_memory=True)
        first, other = bytes(4), b"\0\0\xff\xff"
        self.view.snapshot.side_effect = [first, other, first, first, first]
        pixels, _ = browser.image(None, False)
        self.assertEqual(pixels, first)
        self.assertEqual(self.view.snapshot.call_count, 5)

    def test_compact_crop_reuses_only_after_the_last_byte_matches(self):
        browser = Browser(4, 3, 1, 1)
        pixels = bytearray(range(48))
        self.view.snapshot.side_effect = lambda *, encode: encode(pixels)
        box = (1, 1, 3, 3)
        first = browser.sample(box)
        self.assertEqual(first, pixels[20:28] + pixels[36:44])
        pixels[44] ^= 1
        self.assertIs(browser.sample(box, first), first)
        pixels[43] ^= 1
        second = browser.sample(box, first)
        self.assertNotEqual(second, first)
        self.assertEqual(second, pixels[20:28] + pixels[36:44])

    def test_late_presentation_after_change_needs_another_export(self):
        first, last = bytes(4), b"\x00\x00\xff\xff"

        def capture(**_):
            if self.view.snapshot.call_count == 1:
                return first
            if self.view.snapshot.call_count == 3:
                self.view.presentations += 1
            return last

        self.view.snapshot.side_effect = capture
        pixels, _ = self.browser.image(None, False)
        self.assertEqual(pixels, last)
        self.assertEqual(self.view.snapshot.call_count, 4)
