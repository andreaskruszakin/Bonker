import json
import unittest
from pathlib import Path

from launch import results


class LaunchTests(unittest.TestCase):
    def test_film_uses_the_measured_medians(self):
        rows = [json.loads(line) for line in Path("bench/launch.jsonl").read_text().splitlines()]
        values = results(rows)
        script = Path("film/results.js").read_text()
        self.assertEqual(json.loads(script.split("const results = ")[1].rstrip(";\n")), values)
        self.assertEqual(values["ratio"], 6.2)
        self.assertEqual(values["smaller"], 33)
        with self.assertRaises(ValueError):
            results(rows[:-1])
        rows[0]["dashboard_sha256"] = "different pixels"
        with self.assertRaises(ValueError):
            results(rows)
