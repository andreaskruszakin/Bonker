import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fidelity import check_timing, scores


class FidelityTests(unittest.TestCase):
    def test_right_frame_count_with_a_repeated_timestamp_is_not_60_fps(self):
        stream = {
            "codec_name": "h264",
            "profile": "High",
            "width": 3840,
            "height": 2160,
            "pix_fmt": "yuv420p",
            "color_space": "bt709",
            "color_primaries": "bt709",
            "color_transfer": "iec61966-2-1",
            "time_base": "1/15360",
            "duration_ts": 122880,
        }
        frames = [{"pts": index * 256} for index in range(480)]
        with patch("fidelity.subprocess.check_output") as probe:
            probe.return_value = json.dumps({"streams": [stream], "frames": frames})
            check_timing("clip.mp4")
            frames[208] = frames[207]
            probe.return_value = json.dumps({"streams": [stream], "frames": frames})
            with self.assertRaisesRegex(ValueError, "60 fps"):
                check_timing("clip.mp4")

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
