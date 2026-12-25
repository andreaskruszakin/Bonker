import unittest
from unittest.mock import patch

from parallel import DRIVERS
from report import parallel_results, rows


class ParallelResultsTests(unittest.TestCase):
    def test_complete_runs_keep_screenshot_cost_and_final_memory(self):
        schedules = list(parallel_results(DRIVERS))
        self.assertEqual(len(schedules), 2)
        for _, groups in schedules:
            for group in groups:
                for row in group:
                    self.assertEqual(row["pss_mib"], row["saved_pss_mib"])
                    self.assertAlmostEqual(
                        row["cpu_ms"], row["checked_cpu_ms"] + row["saved_cpu_ms"]
                    )
                    self.assertAlmostEqual(
                        row["total_ms"], row["ready_ms"] + row["checked_ms"] + row["saved_ms"]
                    )

    def test_duplicate_driver_or_wrong_schedule_cannot_replace_a_missing_run(self):
        samples = rows("parallel")
        for replacement in (samples[1], {**samples[0], "simultaneous": True}):
            with (
                patch("report.rows", return_value=[replacement, *samples[1:]]),
                self.assertRaises(ValueError),
            ):
                next(parallel_results(DRIVERS))
