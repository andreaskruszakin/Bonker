import json
import os
import subprocess as sp
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

from cruncher import CrunchError, Session
from cruncher.media import compare, encoder_input


class MediaTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)

    def test_frame_order(self):
        page = self.folder / "movie.html"
        page.write_text("""<body style="margin:0"><script>
        window.render = async t => {
            await new Promise(resolve => requestAnimationFrame(resolve))
            if (document.hidden) throw Error('unexpected hidden page')
            document.body.style.background='rgb('+Math.round(t*30)*10+',20,90)'
        }
        </script>""")
        path = self.folder / "movie.mp4"
        with Session(320, 180, 2) as session:
            session.open(page)
            session.record(path, frames=24, fps=30)
        info = json.loads(
            sp.check_output(["ffprobe", "-v", "error", "-show_streams", "-of", "json", path])
        )["streams"]
        self.assertEqual(len(info), 1)
        stream = info[0]
        self.assertEqual(
            (stream["width"], stream["height"], stream["r_frame_rate"], stream["nb_frames"]),
            (640, 360, "30/1", "24"),
        )
        samples = sp.check_output(
            [
                "ffmpeg",
                "-v",
                "error",
                "-i",
                path,
                "-vf",
                "crop=2:2:100:100",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "pipe:1",
            ]
        )
        for i, v in enumerate(samples[::12]):
            self.assertLessEqual(abs(v - i * 10), 4, (i, v))

    def test_hidden_render_restores_page_after_success_and_failure(self):
        page = self.folder / "hidden.html"
        page.write_text("""<body><output id="status">ready</output><script>
        const statusLine = document.getElementById("status")
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden) requestAnimationFrame(() => statusLine.textContent = "resumed")
        })
        window.render = async t => {
            if (!document.hidden) {
                await new Promise(resolve => document.addEventListener(
                    "visibilitychange", resolve, {once: true}))
            }
            if (!document.hidden) throw Error("expected a hidden view")
            statusLine.textContent = "filming"
            if (t > 0) throw Error("intentional failure")
        }
        window.render.canRunHidden = true
        </script>""")
        with Session(320, 180, timeout=3) as session:
            session.open(page)
            session.record(self.folder / "one.mp4", frames=1)
            session.wait("#status", "resumed")
            with self.assertRaisesRegex(CrunchError, "intentional failure"):
                session.record(self.folder / "two.mp4", frames=2)
            session.wait("#status", "resumed")
        self.assertFalse((self.folder / "two.mp4").exists())

    def test_failed_record_preserves_output(self):
        dest = self.folder / "movie.mp4"
        dest.write_text("original")
        page = self.folder / "bad.html"
        page.write_text(
            "<body><script>window.render=t=>{if(t>0)throw new Error('render failed')}</script>"
        )
        with Session(320, 180) as session:
            session.open(page)
            with self.assertRaises(CrunchError):
                session.record(dest, frames=3)
        self.assertEqual(dest.read_text(), "original")
        self.assertEqual(list(self.folder.glob("*.mp4")), [dest])

    def test_stalled_encoder_is_reaped_on_write_and_finish(self):
        command = [sys.executable, "-c", "import signal; signal.pause()"]
        launch = sp.Popen
        children = []

        def start(*args, **kwargs):
            child = launch(*args, **kwargs)
            children.append(child)
            return child

        for payload, message in [(bytes(8 * 1024 * 1024), "stopped reading"), (b"", "finish")]:
            with self.subTest(bytes=len(payload)), patch.object(sp, "Popen", start):
                with (
                    self.assertRaisesRegex(CrunchError, message),
                    encoder_input(command, timeout=0.25) as send,
                ):
                    send(payload)
                child = children.pop()
                self.assertIsNotNone(child.returncode)
                with self.assertRaises(ChildProcessError):
                    os.waitpid(child.pid, os.WNOHANG)

    def test_encoder_exit_does_not_publish_a_partial_movie(self):
        executable = self.folder / "ffmpeg"
        dest = self.folder / "old.mp4"
        dest.write_bytes(b"previous")
        with (
            patch.dict(os.environ, PATH=f"{self.folder}:{os.environ['PATH']}"),
            Session(640, 360) as session,
        ):
            session.open("examples/counter.html")
            for command in ("exit 1", "cat >/dev/null"):
                executable.write_text(f"#!/bin/sh\n{command}\n")
                executable.chmod(0o755)
                with self.subTest(command=command), self.assertRaises(CrunchError):
                    session.record(dest, frames=4)
            self.assertEqual(session.inspect()["title"], "Counter")
        self.assertEqual(dest.read_bytes(), b"previous")
        self.assertEqual(list(self.folder.glob("*.mp4")), [dest])

    def test_change_at_single_pixel(self):
        a, b, pair = [self.folder / f"{name}.png" for name in "abc"]
        image = Image.new("RGB", (40, 30), "white")
        image.save(a)
        image.putpixel((8, 9), (0, 0, 1))
        image.save(b)
        self.assertEqual(
            compare(a, b, pair), {"changed": 1, "pixels": 1200, "bounds": (8, 9, 9, 10)}
        )
        with self.assertRaises(ValueError):
            compare(a, pair, None)
