# Changelog

## 25-12-2026

- `media.compare` compares strips so a one-pixel 4K change needs 85 MiB peak RAM instead of 176 MiB. `tests/test_movie.py` covers transparent pixels and distant changes. `bench/diff.py` verifies the CLI results and both halves of each saved pair.
- `wait_all` in `page.js`, the Python client, CLI and MCP checks related facts in one page sample. The checkout verifies the receipt and amount together. `tests/test_browser.py` and `tests/test_agent.py` catch contradictory states and partial number matches. `bench/switches.py --together` applies the same checks to all four drivers.
- `Browser.handle` updates one patch baseline after encoding, saving a full-frame copy on small changes. `tests/test_changes.py` covers retries. `bench/changes.py` and `bench/report.py` compare both capture modes across 960 reconstructed images.
- `page.js` checks the focused field before writing and verifies its value after edit handlers. `tests/test_browser.py` covers replaced, locked and rewritten inputs, length limits and multiline values. The MCP tool description and README explain how `fill` reports a rejected edit.
- `View.snapshot` retains WebKit's immutable bytes during full-screen comparisons. `Browser.image` keeps ordinary copies for patches and regions. `tests/test_buffers.py` verifies lifetime, final release and row layout. `bench/idle.py --settled` measures the memory difference.
- `bench/switches.py --browsers` and `bench/driver.cjs` run the same trusted navigation loop in Cruncher and three reference configurations. `docs/LINUX.md` records timing, CPU, memory, image size and the limits of the 128-step comparison. `docs/SPEC.md` now reflects both tested Linux distributions.
- `bench/idle.py` reads Linux process clocks and rejects a changing process tree. `bench/report.py` charts the longer 480-image comparison so a single CPU accounting tick no longer decides the result.
- `View.snapshot` passes an instant frame straight to the PNG encoder. `Browser.handle` reuses matching patch pixels and drops sent replies. `bench/idle.py` measures the memory cost of keeping a 4K page open. `tests/test_changes.py` covers pause, resume and invalid capture flags.
- `bench/stills.py` compares three rendered pages against Playwright WebKit and Chromium. The Ubuntu job checks similarity and the optional Linux Scene run saves `assets/checkout-comparison.png`, where the missing input is visible.
- `bench/fidelity.py` checks all 480 master timestamps and compares each decoded frame with WebKit in RGB and YUV. `bench/test_fidelity.py` checks the scorer on both Linux jobs, including a single poor frame that a high average would hide.
- `cli.execute` and `mcp.serve` wait for a valid page action before starting WebKit. `release` discards a session without closing stdio and `reopen` restores the configured page. `Browser.handle` keeps IDs distinct across workers. `tests/test_agent.py` and `bench/agent.py` exercise the installed server over stdio.
- `_pixels.pack_flat` uses an SSSE3 shuffle on supported x86-64 CPUs to pack four pixels at once. `test_changes.py` checks the ends of rows against Pillow, and `bench/packing.jsonl` compares the native and scalar builds.
- `View.wait_for_document` handles a delayed load notification. `View._request` releases the old script handler when navigation starts so a discarded page cannot block the next check. `tests/test_navigation.py` covers both event orders.
- `page.js` and `View.move` recheck the original target and link destination after hover. `Browser.handle` waits for a document load and drops the previous image on navigation. The new browser tests catch redirected clicks and assertions running in the previous page.
- `Browser.image` starts a fresh two-tick check after a late update so a quiet page can skip a redundant export. `tests/test_settled.py` checks late presentations and `bench/switches.py` compares real navigation with a shared image reference.
- `View._copy` compares matching full frames before allocating a second Python buffer. `tests/test_buffers.py` covers the last byte, padded rows and short frames.
- `Session` and the CLI now support `--reduced-motion`. WPE sets the preference before navigation so inline scripts and CSS agree. `test_browser.py` checks two isolated sessions.
- `bench/layout.py`, `layout_cases.json` and the two browser drivers compare 110 boxes with Chromium and WebKit. The Ubuntu comparison job now catches layout drift, failed scrolling and clicks accepted through a blocking overlay.
- `media.film_view` pauses presentation only when the scene declares `window.render.canRunHidden`. The launch film opts in. `tests/test_movie.py` covers visibility on success and failure and scenes that need animation callbacks.
- `media.encoder_input` streams frames to FFmpeg over a local socket with a per-write deadline from `Browser`. The tests cover stalled, early and empty encoder exits so failed renders leave existing movies intact.
- `bench/film.py` measures four recording paths with the full 60 fps scene. `bench/film_report.py` rejects mismatched frame hashes and output sizes. The Linux workflow checks a shorter sequence on both distributions.
- `Browser.image` now compares the snapshot pixels it returns. `View.presentations` counts draws without copying display buffers. `page.js` drops one redundant tick. The tests cover a late export, a quiet page, a two-frame loop and a background without any content.
- `bench/compare.py` checks the whole counter sequence against the baseline and records CPU and memory for default capture. The Ubuntu performance job in `.github/workflows/linux.yml` compares the installed alpha and browser drivers on one runner.
- `Session` starts its worker from the client's package root. Running in a checkout with its own `cruncher.py` can no longer mask the installed encoder.
- `bench/encoder.py` compares CPU and PNG size on the same saved frames. `bench/report.py` draws `assets/encoder.svg` from those measurements.
- `.github/workflows/linux.yml` builds and tests the installed package on Ubuntu 24.04 and Debian 12 so local modules cannot hide missing wheel files.
- `png.encode` and `_pixels.pack_flat` select zlib-ng for large, flat views. `doctor` reports support, `test_changes.py` checks RGB edges, and `bench/compare.py` measures settled captures and a separate baseline installation.
- `Browser.settled` and `page.js` follow a moving parent so a screenshot cannot keep the crop's starting position. `tests/test_browser.py` checks a 300-pixel slide.
- `Session.changes`, `png.py`, `_pixels.c` and the MCP tools return changed pixels. `bench/changes.py` checks each reconstructed frame against a full image.
- `media.record` pipes BGRA frames to FFmpeg. `film/render.sh` makes the 4K master and README demo without intermediate PNG files.
- `Session`, `View`, `cli.py` and `mcp.py` let agents inspect and test a trusted app on headless Linux. The examples, tests and benchmark logs cover the first alpha.
