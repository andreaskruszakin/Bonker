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
        self.view.snapshot.side_effect = [first, last, last, last]
        pixels, _ = self.browser.image(None, False)
        self.assertEqual(pixels, last)
        self.assertGreaterEqual(self.view.snapshot.call_count, 3)

    def test_idle_export_needs_only_two_paints(self):
        self.view.snapshot.return_value = b"\x00\x00\x00\xff"
        self.browser.image(None, False)
        self.assertEqual(self.view.snapshot.call_count, 2)
