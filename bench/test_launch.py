import json
import unittest
from pathlib import Path

from launch import live_results, results


class LaunchTests(unittest.TestCase):
    def setUp(self):
        self.live = [
            json.loads(line)
            for line in Path("bench/memory-verified.jsonl").read_text().splitlines()
        ]

    def test_film_uses_the_measured_medians(self):
        rows = [json.loads(line) for line in Path("bench/launch.jsonl").read_text().splitlines()]
        values = results(rows, self.live)
        script = Path("film/results.js").read_text()
        self.assertEqual(json.loads(script.split("const results = ")[1].rstrip(";\n")), values)
        self.assertEqual(values["ratio"], 6.2)
        self.assertEqual(values["smaller"], 33)
        self.assertEqual(values["live"]["cpu"], {"bonker": 2830, "tuned": 5450, "reduction": 48})
        self.assertEqual(
            values["live"]["elapsed"], {"bonker": 3137.43, "tuned": 3376.42, "reduction": 7}
        )
        with self.assertRaises(ValueError):
            results(rows[:-1], self.live)
        rows[0]["dashboard_sha256"] = "different pixels"
        with self.assertRaises(ValueError):
            results(rows, self.live)

    def test_live_claims_require_tuned_chromium_and_all_eight_screenshots(self):
        with self.assertRaises(ValueError):
            live_results([r for r in self.live if r.get("build") != "chromium-fast"])
        sample = next(r for r in self.live if r.get("build") == "current")
        sample["switch_ms"].pop()
        with self.assertRaises(ValueError):
            live_results(self.live)
