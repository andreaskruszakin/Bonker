import json
import unittest
from pathlib import Path

from launch import job_results, results


def rows(name):
    return [json.loads(line) for line in Path(f"bench/{name}.jsonl").read_text().splitlines()]


class LaunchTests(unittest.TestCase):
    def test_film_uses_the_measured_medians(self):
        dashboard, checkout = rows("launch"), rows("job-checkout")
        values = results(dashboard, checkout)
        script = Path("film/results.js").read_text()
        self.assertEqual(json.loads(script.split("const results = ")[1].rstrip(";\n")), values)
        with self.assertRaises(ValueError):
            results(dashboard[:-1], checkout)
        dashboard[0]["dashboard_sha256"] = "different pixels"
        with self.assertRaises(ValueError):
            results(dashboard, checkout)

    def test_readme_quotes_the_measured_medians(self):
        values = results(rows("launch"), rows("job-checkout"))
        readme = Path("README.md").read_text()
        self.assertIn(f"{values['ratio']}×", readme)
        for metric in ("elapsed", "cpu"):
            self.assertIn(f"{values['job'][metric]['reduction']}%", readme)

    def test_checkout_claims_need_every_round_and_a_settled_receipt(self):
        checkout = rows("job-checkout")
        with self.assertRaises(ValueError):
            job_results([r for r in checkout if r["driver"] != "chromium"])
        with self.assertRaises(ValueError):
            job_results(checkout[4:])
        next(r for r in checkout if r["driver"] == "chromium")["moved"] = [2.5]
        with self.assertRaises(ValueError):
            job_results(checkout)
