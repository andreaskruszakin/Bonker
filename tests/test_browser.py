import base64
import io
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

from bonker import BonkError, Session
from bonker.mcp import serve


class BrowserTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.temp.cleanup)
        cls.root = Path(cls.temp.name)
        cls.page = Session(480, 320, 2, timeout=3)
        cls.addClassCleanup(cls.page.close)

    def html(self, body):
        source = self.root / (self._testMethodName + ".html")
        source.write_text("<!doctype html><meta charset=utf-8><style>body{margin:0}</style>" + body)
        self.page.open(source)

    def test_checked_capture_preserves_the_last_file_when_payment_changes(self):
        self.html("""<main>Waiting</main>
        <button onclick="pay()">Pay</button>
        <script>
          function pay() {
            const receipt = document.querySelector("main")
            receipt.textContent = "Paid"
            const move = receipt.animate([{transform:"translateY(2px)"}, {transform:"none"}], 250)
            move.onfinish = () => { receipt.textContent = "Cancelled" }
          }
        </script>""")
        path = self.root / "payment.png"
        self.page.capture(path)
        before = path.read_bytes()
        self.page.click("button")
        checks = [{"selector": "main", "text": "Paid", "exact": True}]
        with self.assertRaisesRegex(BonkError, "Check 1") as error:
            self.page.capture(path, checks=checks)
        self.assertNotIn("Paid", str(error.exception))
        self.assertEqual(path.read_bytes(), before)
        checks[0]["text"] = "Cancelled"
        self.page.capture(path, checks=checks)
        self.assertNotEqual(path.read_bytes(), before)

    def test_checks_must_match_in_the_same_page_state(self):
        source = self.root / "alternating.html"
        source.write_text("""<h1>Paid</h1><p>Pending</p>
          <script>
            let paid = true
            function toggle() {
              paid = !paid
              document.querySelector("h1").textContent = paid ? "Paid" : "Cancelled"
              document.querySelector("p").textContent = paid ? "Pending" : "Confirmed"
              requestAnimationFrame(toggle)
            }
            requestAnimationFrame(toggle)
          </script>""")
        with Session(320, 180, timeout=1) as page:
            page.open(source)
            checks = [{"selector": "h1", "text": "Paid"}, {"selector": "p", "text": "Confirmed"}]
            for check in checks:
                page.wait(**check)
            with self.assertRaisesRegex(BonkError, "Timed out"):
                page.wait_all(checks)
            checks[1]["text"] = "Pending"
            result = page.wait_all(checks)
            self.assertTrue(result["matched"])
            self.assertEqual(len(result["bounds"]), 2)
            self.assertLess(result["bounds"][0][1], result["bounds"][1][1])
            with self.assertRaisesRegex(BonkError, "Check 1"):
                page.wait_all([{"selector": "h1, p"}])

    def test_motion_preference_precedes_scripts_and_is_session_local(self):
        source = self.root / "motion.html"
        source.write_text("""<!doctype html>
        <script>document.title = matchMedia('(prefers-reduced-motion: reduce)').matches
            ? 'reduced' : 'normal'</script>
        <style>html {background:blue}
        @media (prefers-reduced-motion: reduce) {html {background:red}}</style>""")
        with Session(320, 180, reduced_motion=True) as reduced:
            for page, title, color in [
                (reduced, "reduced", (255, 0, 0)),
                (self.page, "normal", (0, 0, 255)),
                (reduced, "reduced", (255, 0, 0)),
            ]:
                self.assertEqual(page.open(source)["title"], title)
                shot = self.root / f"{title}.png"
                page.capture(shot)
                with Image.open(shot) as image:
                    self.assertEqual(image.getpixel((0, 0)), color)
        with self.assertRaises(TypeError):
            Session(reduced_motion="false")

    def test_local_module_cannot_shadow_worker(self):
        project = self.root / "sample"
        project.mkdir()
        (project / "bonker.py").write_text("raise ImportError('Wrong package')")
        (project / "index.html").write_text("<title>Local app</title><p>Sample</p>")
        original = Path.cwd()
        try:
            os.chdir(project)
            with patch.dict(os.environ):
                os.environ.pop("PYTHONSAFEPATH", None)
                with Session(320, 180) as page:
                    self.assertEqual(page.open("index.html")["title"], "Local app")
                    page.capture("local.png", instant=True)
        finally:
            os.chdir(original)
        self.assertTrue((project / "local.png").is_file())

    def test_ref_replaced(self):
        self.html(
            """<button id="swap" onclick="this.nextElementSibling.outerHTML='<button>Pay</button>'">Swap</button><button>Pay</button>"""
        )
        old = self.page.inspect()["controls"]
        self.page.click(old[0]["id"])
        with self.assertRaisesRegex(BonkError, "Stale"):
            self.page.click(old[1]["id"])
        self.page.inspect()
        with self.assertRaisesRegex(BonkError, "Stale"):
            self.page.click(old[0]["id"])

    def test_fields_and_real_click(self):
        self.page.open("examples/checkout.html")
        name, submit = self.page.inspect()["controls"]
        self.page.fill(name["id"], "Zoë 王")
        self.page.click(submit["id"])
        self.page.wait("#receipt", "Paid by Zoë 王")
        self.page.request("park")
        self.assertEqual(self.page.inspect()["title"], "Checkout")

    def test_focus_cannot_redirect_or_disable_a_fill(self):
        for change in (
            "this.replaceWith(this.cloneNode())",
            "queueMicrotask(()=>this.replaceWith(this.cloneNode()))",
            "this.disabled = true",
            "this.readOnly = true",
            "this.hidden = true",
            "this.type = 'checkbox'",
            "this.nextElementSibling.focus()",
        ):
            with self.subTest(change=change):
                self.html(f"""<title>No edits</title>
                <input id=name onfocus="{change}" oninput="document.title='changed'">
                <input id=other oninput="document.title='different field'">""")
                with self.assertRaisesRegex(BonkError, "focus"):
                    self.page.fill("#name", "Alex")
                self.assertEqual(self.page.inspect()["title"], "No edits")

    def test_rejected_or_rewritten_edit_never_reports_success(self):
        for handler in (
            'onbeforeinput="event.preventDefault()"',
            "oninput=\"this.value=''\"",
            'oninput="this.replaceWith(this.cloneNode())"',
            'onchange="this.value=this.value.toUpperCase()"',
            "oninput=\"queueMicrotask(()=>this.value='')\"",
        ):
            with self.subTest(handler=handler):
                self.html(f"<input id=field {handler}>")
                target = self.page.inspect()["controls"][0]["id"]
                with self.assertRaises(BonkError) as failure:
                    self.page.fill(target, "private sample")
                self.assertNotIn("private sample", str(failure.exception))

    def test_beforeinput_changes_must_prevent_the_write(self):
        self.html("""<title>Not written</title>
        <input onbeforeinput="queueMicrotask(()=>this.readOnly=true)"
               oninput="document.title='written'">""")
        with self.assertRaisesRegex(BonkError, "rejected"):
            self.page.fill("input", "Alex")
        self.assertEqual(self.page.inspect()["title"], "Not written")

    def test_edit_events_and_multiline_values(self):
        self.html("""<textarea id=notes maxlength=12></textarea><output></output>
        <script>for(const type of ['beforeinput','input','change']) {
          document.querySelector('#notes').addEventListener(type,event=>{
            document.title += type + ':'
            document.querySelector('output').textContent = event.target.value === 'Zoë\\n王' ? 'ok' : 'bad'
          })
        }</script>""")
        with self.assertRaises(BonkError):
            self.page.fill("#notes", "longer than twelve")
        self.assertEqual(self.page.inspect()["title"], "")
        self.page.fill("#notes", "Zoë\r\n王")
        self.page.wait("output", "ok")
        self.assertEqual(self.page.inspect()["title"], "beforeinput:input:change:")

    def test_hover_cannot_redirect_a_press(self):
        for index, change in enumerate(
            [
                "this.hidden=true;other.hidden=false",
                "this.disabled=true",
                "this.textContent='Different'",
                "this.style.transform='translateX(200px)'",
                "this.replaceWith(this.cloneNode(true))",
            ]
        ):
            with self.subTest(change=change):
                self.html(f"""<title>untouched</title>
                <style>button{{position:absolute;left:80px;top:{20 + index * 50}px;width:140px;height:40px}}</style>
                <button id=first onpointerenter="{change}" onclick="document.title='first'">Choose</button>
                <button id=other hidden onclick="document.title='other'">Other</button>""")
                control = self.page.inspect()["controls"][0]
                with self.assertRaisesRegex(BonkError, "hover"):
                    self.page.click(control["id"] if index % 2 else "#first")
                self.assertEqual(self.page.inspect()["title"], "untouched")

    def test_stale_link_destination(self):
        self.html("""<a href="#one" id="target">Read</a>
        <button onclick="document.getElementById('target').href='#two'">Switch</button>""")
        link, switch = self.page.inspect()["controls"]
        self.page.click(switch["id"])
        with self.assertRaisesRegex(BonkError, "Stale"):
            self.page.click(link["id"])
        self.assertNotIn("#two", self.page.inspect()["url"])

    def test_click_waits_for_navigation_and_reports_failure(self):
        destination = self.root / "destination.html"
        destination.write_text("""<h1>Result</h1>
        <a href="#section">Jump</a><a href="missing.html">Missing</a>""")
        self.html('<a href="destination.html">Next</a>')
        self.page.changes(instant=True)
        self.page.click("a")
        self.page.wait("h1", "Result")
        self.assertIsNone(self.page.changes(instant=True)["base"])
        self.assertEqual(self.page.inspect()["url"], destination.as_uri())
        self.page.click('a[href="#section"]')
        self.assertEqual(self.page.inspect()["url"], destination.as_uri() + "#section")
        with Session(480, 320, 2, timeout=0.8) as page:
            page.open(destination)
            with self.assertRaisesRegex(BonkError, "load"):
                page.click('a[href="missing.html"]')
            with self.assertRaisesRegex(BonkError, "Open a page"):
                page.inspect()
            page.open(destination)
            page.wait("h1", "Result")

    def test_prevented_link_keeps_the_current_document(self):
        self.html("""<a href="another.html" onclick="event.preventDefault();
        document.title='Handled'"><span>Show panel</span></a>""")
        self.page.click("a")
        self.assertEqual(self.page.inspect()["title"], "Handled")

    def test_no_hidden_or_ambiguous_click(self):
        self.html(
            '<button disabled>A</button><button id="b">B</button><div style="position:fixed;inset:0"></div>'
        )
        for target in ["button", "button:disabled", "#b", "nonexistent"]:
            with self.subTest(target=target), self.assertRaises(BonkError):
                self.page.click(target)

    def test_capture_region_after_transition(self):
        self.html("""<style>#a{width:120px;height:60px;background:red;transition:background .16s}
        #a.ok{background:blue}@keyframes spin{to{transform:rotate(360deg)}}i{display:block;margin-top:12px;width:40px;height:40px;animation:spin 1s linear infinite;background:red}</style>
        <div id=a></div><i></i><button onclick="document.querySelector('#a').className='ok'">Change</button>""")
        self.page.wait("#a")
        self.page.click("button")
        self.page.wait("#a.ok")
        path = self.root / "sample.png"
        self.page.capture(path, region="#a")
        with Image.open(path) as image:
            self.assertEqual(image.size, (240, 120))
            self.assertEqual(image.getpixel((55, 55)), (0, 0, 255))

    def test_missing_images_do_not_block_the_screenshot(self):
        Image.new("RGB", (40, 40), "blue").save(self.root / "blue.png")
        self.html("""<style>img{display:block;width:40px;height:40px}</style>
        <img id=swap src="missing.png" onerror="this.onerror=null;this.src='blue.png'">
        <img src="also-missing.png"><img src="data:image/png;base64,AAAA">
        <div style="width:40px;height:40px;background:red"></div>""")
        path = self.root / "missing-images.png"
        self.page.capture(path)
        with Image.open(path) as image:
            self.assertEqual(image.getpixel((40, 40)), (0, 0, 255))
            self.assertEqual(image.getpixel((40, 280)), (255, 0, 0))

    def test_crop_follows_moving_parent(self):
        self.html("""<style>main{transition:transform .28s linear}
        article{width:50px;height:50px;background:red}</style>
        <main><article></article></main>
        <button onclick="document.querySelector('main').style.transform='translateX(300px)'">
        Move</button>""")
        self.page.click("button")
        path = self.root / "moving.png"
        self.page.capture(path, region="article")
        with Image.open(path) as image:
            self.assertEqual(image.size, (100, 100))
            self.assertEqual(image.getcolors(), [(10000, (255, 0, 0))])

    def test_clipped_region_matches_full_frame_while_neighbours_change(self):
        self.html("""<style>
          #tile{position:fixed;left:-13px;bottom:-17px;width:131px;height:83px;background:teal}
          #tile::after{content:"";position:absolute;bottom:17px;right:0;width:1px;height:1px;background:red}
          #changing{position:fixed;left:118px;top:0;bottom:0;width:1px}
          </style><div id=tile></div><div id=changing></div>
          <script>let i=0;function paint(){
            document.querySelector('#changing').style.background = ++i%2 ? 'blue' : 'red'
            requestAnimationFrame(paint)
          }paint()</script>""")
        first = self.page.changes(instant=True)
        crop = self.root / "clipped.png"
        self.page.capture(crop, region="#tile")
        with (
            Image.open(crop) as region,
            Image.open(io.BytesIO(base64.b64decode(first["png"]))) as full,
        ):
            self.assertEqual(region.size, (236, 132))
            self.assertEqual(region.getpixel((235, 131)), (255, 0, 0))
            self.assertEqual(region.tobytes(), full.crop((0, 508, 236, 640)).tobytes())
        self.assertEqual(self.page.changes(instant=True)["base"], first["frame"])

    def test_empty_document_can_paint_a_background(self):
        self.html("<style>html{background:#123456}</style>")
        path = self.root / "background.png"
        self.page.capture(path)
        with Image.open(path) as image:
            self.assertEqual(image.getcolors(), [(960 * 640, (18, 52, 86))])

    def test_two_frame_cycle_is_not_stable(self):
        self.html("""<body style="min-height:100vh"><script>let n=0; function change(){
        document.body.style.background = ++n % 2 ? 'red' : 'blue'
        requestAnimationFrame(change)} window.onload=change</script>""")
        for low_memory in (False, True):
            with (
                self.subTest(low_memory=low_memory),
                Session(320, 180, timeout=0.8, low_memory=low_memory) as page,
            ):
                page.open(self.root / (self._testMethodName + ".html"))
                with self.assertRaisesRegex(BonkError, "kept changing"):
                    page.capture(self.root / "two-frame.png")

    def test_low_memory_matches_default_canvas_and_transformed_controls(self):
        source = self.root / "layers.html"
        source.write_text("""<style>
          button{position:fixed;top:20px;left:30px;transform:translate3d(8px,5px,0) rotate(5deg)}
          canvas{display:block}
          </style><canvas></canvas><canvas></canvas>
          <button onclick="if(event.isTrusted)this.textContent='Done'">Run</button>
          <script>
          const [a,b]=document.querySelectorAll('canvas')
          const ctx=a.getContext('2d')
          ctx.fillStyle='teal';ctx.fillRect(0,0,300,150)
          const gl=b.getContext('webgl2',{preserveDrawingBuffer:true})
          if(gl){gl.clearColor(.5,.8,.2,1);gl.clear(gl.COLOR_BUFFER_BIT)}
          document.title=gl?'WebGL':'No WebGL'
          </script>""")
        results = []
        for low_memory in (False, True):
            with Session(480, 320, 2, low_memory=low_memory) as page:
                title = page.open(source)["title"]
                page.click("button")
                page.wait("button", "Done")
                page.request("park")
                frame = page.request("png")
                self.assertEqual(frame, page.changes(instant=True)["png"])
                results.append((title, frame, page.request("png", region="button")))
                page.open("examples/checkout.html")
                page.fill("#name", "Zoë")
                page.click("#buy")
                page.wait_all([{"selector": "#receipt", "text": "Paid by Zoë", "exact": True}])
        self.assertEqual(results[0], results[1])
        with self.assertRaises(TypeError):
            Session(low_memory="false")

    def test_unstable_crop(self):
        self.html("""<div id="a" style="width:200px;height:80px">
        <i style="display:block;width:40px;height:40px"></i></div>
        <script>let n = 0; function frame(){
        document.querySelector("i").style.background = "rgb("+(++n%255)+",80,120)"
        requestAnimationFrame(frame)} frame()</script>""")
        with Session(320, 180, timeout=0.8) as page:
            page.open(self.root / (self._testMethodName + ".html"))
            with self.assertRaisesRegex(BonkError, "kept changing"):
                page.capture(self.root / "unstable.png", region="#a")

    def test_deadline_and_failure(self):
        self.html("<h1>Wait</h1>")
        with Session(320, 180, timeout=0.6) as page:
            page.open(self.root / (self._testMethodName + ".html"))
            with self.assertRaises(BonkError):
                page.wait("#never")
            self.assertEqual(page.inspect()["controls"], [])
            with self.assertRaises(BonkError):
                page.open("http://127.0.0.1:1/")
            with self.assertRaises(BonkError):
                page.inspect()
        self.assertIsNotNone(page.process.poll())

    def test_isolation(self):
        self.html(
            "<button onclick=\"sessionStorage.key1='private'\">Save</button><p id=s></p><script>document.getElementById('s').textContent=sessionStorage.key1||'fresh'</script>"
        )
        self.page.click("button")
        with Session(320, 180, timeout=3) as other:
            other.open(self.root / (self._testMethodName + ".html"))
            other.wait("#s", "fresh")

    def test_mcp_scope(self):
        messages = [
            ("initialize", {"protocolVersion": "2025-11-25"}),
            ("tools/list", {}),
            ("tools/call", {"name": "inspect"}),
            ("tools/call", {"name": "capture", "arguments": {"region": "#next"}}),
            ("tools/call", {"name": "capture", "arguments": {"path": "/tmp/forbidden"}}),
            ("tools/call", {"name": "changes", "arguments": {"instant": "false"}}),
            ("tools/call", {"name": "changes", "arguments": {"instant": True}}),
            ("tools/call", {"name": "changes", "arguments": {"instant": True}}),
        ]
        incoming = "\n".join(
            json.dumps({"jsonrpc": "2.0", "id": i, "method": m, "params": p})
            for i, (m, p) in enumerate(messages)
        )
        with patch("sys.stdin", io.StringIO(incoming)), patch("sys.stdout", io.StringIO()) as out:
            serve("examples/counter.html", width=480, height=320, scale=2, timeout=3)
        results = list(map(json.loads, out.getvalue().splitlines()))
        self.assertIn("reopen", {tool["name"] for tool in results[1]["result"]["tools"]})
        self.assertIn("Next step", results[2]["result"]["content"][0]["text"])
        self.assertTrue(
            base64.b64decode(results[3]["result"]["content"][0]["data"]).startswith(b"\x89PNG")
        )
        self.assertIn("error", results[4])
        self.assertIn("error", results[5])
        first = results[6]["result"]["content"]
        second = results[7]["result"]["content"]
        self.assertEqual(first[1]["type"], "image")
        self.assertEqual(len(second), 1)
        self.assertEqual(
            json.loads(second[0]["text"])["base"], json.loads(first[0]["text"])["frame"]
        )
