<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/mark-dark.svg">
    <img src="assets/mark.svg" width="72" alt="">
  </picture>
  <br>
  Bonker
</h1>

<p align="center">
  <strong>A headless WebKit driver for AI agents on Linux. It clicks through your app, checks the result and saves the screenshot.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-0.1.0%20alpha-18191b?style=flat-square&labelColor=26282d" alt="Version 0.1.0 alpha">
  <img src="https://img.shields.io/badge/Linux-x86--64-18191b?style=flat-square&labelColor=26282d" alt="Linux x86-64">
  <img src="https://img.shields.io/badge/python-3.10%2B-18191b?style=flat-square&labelColor=26282d" alt="Python 3.10 or newer">
  <img src="https://img.shields.io/badge/MCP-11%20tools-18191b?style=flat-square&labelColor=26282d" alt="11 MCP tools">
  <img src="https://img.shields.io/badge/driver-57%20KB-18191b?style=flat-square&labelColor=26282d" alt="57 KB driver, WebKit not included">
  <img src="https://img.shields.io/badge/engine-WPE%20WebKit-18191b?style=flat-square&labelColor=26282d" alt="WPE WebKit engine">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-18191b?style=flat-square&labelColor=26282d" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#architecture">Architecture</a> |
  <a href="#try-a-checkout">Quick start</a> |
  <a href="#connect-an-agent">Connect an agent</a> |
  <a href="bench/README.md">Benchmarks</a> |
  <a href="docs/LINUX.md">Linux guide</a>
</p>

<p align="center">
  <img src="assets/demo.gif" alt="Bonker taps through a tea bowl checkout and compares warm screenshots on Linux">
</p>

Bonker is a browser driver. You install it as a development tool, and your agent, script or CI job uses it to open a page, click through it and prove what happened. No Chrome and no desktop needed.

**Linux alpha.** Use it on trusted apps and fixtures. Bonker drives [WPE WebKit](https://wpewebkit.org/) directly. Playwright supplies the engine, a separate download of about 300 MB once unpacked. Each session owns a fresh browser view and discards its storage on exit.

## How fast is it?

[`bench/job.py`](bench/README.md#whole-jobs) times a whole job from launch to exit. Playwright runs the way its docs show: a click, a wait and `page.screenshot()`. Both check the same text before saving a picture. The drivers took turns on one busy Linux host.

![Time and CPU for a checkout, ten counter steps and a real documentation app](assets/jobs.svg)

- **Instant mode took 44% less time on the checkout, 64% on ten steps and 27% on a real app.** It finished first in every round. Like Playwright, it saves the page as it is once the check passes.
- **The default waits for motion to end.** On the docs app, where every page change animates, 71 of Playwright's 80 pictures show a transition halfway. None of Bonker's 80 do. Waiting costs time. That job took 62% longer than Playwright, while the two still pages took 26% and 33% less.
- **CPU time was 47% lower on the checkout and about the same on the docs app**, both in instant mode.
- **Memory is a draw for one agent.** Bonker used 256 to 408 MiB and Chromium 273 to 388. For several agents at once, [one shared Chromium uses less](docs/LINUX.md#when-three-agents-work-together).
- **Warm screenshots are 5.6× faster.** 26 ms against 146 ms on one open [dashboard](bench/README.md#bonker-announcement), in instant mode. This leaves out launch and motion checks.

WebKit draws some pages differently, so keep a Chromium test for anything that is specific to Chromium.

## Architecture

The MCP server, the CLI and the Python client all use the same `Session`. Each session starts one worker process, and that worker owns one WebKit view. If a page crashes, it takes down that session and leaves your agent running.

```mermaid
flowchart LR
  subgraph In["Your agent, script or CI"]
    MCP["MCP server<br/>11 tools over stdio"]
    CLI["CLI<br/>test, capture, record"]
    PY["Python<br/>bonker.Session"]
  end

  subgraph Worker["One worker per session"]
    CMD["Commands<br/>JSON over a private socket"]
    DRV["WebKit driver<br/>wpe.py, no Playwright layer"]
    CMD --> DRV
  end

  subgraph Engine["WPE WebKit, headless"]
    PAGE["Your app<br/>real clicks, fresh storage"]
  end

  subgraph Out["What you get back"]
    TXT["Pass or fail<br/>controls and text as JSON"]
    PNG["PNG<br/>the viewport or one element"]
    MP4["MP4<br/>frames sent to FFmpeg"]
  end

  MCP & CLI & PY --> CMD
  DRV --> PAGE
  PAGE --> TXT & PNG & MP4
```

## Try a checkout

```sh
git clone https://github.com/andreaskruszakin/Bonker
cd Bonker
```

CI tests installed wheels on Ubuntu 24.04 and Debian 12 on x86-64. This setup requires Python 3.10+ with `python3-venv`, and Node 20+. Install Git LFS before cloning if you want the [Bonker announcement](exports/bonker-15s.mp4).

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install .
npx -y playwright@1.66.1 install webkit
bonker doctor
bonker inspect examples/checkout.html
bonker test examples/checkout.html examples/checkout.json
```

Upgrading from Cruncher? Install `bonker-linux` from this checkout in a fresh virtual environment. Existing `cruncher` commands and `from cruncher import Session, CrunchError` still work. Use `bonker`, `from bonker import Session, BonkError` and `BONKER_WPE` for new jobs. The old runtime variable `CRUNCHER_WPE` still works when the new one is unset.

The [checkout flow](examples/checkout.json) fills in Alex's name, clicks Place order and checks that "Paid by Alex" and "$12" appear together as the receipt settles. A failed check leaves the previous `out/receipt.png` intact. The demo rejects synthetic clicks.

On a bare Ubuntu runner, `npx -y playwright@1.66.1 install-deps webkit` installs the OS libraries with administrator privileges. For native PNG encoding install `build-essential`, `python3-dev` and `libdeflate0` before building. Set `BONKER_WPE` to a compatible `minibrowser-wpe` directory to use an existing runtime. A DRM device warning on stderr is harmless if `doctor` reports `webkit: ready`.

`doctor` reports `libdeflate` or the Pillow fallback. With `flat_png` enabled, Bonker uses zlib-ng for screenshots with repeated colours. At two million pixels or more, it packs up to 256 KiB of rows at a time. Small patches, crops and detailed images keep the original encoder. Both paths preserve every RGB pixel.

## What it can do on a page

- **Click** links, buttons and other controls with real pointer events. A control that is off screen or clipped inside a list scrolls into view first. A covered one fails.
- **Fill** text, number, date and time fields, and pick a dropdown option by its label. `fill` sends synthetic `beforeinput`, `input` and `change` events, and reports an error if the page rejects or rewrites the value.
- **Follow** redirects, form posts and `location.href` changes. The next check runs on the page that opened. A 4xx or 5xx answer fails the click and leaves the error page open to read.
- **Report** what a headless page cannot show. A reply carries `notices` when the page opened a dialog, a new window or a download.

It does not do these yet, so keep Playwright for them:

- `confirm` always gets Cancel, new windows stay closed and downloads are not saved.
- It cannot press keys, hover on its own, upload files, or work inside iframes, shadow DOM and rich text editors.
- It has no option to accept a self-signed HTTPS certificate. Use `http://localhost`.
- A checked screenshot tests whether text is covered, clipped or off screen. It does not judge contrast, so white text on white still passes.

## Decide what the agent needs to see

```python
from bonker import Session

with Session(800, 450, scale=2) as page:
    page.open("examples/counter.html")
    for step in range(1, 11):
        button, = page.inspect()["controls"]
        page.click(button["id"])
        page.wait_all([{"selector": "#value", "text": str(step), "exact": True}])
    page.capture("out/ten.png", checks=[{"selector": "#value", "text": "10", "exact": True}])
```

`inspect` returns labels, IDs and CSS coordinates for up to 500 controls in the main document. It is the only view of the page an agent gets as text, so use `wait` or a picture for everything that is not a control. An ID expires on the next inspection. Bonker rejects replaced controls, ambiguous selectors and covered centres. Use `wait` for a visible selector and optional substring that prove the action worked. A quiet page can still be waiting for data.

Use `wait_all` when several facts must hold together. A heading can change while the agent waits for the receipt. Bonker checks all 1 to 32 conditions in the same page sample and returns their CSS bounds in order. Each selector must match exactly one element and that element must be visible. `exact` compares the whole rendered text, so `1` cannot pass for `10`. The page can still change after the check.

When the screenshot is the evidence, pass the same `checks` list to `capture` in Python, a JSON flow or MCP. Bonker waits for those conditions, checks again after motion, on each sampled tick and immediately after the final export. A failed recheck returns an error without an image. The text you check must be on screen and uncovered, or the capture fails and says so. Use `scroll` to bring it into view. Checks cover the viewport even when the PNG shows a crop. They sample the page at those points, so brief changes between samples can escape detection. Omit `instant` when using checks.

After moving the pointer, Bonker checks the original control again before pressing. If a hover replaces the button or changes its destination, inspect again. A click waits for a document load that WebKit starts during that action. App-managed navigation and delayed work still need a `wait` for the expected result.

For a reduced-motion check, add `--reduced-motion` to a browser command or use `Session(reduced_motion=True)`. WebKit sets the preference before the first script runs. CSS and `matchMedia` both see it. The page decides which effects to stop. Leave the flag off to check normal motion.

For agents that mainly click and check page state, use `bonker mcp examples/checkout.html --low-memory` or `Session(low_memory=True)`. Browser commands accept the same flag. It lets WebKit allocate display layers on demand at the requested resolution. Keep the default for frequent screenshots. Low-memory mode checks an extra frame on quiet pages, so a settled capture can take longer. [Compare both workloads](docs/LINUX.md#low-memory-sessions).

- **One picture.** `capture` waits for fonts, visible images and finite animations. It compares export pixels over two animation ticks and returns the image it checked. `--region` checks the visible part of one element. Use `--instant` only for a static viewport whose state you have checked.
- **Every step.** Call `page.changes()` after each action. The first response carries a full base64 PNG. Paste each later PNG at the top left of `bounds` in device pixels. Advance `frame` even when there is no image. If `base` differs from your last frame, call `page.changes(reset=True)`. A change spanning the screen can cost as much as a full PNG.
- **Two versions.** `bonker compare before.png after.png -o pair.png --check` saves a side-by-side pair and reports the count and bounds of changed pixels. Exit codes are 0 for equal, 1 for different with `--check`, and 2 for errors.

## Connect an agent

Add Bonker to your agent's MCP settings with the full path to the installed command and the page it should test.

```json
{
  "mcpServers": {
    "bonker": {
      "command": "/absolute/path/to/.venv/bin/bonker",
      "args": ["mcp", "http://localhost:3000"]
    }
  }
}
```

To try it on the sample checkout, run `bonker mcp examples/checkout.html` from the repository root. Connecting, listing tools and pinging the server start no browser. The first page action loads the configured source. The client can `inspect`, `click`, `scroll`, `fill`, `wait`, `wait_all`, `capture` and request `changes`. Images come back inline. The server exposes no arbitrary script or output path tool.

- `park` pauses presentation and keeps the page. An open page runs between actions, as it would in a window, so park one that animates while the agent works on something else.
- `reopen` returns to the configured source in the same session, for example after a failed link. It takes no URL.
- `release` closes the browser and discards its storage while the MCP connection stays open. The next page action starts a fresh session. Inspect again before using control IDs.

For a shell runner, `session` accepts one JSON action per line and returns one reply per line, starting with the loaded page. A failed action returns an error. `test` stops on the first failure.

```sh
bonker session examples/counter.html <<'JSON'
{"op":"inspect"}
{"op":"click","target":"#next"}
{"op":"wait","selector":"#value","text":"1"}
{"op":"capture","path":"out/one.png","region":"#value"}
JSON
```

Only run trusted flows. Pages can follow links, run scripts and reach services available to the runner. A fresh profile does not isolate the host. Use a disposable runner without private data.

## Render a film

Install FFmpeg with libx264. Give the page a `window.render(seconds)` function that sets the whole scene and resolves when its assets are ready. Bonker steps the page at `index / fps` and sends raw BGRA frames to FFmpeg. Ordinary CSS timers and video playback still use wall time. Output is silent H.264 High, 4:2:0, CRF 14 by default.

Frames travel through a local Unix socket. No server or network port opens. `--timeout` limits each write and the final wait for FFmpeg separately. If the encoder stalls or exits early, Bonker discards the temporary file and keeps the previous recording.

If your scene draws solely from the supplied time, set `window.render.canRunHidden = true` after defining `render`. Bonker can then skip painting a live preview alongside the export. Leave this off for scenes that depend on `requestAnimationFrame`, page visibility or playing media. Compare decoded frames before enabling it for a new scene.

```sh
bonker record examples/counter.html --width 1920 --height 1080 --frames 120 --fps 60 -o out/counter.mp4
```

The [Bonker launch film](film/index.html) uses this API. Install Inter and run `bash film/render.sh` to rebuild the 15-second 4K master and GIF. The checkout plays at its original speed, as in the [12-second cut](exports/bonker-12s.mp4). The [faster nine-second cut](exports/bonker-9s.mp4) is still available. The [original eight-second scene](film/reference.html) and its [master](exports/cruncher-8s.mp4) remain the fixed inputs for the [recording comparisons](bench/README.md#production-film).

## More measurements

The [Linux guide](docs/LINUX.md) compares longer runs on a real app, low-memory sessions and three agents at once. In those runs every driver has to prove that the picture has settled, and Chromium runs with and without extra flags.

On the [1600 × 900 dashboard](bench/README.md#bonker-announcement), Bonker captured a warm PNG in 26.1 ms against 145.9 ms in Playwright Chromium and 69.1 ms in tuned Chromium. This is instant capture on a static page. The default settled capture took 67.8 ms. Image size depends on the page. This flat dashboard came out 33% smaller than Chromium's, and the docs app 6% larger.

On a ten-click counter, sending changed rectangles cut PNG data by 75%. We reconstructed 100 images and checked every pixel against a second run. In a separate 48-frame film test, skipping PNG compression and decompression cut render time by 39%. Both paths produced identical decoded video frames.

![Linux medians for dashboard capture, ten clicks, patch sizes and film rendering. Shorter bars are better.](assets/benchmarks.svg)

The [settled capture study](bench/README.md#settled-capture-results) above measured ten trusted clicks and one instant screenshot at 36 ms in Bonker and 51 ms in tuned Chromium. The original run was a tie. Daniel White's experimental Scene renderer was faster and lighter on the static dashboard. These earlier runs predate hover rechecks. The [pixel packing comparison](bench/README.md#compare-two-installations) includes those checks and the results for both CPU paths.

## Development

```sh
python -m pip install -e .
python -m unittest discover -s tests -v
python -m unittest discover -s bench -v
```

[Behaviour spec](openspec/specs/linux-capture/spec.md) | [Changelog](docs/CHANGELOG.md) | [MIT license](LICENSE)

Inspired by Daniel White's [Native Kit](https://github.com/danielwh2/native-kit). The [dashboard](bench/dashboard.html) and [layout fixtures](bench/layout_cases.json) retain [his license](bench/LICENSE.dashboard). Run the [110-box comparison](bench/README.md#layout-accuracy) to check geometry against Chromium and WebKit. Bonker ships neither a browser nor FFmpeg.
