import base64
import io
import json
import os
import select
import signal
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image


class AgentTests(unittest.TestCase):
    def start(self, source, *options, **env):
        self.proc = subprocess.Popen(
            [sys.executable, "-m", "bonker", "mcp", source, "--timeout", "1", *options],
            env=os.environ | env,
            text=True,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
        )
        self.addCleanup(self.stop)
        self.sequence = 0
        self.request("initialize", protocolVersion="2025-11-25")

    def stop(self):
        self.proc.stdin.close()
        try:
            self.assertEqual(self.proc.wait(timeout=5), 0)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait()
            raise
        finally:
            self.proc.stdout.close()

    def request(self, method, **params):
        self.sequence += 1
        message = {"jsonrpc": "2.0", "id": self.sequence, "method": method, "params": params}
        print(json.dumps(message), file=self.proc.stdin, flush=True)
        if not select.select([self.proc.stdout], [], [], 8)[0]:
            self.fail(f"MCP did not answer {method}")
        reply = json.loads(self.proc.stdout.readline())
        self.assertEqual(reply["id"], self.sequence)
        return reply

    def tool(self, name, **args):
        return self.request("tools/call", name=name, arguments=args)

    def test_discovery_and_invalid_requests_do_not_need_webkit(self):
        self.start("examples/counter.html", BONKER_WPE="/no-such-runtime")
        self.assertIn("result", self.request("ping"))
        self.assertIn("tools", self.request("tools/list")["result"])
        self.assertIn("result", self.tool("park"))
        self.assertIn("error", self.tool("reopen", source="examples/checkout.html"))
        self.assertIn("error", self.tool("capture", instant=True, region="#next"))
        self.assertIn("error", self.tool("capture", instant=True, checks=[{"selector": "main"}]))
        self.assertIn("error", self.tool("fill", target="#next"))
        for checks in (
            [],
            [{}],
            ["#value"],
            [{"selector": "p", "exact": True}],
            [{"selector": "#value", "text": 1}],
            [{"selector": "p"}] * 33,
        ):
            self.assertIn("error", self.tool("wait_all", checks=checks))
            self.assertIn("error", self.tool("capture", checks=checks))
        self.assertTrue(self.tool("inspect")["result"]["isError"])

    def test_capture_does_not_send_a_crop_when_the_page_check_fails(self):
        self.start("examples/counter.html")
        checks = [{"selector": "#value", "text": "1", "exact": True}]
        failed = self.tool("capture", region="#next", checks=checks)["result"]
        self.assertTrue(failed["isError"])
        self.assertEqual([item["type"] for item in failed["content"]], ["text"])
        self.tool("click", target="#next")
        (image,) = self.tool("capture", region="#next", checks=checks)["result"]["content"]
        self.assertEqual(image["type"], "image")
        self.assertEqual(image, self.tool("capture", region="#next")["result"]["content"][0])

    def test_wait_all_checks_the_whole_number(self):
        self.start("examples/counter.html")
        for _ in range(10):
            self.tool("click", target="#next")
        checks = [{"selector": "#value", "text": "1", "exact": True}, {"selector": "#next"}]
        self.assertTrue(self.tool("wait_all", checks=checks)["result"]["isError"])
        checks[0]["text"] = "10"
        result = self.tool("wait_all", checks=checks)["result"]
        self.assertEqual(len(json.loads(result["content"][0]["text"])["bounds"]), 2)

    def test_low_memory_survives_release_and_resume(self):
        self.start("examples/counter.html", "--low-memory", "--reduced-motion")
        frames = []
        for _ in range(2):
            self.assertNotIn("isError", self.tool("click", target="#next")["result"])
            self.tool("park")
            check = self.tool(
                "wait_all", checks=[{"selector": "#value", "text": "1", "exact": True}]
            )
            self.assertNotIn("isError", check["result"])
            frames.append(self.tool("capture", region="#value")["result"]["content"][0]["data"])
            self.tool("release")
        self.assertEqual(frames[0], frames[1])

    def test_next_action_recovers_after_the_worker_dies(self):
        self.start("examples/counter.html")
        self.tool("inspect")
        children = Path(f"/proc/{self.proc.pid}/task/{self.proc.pid}/children").read_text()
        os.kill(int(children.split()[0]), signal.SIGKILL)
        self.assertTrue(self.tool("inspect")["result"]["isError"])
        self.assertNotIn("isError", self.tool("inspect")["result"])

    def test_release_drops_worker_and_control_ids_but_keeps_connection(self):
        self.start("examples/counter.html")
        children = Path(f"/proc/{self.proc.pid}/task/{self.proc.pid}/children")
        self.assertFalse(children.read_text().split())

        def inspect_id():
            info = self.tool("inspect")["result"]["content"][0]["text"]
            return json.loads(info)["controls"][0]["id"]

        old = inspect_id()
        self.assertEqual(len(children.read_text().split()), 1)
        self.tool("click", target=old)
        self.tool("changes", instant=True)
        for _ in range(2):
            self.assertIn("result", self.tool("release"))
            self.assertFalse(children.read_text().split())
        self.assertIn("result", self.request("ping"))
        new = inspect_id()
        self.assertNotEqual(old, new)
        self.assertTrue(self.tool("click", target=old)["result"]["isError"])
        self.assertFalse(self.tool("wait", selector="#value", text="0")["result"].get("isError"))
        self.assertFalse(self.tool("click", target=new)["result"].get("isError"))
        changes = self.tool("changes", instant=True)["result"]["content"]
        self.assertIsNone(json.loads(changes[0]["text"])["base"])

    def test_reopen_only_reloads_configured_source_and_resets_patches(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        source = Path(folder.name) / "first.html"
        source.write_text('<title>Start</title><a href="missing.html">Broken</a>')
        self.start(source)
        first = self.tool("inspect")["result"]["content"]
        target = json.loads(first[0]["text"])["controls"][0]["id"]
        self.tool("changes", instant=True)
        self.assertTrue(self.tool("click", target=target)["result"]["isError"])
        self.assertIn("error", self.tool("reopen", url="https://example.com"))
        reopened = self.tool("reopen")["result"]["content"]
        self.assertEqual(json.loads(reopened[0]["text"])["url"], source.as_uri())
        self.assertTrue(self.tool("click", target=target)["result"]["isError"])
        change = self.tool("changes", instant=True)["result"]["content"]
        self.assertIsNone(json.loads(change[0]["text"])["base"])
        self.assertEqual(change[1]["type"], "image")

    def test_live_stdio_reconstructs_each_frame_across_park(self):
        self.start("examples/counter.html")
        controls = self.tool("inspect")["result"]["content"]
        button = json.loads(controls[0]["text"])["controls"][0]
        canvas = Image.new("RGB", (1280, 720))
        prior = None
        for step in range(11):
            if step == 5:
                self.tool("park")
            if step:
                self.tool("click", target=button["id"])
                state = self.tool("wait", selector="#value", text=str(step))
                self.assertFalse(state["result"].get("isError"))
            info, image = self.tool("changes", instant=True)["result"]["content"]
            frame = json.loads(info["text"])
            self.assertEqual(frame["base"], prior)
            prior = frame["frame"]
            with Image.open(io.BytesIO(base64.b64decode(image["data"]))) as tile:
                canvas.paste(tile, frame["bounds"])
            (full,) = self.tool("capture", instant=True)["result"]["content"]
            with Image.open(io.BytesIO(base64.b64decode(full["data"]))) as reference:
                self.assertEqual(canvas.tobytes(), reference.tobytes())
