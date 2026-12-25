import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fidelity import scores


class FidelityTests(unittest.TestCase):
    @patch("fidelity.FRAMES", 3)
    def test_checks_every_score_in_sequence(self):
        with tempfile.TemporaryDirectory() as directory:
            stats = Path(directory) / "rgb.log"
            for indices, values in [
                ([1, 2], [1, 1]),
                ([1, 2, 2], [1, 1, 1]),
                ([1, 2, 3], [1, 0.94, 1]),
                ([1, 2, 3], [1, "nan", 1]),
                ([1, 2, 3], [1, 0.96, 1]),
            ]:
                stats.write_text(
                    "".join(
                        f"n:{index} R:1 G:1 B:1 All:{value} (inf)\n"
                        for index, value in zip(indices, values, strict=True)
                    )
                )
                with self.subTest(indices=indices, values=values):
                    if values == [1, 0.96, 1]:
                        self.assertEqual(scores(stats)["worst_frame"], 2)
                    else:
                        with self.assertRaises(ValueError):
                            scores(stats)
