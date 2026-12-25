import json
import os
import re
import subprocess
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

import bonker
import cruncher
from bonker.mcp import TOOLS
from bonker.session import runtime


class BonkerTests(unittest.TestCase):
    def test_public_client_aliases_use_one_implementation(self):
        self.assertIs(bonker.Session, cruncher.Session)
        self.assertIs(bonker.BonkError, cruncher.CrunchError)
        for module in ("bonker", "cruncher"):
            output = subprocess.check_output([sys.executable, "-m", module, "--help"], text=True)
            self.assertTrue(output.startswith("usage: bonker "))

    def test_mcp_identifies_as_bonker(self):
        request = {"jsonrpc": "2.0", "id": 1, "method": "initialize"}
        output = subprocess.check_output(
            [sys.executable, "-m", "bonker", "mcp", "examples/checkout.html"],
            input=json.dumps(request) + "\n",
            text=True,
        )
        self.assertEqual(json.loads(output)["result"]["serverInfo"]["name"], "bonker")

    def test_new_runtime_setting_takes_precedence(self):
        root = runtime()
        with patch.dict(os.environ, CRUNCHER_WPE=str(root), BONKER_WPE=""):
            self.assertEqual(runtime(), root)
            os.environ["BONKER_WPE"] = str(Path("/no-such-bonker-runtime"))
            with self.assertRaisesRegex(bonker.BonkError, "BONKER_WPE"):
                runtime()

    def test_readme_badges_match_the_package(self):
        root = Path(__file__).resolve().parent.parent
        readme = (root / "README.md").read_text()
        project = (root / "pyproject.toml").read_text()
        minimum = re.search(r'requires-python = ">=([\d.]+)"', project)[1]
        self.assertIn(f'version = "{bonker.__version__}"', project)
        self.assertIn(f'alt="Version {bonker.__version__} alpha"', readme)
        self.assertIn(f'alt="Python {minimum} or newer"', readme)
        self.assertIn(f'alt="{len(TOOLS)} MCP tools"', readme)
