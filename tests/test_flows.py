"""Flows against a real server, where the page moves on by itself or hides what it says."""

import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from PIL import Image

from bonker import BonkError, Session

HOME = """<!doctype html><h1>Login</h1>
<button id=late onclick="fetch('/api').then(() => location.href = '/dash')">Sign in</button>
<button id=script onclick="location.href = '/dash'">Go</button>
<form method=post action=/dash><button id=post>Post</button></form>
<form method=post action=/bad><button id=bad>Save</button></form>
<a id=file href=/file>Export</a> <a id=blank target=_blank href=/dash>New tab</a>
<button id=ask onclick="document.title = confirm('Delete it?')">Delete</button>"""

GUARD = """<!doctype html><h1>Edit</h1><input><a href=/dash>Leave</a>
<script>addEventListener("beforeunload", event => event.preventDefault())</script>"""
PAGES = {"/dash": "<h1>Dashboard</h1>", "/api": "ok", "/guard": GUARD}


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, body, kind="text/html"):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        if kind != "text/html":
            self.send_header("Content-Disposition", "attachment")
        self.end_headers()
        self.wfile.write(body.encode())

    def do_GET(self):
        if self.path == "/api":
            time.sleep(0.15)
        if self.path == "/file":
            self.reply(200, "a,b", "text/csv")
        else:
            self.reply(200, PAGES.get(self.path, HOME))

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length", 0)))
        if self.path == "/bad":
            self.reply(422, "<h1>Email is required</h1>")
        else:
            self.reply(200, "<h1>Dashboard</h1>")

    def log_message(self, *_):
        pass


class FlowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        cls.addClassCleanup(server.server_close)
        cls.addClassCleanup(server.shutdown)
        cls.url = f"http://127.0.0.1:{server.server_port}/"
        temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.root = Path(temp.name)
        cls.page = Session(480, 320, timeout=3)
        cls.addClassCleanup(cls.page.close)

    def html(self, body):
        source = self.root / (self._testMethodName + ".html")
        source.write_text("<!doctype html><style>body{margin:0}</style>" + body)
        self.page.open(source)

    def test_the_next_check_follows_a_page_that_navigates_by_itself(self):
        checks = [{"selector": "h1", "text": "Dashboard", "exact": True}]
        actions = {
            "wait": lambda: self.page.wait("h1", "Dashboard"),
            "wait_all": lambda: self.page.wait_all(checks),
            "capture": lambda: self.page.capture(self.root / "dash.png", checks=checks),
        }
        for button in ("#late", "#script", "#post"):
            for name, action in actions.items():
                with self.subTest(button=button, action=name):
                    self.page.open(self.url)
                    self.page.click(button)
                    action()
                    self.assertEqual(self.page.inspect()["controls"], [])

    def test_a_page_that_guards_unsaved_edits_can_be_left(self):
        self.page.open(self.url + "guard")
        self.page.fill("input", "Alex")
        self.assertIn("Bonker left", self.page.click("a")["notices"][0])
        self.page.wait("h1", "Dashboard")

    def test_error_page_after_a_form_can_be_read(self):
        self.page.open(self.url)
        try:
            self.page.click("#bad")
        except BonkError as error:
            self.assertIn("422", str(error))
        self.page.wait("h1", "Email is required")

    def test_a_click_reports_what_a_headless_page_cannot_show(self):
        for button, notice in (
            ("#file", "download"),
            ("#blank", "new window"),
            ("#ask", "'Delete it?'. Bonker answered Cancel"),
        ):
            with self.subTest(button=button):
                self.page.open(self.url)
                clicked = self.page.click(button)
                state = self.page.inspect()
                notices = clicked.get("notices", []) + state.get("notices", [])
                self.assertEqual(len(notices), 1)
                self.assertIn(notice, notices[0])
                self.assertEqual(state["url"], self.url)
                self.assertNotIn("notices", self.page.inspect())

    def test_checked_capture_rejects_text_the_picture_does_not_show(self):
        path = self.root / "hidden.png"
        checks = [{"selector": "#paid", "text": "Paid"}]
        for name, style, extra in (
            ("covered", "", "<div style='position:fixed;inset:0;background:white'>Declined</div>"),
            ("off screen", "position:fixed;left:-400px;width:300px", ""),
            ("below the fold", "margin-top:3000px", ""),
            ("clipped", "clip-path:inset(100%)", ""),
            ("screen reader only", "position:absolute;width:1px;height:1px;overflow:hidden", ""),
        ):
            with self.subTest(name):
                self.html(f'<p id=paid style="{style}">Paid by Alex</p>{extra}')
                self.page.wait_all(checks)
                with self.assertRaisesRegex(BonkError, "covered or off screen"):
                    self.quick(path, checks)
                self.assertFalse(path.exists())
        self.html("<main id=paid>Order<p style='opacity:0'>Paid by Alex</p></main>")
        with self.assertRaisesRegex(BonkError, "Check 1 did not match"):
            self.quick(path, checks)

    def quick(self, path, checks):
        # Rejections run to the deadline. Keep the shared session for the rest.
        source = self.root / (self._testMethodName + ".html")
        with Session(480, 320, timeout=0.6) as page:
            page.open(source)
            page.capture(path, checks=checks)

    def test_checked_capture_accepts_text_a_person_can_see(self):
        checks = [{"selector": "#paid", "text": "Paid"}]
        for name, body in (
            (
                "link over a card",
                "<p id=paid>Paid</p><a href=# style='position:fixed;inset:0'></a>",
            ),
            (
                "dimmed page",
                "<p id=paid>Paid</p><i style='position:fixed;inset:0;background:#0006'></i>",
            ),
            (
                "toast",
                "<main>Shop</main><p id=paid style='position:fixed;top:9px;pointer-events:none'>Paid</p>",
            ),
            ("nested", "<main id=paid><section><p>Paid by <b>Alex</b></p></section></main>"),
            ("scrolled to", "<p id=paid style='margin-top:3000px'>Paid</p>"),
        ):
            with self.subTest(name):
                self.html(body)
                if name == "scrolled to":
                    self.page.scroll("#paid")
                self.page.capture(self.root / "seen.png", checks=checks)

    def test_rows_and_regions_scroll_into_view(self):
        rows = "".join(
            f"<button onclick='document.title={n}' style='display:block;height:30px'>Row {n}</button>"
            for n in range(40)
        )
        self.html(f"""<div style="height:90px;overflow:auto">{rows}</div>
        <footer style="margin-top:2000px;width:50px;height:20px;background:red"></footer>""")
        self.page.click("button:nth-child(6)")
        self.assertEqual(self.page.inspect()["title"], "5")
        path = self.root / "footer.png"
        self.page.capture(path, region="footer")
        with Image.open(path) as image:
            self.assertEqual(image.getcolors(), [(1000, (255, 0, 0))])

    def test_dropdowns_and_dates(self):
        self.html("""<select onchange="document.title=this.value"><option value=1>Small
        <option value=2>Large<option disabled>Sold out</select><input type=date><input type=number>""")
        self.page.fill("select", "Large")
        self.assertEqual(self.page.inspect()["title"], "2")
        for value in ("Sold out", "Huge"):
            with self.assertRaisesRegex(BonkError, "found 0"):
                self.page.fill("select", value)
        self.page.fill("input[type=date]", "2026-12-25")
        self.page.fill("input[type=number]", "42")
        with self.assertRaises(BonkError):
            self.page.fill("input[type=number]", "many")

    def test_motion_goes_on_while_the_agent_thinks(self):
        self.html("""<style>#box{width:80px;height:80px;background:red;transition:margin .1s}
        #box.go{margin-left:200px}</style><div id=box></div>
        <button onclick="box.className='go'" style="height:40px">Go</button>""")
        self.page.click("button")
        time.sleep(0.6)
        path = self.root / "moved.png"
        self.page.capture(path, instant=True)
        with Image.open(path) as image:
            self.assertEqual(image.getpixel((240, 40)), (255, 0, 0))
            self.assertEqual(image.getpixel((40, 40)), (255, 255, 255))

    def test_wait_skips_a_hidden_duplicate(self):
        self.html("<nav hidden>Menu</nav><nav>Menu</nav>")
        self.page.wait("nav", "Menu")
