# What the Linux tests measure

25 December 2026. Ubuntu 24.04 x86-64, AMD Ryzen 5 5600X, 12 logical CPUs, Python 3.12.3, Node 24.22.3, Playwright 1.66.1, WebKit 27.2, Chromium 161.0.8219.4, FFmpeg 6.1.1. Shared host, CPU rendering, no desktop. These are medians on one machine. Expect scheduling noise.

## Repeat the runs

Use the [installation steps](../README.md) first. Activate the virtual environment and run these from the project root. Inter is the film font. The original logs below used the native libdeflate encoder before the adaptive path landed.

```sh
npm ci --prefix bench
bench/node_modules/.bin/playwright-core install chromium webkit
mkdir -p out
python bench/compare.py 10 > out/results.jsonl
python bench/changes.py 10 > out/patches.jsonl
python bench/film.py 5 > out/film.jsonl
```

## Whole jobs

`python bench/job.py` answers a simple question. Does a check finish sooner than it would with Playwright? The script starts the browser, opens the page, acts, checks the text, saves a 2560 × 1440 PNG per step and exits. The clock covers all of it. [job.cjs](job.cjs) is ordinary Playwright code with role locators and `page.screenshot()`, launched with default options.

Bonker runs twice. Instant mode saves the page as soon as the checks pass, which is what Playwright does. The default also waits for motion to end and compares two exports.

```sh
python bench/job.py checkout --rounds 20 > out/job-checkout.jsonl
python bench/job.py counter --rounds 12 > out/job-counter.jsonl
python bench/job.py my-app.json --rounds 10 > out/job-docs.jsonl
```

The drivers take turns and a different one starts each round. CPU and memory come from a systemd scope that holds every process a job starts. Chromium can move itself out of that scope, so the script hides the session bus from all drivers. The host was busy during these runs, with a load of about 45 on 12 logical CPUs. Compare drivers within a table, and expect lower times on a quiet machine.

For the last column, each driver first runs the job once with a 1.5 second rest before every picture. A picture counts as mid-motion when more than 0.1% of its pixels differ from that reference.

[Checkout](job-checkout.jsonl), one picture, 20 rounds. Medians.

| Driver | Launch to exit | CPU | Memory | PNG | Faster than Chromium | Pictures mid-motion |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Bonker, instant | 0.53 s | 0.59 s | 256 MiB | 42 KB | 20 of 20 | 0 of 20 |
| Bonker, default | 0.70 s | 0.79 s | 315 MiB | 42 KB | 20 of 20 | 0 of 20 |
| Playwright Chromium | 0.95 s | 1.11 s | 273 MiB | 41 KB |  | 0 of 20 |
| Playwright WebKit | 1.44 s | 1.87 s | 426 MiB | 49 KB | 0 of 20 | 0 of 20 |

[Counter](job-counter.jsonl), ten steps and ten pictures, 12 rounds.

| Driver | Launch to exit | CPU | Memory | PNG | Faster than Chromium | Pictures mid-motion |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Bonker, instant | 0.82 s | 1.05 s | 310 MiB | 22 KB | 12 of 12 | 0 of 120 |
| Bonker, default | 1.52 s | 1.35 s | 301 MiB | 22 KB | 12 of 12 | 0 of 120 |
| Playwright Chromium | 2.25 s | 2.21 s | 276 MiB | 22 KB |  | 0 of 120 |
| Playwright WebKit | 3.19 s | 3.29 s | 418 MiB | 27 KB | 0 of 12 | 0 of 120 |

[Documentation app](job-docs.jsonl), eight page changes and eight pictures, 10 rounds. The app is private, so its address and images are not in the log.

| Driver | Launch to exit | CPU | Memory | PNG | Faster than Chromium | Pictures mid-motion |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Bonker, instant | 2.24 s | 3.83 s | 408 MiB | 166 KB | 10 of 10 | 76 of 80 |
| Bonker, default | 4.97 s | 5.76 s | 394 MiB | 166 KB | 0 of 10 | 0 of 80 |
| Playwright Chromium | 3.07 s | 3.64 s | 388 MiB | 157 KB |  | 71 of 80 |
| Playwright WebKit | 6.83 s | 13.09 s | 574 MiB | 201 KB | 0 of 10 | 72 of 80 |

The docs app fades and slides between pages. That is where waiting costs time and where a quick picture can catch the page halfway.

## Bonker announcement

The [announcement run](launch.jsonl) times one thing, a fresh instant PNG of a static dashboard that is already open. Four drivers took turns across 12 rounds. Each process made eight timed pictures after its first. We took the median within each process, then the median of those 12. `python bench/launch.py` checks the 384 samples and writes the numbers the [film](../film/index.html) shows. To rerun, use `env -u BONKER_BASELINE -u DORMER_SCENE python bench/compare.py 12 > out/launch.jsonl`.

| Driver | Warm PNG | PNG bytes |
| --- | ---: | ---: |
| Bonker | 26.1 ms | 213,011 |
| Tuned Chromium | 69.1 ms | 680,926 |
| Playwright WebKit | 116.2 ms | 233,997 |
| Playwright Chromium | 145.9 ms | 315,699 |

Bonker was 5.6× faster than standard Playwright Chromium and 2.7× faster than tuned Chromium. Two earlier runs gave 5.9× and 2.7×, and on a quieter machine 6.2× and 3.0×. Startup and waiting for motion are left out. Every repeat matched its own driver's first image. Different engines draw different pixels, so see [screenshot fidelity](#screenshot-fidelity) before using one to validate another.

The film's second comparison is the checkout table above, in instant mode against Playwright Chromium. The checkout animation before it is an illustration at normal speed. The [recording benchmark](#production-film) still uses `film/reference.html`, the unmodified eight-second animation. Historical logs keep the engine key `cruncher`.

## Add the Linux Scene reference

`compare.py` runs four browser configurations by default. The [Scene adapter](scene.py) targets [Daniel White's Dormer revision](https://github.com/danielwh2/native-kit/tree/9f6e52d673bb3bee769047de2f847af66205a40d). Its `scene-ffi` manifest builds a static library by default. With a Rust toolchain and that revision checked out, request a shared library from its root:

```sh
cargo rustc --release --manifest-path engine/Cargo.toml -p scene-ffi --lib --crate-type cdylib
export DORMER_SCENE="$PWD/engine/target/release/libdormer_scene.so"
```

Return to Bonker's root in the same shell and rerun `compare.py` to include Scene. `python bench/report.py` draws the charts from the checked-in measurements under `bench/`.

## Peak RAM when comparing screenshots

`bonker compare` works on files. It never starts WebKit. The two decoded inputs still take memory, as does the optional side-by-side image. Comparing strips bounds the extra space for converting channels, finding differences and counting changed pixels.

Use GNU time at `/usr/bin/time`, put the new CLI on `PATH`, and set `BONKER_BASELINE` to the absolute path of the earlier installed `bonker`. The [recorded comparison](diff.jsonl) used `807919a` as the baseline and Pillow 13.0.0 for both builds.

```sh
bonker capture film/reference.html --width 1920 --height 1080 --scale 2 -o out/source.png
python bench/diff.py out/source.png > out/diff.jsonl
```

![4K comparison peak memory and elapsed time](../assets/diff.svg)

Six alternating pairs per case measured fresh CLI processes, including startup, PNG decoding and optional output. GNU time reports peak resident memory for the CLI. This is a different measure from the browser tests, which report proportional memory at the end of a task. CPU includes the timing wrapper. Verification runs outside the timer.

| 3840 × 2160 case | Time before / after | CPU before / after | Peak MiB before / after |
| --- | ---: | ---: | ---: |
| Equal images | 246 / 177 ms | 245 / 177 ms | 176 / 85 |
| One changed pixel | 235 / 169 ms | 235 / 169 ms | 176 / 85 |
| Every pixel changed | 238 / 180 ms | 238 / 180 ms | 176 / 85 |
| One pixel and a saved pair | 534 / 459 ms | 533 / 458 ms | 216 / 149 |

All 48 processes returned the expected exit code, count and bounds. The twelve 7680 × 2160 pairs matched byte for byte at 468,564 bytes. Each decoded half matched its source. The fixtures use one film still. Photo-heavy PNGs can spend more time decoding.

## Agent startup and release

Run `python bench/agent.py --rounds 12`. Set `BONKER_BASELINE` to the absolute path of the older executable for paired runs. The driver starts a new MCP process each time, initializes it, lists tools, inspects the counter and clicks ten times. It checks the expected count after every click. When the server offers `release`, the driver releases the view, pings the connection and checks that no worker remains.

Across [12 pairs](agent.jsonl) on the Linux host, tool discovery fell from 74 to 25 ms and from 42.9 to 7.5 MiB of proportional memory. The first inspection still needs WebKit. Launch through all ten checked actions took 206 ms against 207 ms, with about 241 MiB in use while active. `release` returned the open connection to 7.5 MiB. The earlier build was `260d0fd`. CPU and PSS sampling time is excluded from elapsed results.

`park` keeps the document and its memory. `release` discards it. Measure a working browser against another working browser, and a connection waiting for its first tool against another idle connection.

### One page sample for two checks

`python bench/agent.py --compare-checks --rounds 12` alternates two fresh MCP sessions on the same installed build. After each of ten clicks, the client checks the counter value and the button label. It sends either two `wait` requests or one `wait_all` request. The action timer and UTF-8 traffic count cover both directions from the first click through the final reply. They exclude startup, discovery, inspection and release. CPU covers the server and its children. No language model runs in this test.

![Calls, bytes, time and CPU for separate and joint checks](../assets/joint-agent.svg)

In the [first 12 pairs](joint-agent.jsonl), joint checks took 44.2 ms against 41.3 ms for separate calls. We repeated with `--rounds 36` on the same shared host. This time they took 22.0 ms against 30.4 ms. The chart pools both runs. The timing varied, but every ten-click job saved ten calls and 1,890 bytes. Median active memory was within 1 MiB across modes. All 96 connections released their browser.

## Memory while a 4K page stays open

With the earlier executable in `BONKER_BASELINE`, run `python bench/idle.py`. The [initial run](idle.jsonl) used six alternating pairs of fresh sessions on the first frame of the launch film. Each session wrote an initial instant PNG, six timed repeats and one after `park`. All 96 decoded images matched the same RGB reference at 3840 × 2160.

Direct encoding lowered median active process-tree PSS from 478.5 to 447.0 MiB. It avoids a second full BGRA allocation by finishing PNG encoding before WebKit releases the buffer.

Repeat time went from 108.5 to 104.7 ms. Sampled CPU per capture went from 111.7 to 113.3 ms. The first resumed image took 101.1 ms against 104.3 ms. These are samples on a shared host. A separate trial returning free heap pages to Linux at each pause made the next capture slower, so `park` keeps those allocations available.

The initial CPU difference was one 10 ms accounting tick over six screenshots. The current benchmark uses each process's high-resolution CPU clock. It rejects a changed process tree and compares every decoded image. Ten alternating pairs each write three warmups, 20 timed images and a final image on resume per session. The original runtime is `a1ba324`.

In the [longer run](idle-precise.jsonl), all 480 images matched. Per capture, elapsed time fell from 105.7 to 100.2 ms and CPU time fell from 106.0 to 100.5 ms. Both fell in all ten pairs. Active memory fell from 478.3 to 446.6 MiB. The earlier increase in sampled CPU did not repeat. Both batch length and accounting changed, so the measurements cannot tell us how much each contributed.

![4K active memory, repeat and resume time, and CPU measured with Linux process clocks](../assets/idle.svg)

### Settled full-screen captures

Run `python bench/idle.py --settled` with the previous executable in `BONKER_BASELINE`. This time each request waits for two matching exports. The worker holds a reference to WebKit's immutable pixels through comparison and encoding. Padded rows, cropped captures and patch baselines still use owned copies. Every new screenshot samples WebKit again.

Across [ten pairs](settled-memory.jsonl) against `9061b72`, all 480 PNGs decoded to the same pixels. Memory fell in every pair, from 479.9 to 448.4 MiB in the median. Repeat time fell from 230.5 to 220.5 ms. CPU time fell from 198.4 to 196.3 ms. Median resume time differed by less than half a millisecond and varied in both directions.

![Retained memory, repeat time, CPU time and first capture after parking for 480 settled screenshots](../assets/settled-memory.svg)

### Packing large screenshots in strips

A 3840 × 2160 screenshot used to need 23.7 MiB just for its uncompressed RGB rows. At two million pixels and above, the flat encoder now feeds one zlib-ng stream in batches of at most 256 KiB. The whole frame determines which encoder to use. A strip with photographic detail cannot change that decision.

Run `python bench/encoder.py --stream out/source.png` on the still from the comparison test above. The [isolated runs](stream-encoder.jsonl) used that frame and four copies resized with Pillow. Each size ran 20 alternating pairs. All 200 PNGs decoded to the original RGB pixels. Both encoders produced identical files at each size. At 4K the encoder used 14.9 ms of CPU against 18.2 ms. Below two million pixels, both runs pack the image in one pass.

For the [browser run](stream-memory.jsonl), set `BONKER_BASELINE` to the installed CLI at `ade0d0b` and run `python bench/idle.py --settled`. Worker peak is the encoder process's highest resident memory through the timed captures. Active memory is proportional memory across the entire session at the end of the batch. These measures overlap. Do not add them.

Both memory measures fell in all ten pairs. The active session median fell from 446.6 to 423.2 MiB. All 480 files shared one PNG hash and one decoded RGB hash, including the images after resuming. The median repeat took 243 ms against 240 ms. Six pairs finished sooner and four took longer. CPU split evenly between faster and slower runs. The isolated encoder result did not translate to a clear end-to-end speed win.

![Peak worker memory and active session memory for 480 settled 4K screenshots](../assets/stream-memory.svg)

The [live navigation run](stream-live.jsonl) used the same two builds with `bench/switches.py out/site.json --together --rounds 6`. All 96 screenshots passed. Only the theme indicator changed between visits. Active memory at 2560 × 1440 was about the same, 443.0 MiB before and 443.6 MiB after. The switch median fell from 366 to 348 ms and CPU for eight actions from 3.38 to 2.90 seconds. Startup and state-only times also fell, even though neither uses the PNG encoder. Shared host load affected those timings.

## Layout accuracy

Run `python bench/layout.py` after the browser setup above. Set `DORMER_SCENE` to include Scene. The [14 CSS cases](layout_cases.json) come from [Daniel White's layout benchmark](https://github.com/danielwh2/native-kit/blob/9f6e52d673bb3bee769047de2f847af66205a40d/bench/layout.py) under [his MIT license](LICENSE.dashboard). The dashboard is case 15. The script uses local fixture data and needs no upstream Python or network access.

At 800 × 450 CSS pixels and 2× scale, it measures x, y, width and height for 110 elements, including a sticky header after scrolling 110 CSS pixels. Bonker uses `Session.wait` bounds. Scene uses `scene_query`. The independent references are `getBoundingClientRect()` in Playwright Chromium and WebKit. Missing IDs, incomplete sets or a Bonker difference above one CSS pixel fail the check. The same run tests a trusted click through a `pointer-events:none` layer and rejects two covered buttons.

In the [Linux results](layout.jsonl), Bonker matched both references exactly for all 110 boxes. Scene matched 50 exactly. All 60 fractional differences came from one grid, the dashboard. Its largest error was 0.796875 CSS pixels. **Both engines passed the upstream tolerance.** These numbers measure layout geometry. They say nothing about glyph rasterization, paint quality or arbitrary websites.

## Screenshot fidelity

`python bench/stills.py` checks the initial dashboard, counter and checkout at 1600 × 900. It decodes the PNGs to RGB and reports the count and bounds of differing pixels, mean absolute channel error and structural similarity. Each Bonker image must reach 0.995 similarity against Playwright WebKit. The script also reports differences against Chromium. It includes the experimental Scene renderer and refreshes the illustration when `DORMER_SCENE` is set.

From left to right: Playwright WebKit, Bonker and Linux Scene at revision `9f6e52d`. The comparison uses the original pixels. Only this preview is scaled.

![WebKit and Bonker centre the checkout with a name field. Scene puts it at the top and leaves out the field.](../assets/checkout-comparison.png)

On the [Linux run](stills.jsonl), Bonker matched all 1,440,000 pixels on both checkout and counter against WebKit. The dashboard differed in four pixels at the top left. Scene matched the layout tolerance on all 15 geometry fixtures, but the checkout shows why a rectangle check alone misses rendering differences.

Chromium draws the dashboard differently. Its tuned and default captures matched exactly, while Bonker's dashboard scored 0.908 against Chromium and 0.999994 against WebKit. Use Chromium to verify Chromium-specific output. These three fixtures do not establish fidelity for an arbitrary site.

## Compare two installations

Set `BONKER_BASELINE` to the absolute path of the earlier `bonker` executable. `compare.py` rotates it through the same measurements as the current executable on `PATH`. Both start from a temporary directory so each worker imports its own package. For each installation the driver checks four extra settled screenshots against the first instant capture. It compares the dashboard and the full ordered sequence of ten counter images across the two builds.

On `perf/` and `test/` pull requests and manual runs, the Ubuntu job checks geometry against both browsers and runs five rounds against the original Linux alpha, Playwright Chromium, tuned Chromium and Playwright WebKit. Download `linux-capture-measurements` for the JSON lines. `settled_cpu_ms` is average process-tree CPU per settled capture. `settled_pss_mib` is memory after the fourth capture. Raw timings stay in the log. Only incorrect output fails the comparison because CI runner speeds vary.

The adaptive encoder samples neighbouring pixels before picking a compression strategy. If at least two thirds of the sampled pairs match on a large full frame, it sends RGB rows without a predictor to zlib-ng. It keeps the original PNG Up predictor and libdeflate for small crops and detailed frames. The sample never determines whether two screenshots match. Both encoders still read every pixel.

On x86-64 with SSSE3, Bonker packs four BGRA pixels at a time. The remaining pixels use the portable loop. It never reuses a previous PNG. To compare both paths, build the same source in a fresh environment with the vector code disabled. Keep the normal build first on your `PATH`.

```sh
python3 -m venv out/scalar
git archive --prefix=bonker/ --format=tar.gz --output=out/packing-source.tar.gz HEAD
CFLAGS=-DBONKER_SCALAR out/scalar/bin/python -m pip install --no-cache-dir out/packing-source.tar.gz
BONKER_BASELINE="$PWD/out/scalar/bin/bonker" python bench/compare.py 6 > out/packing.jsonl
```

The archive keeps old native build objects out of the reference wheel. `tests/test_changes.py` checks row boundaries at eight consecutive widths against Pillow, including the last four-pixel group. The [paired measurements](packing.jsonl) use the optional Scene library as well. Both builds include the hover and navigation checks.

In six rounds the ten-click, ten-image job took 108 ms against 116 ms with scalar packing. The warm dashboard took 16.5 ms against 17.5 ms. The default settled capture took about 66 ms on both builds. All dashboard and counter pixels matched. A prototype that retained the last compressed frame needed more memory, so the shipped path has no image cache.

| Engine | Warm instant PNG | First PNG memory | Ten clicks, ten PNGs | Ten clicks, one PNG |
| --- | ---: | ---: | ---: | ---: |
| Dormer Scene | 13.8 ms | 27.7 MiB | Synthetic input only | Synthetic input only |
| Bonker | 16.5 ms | 241.5 MiB | 108 ms | 31 ms |
| Forced scalar build | 17.5 ms | 241.4 MiB | 116 ms | 32 ms |
| Tuned Chromium | 67.1 ms | 257.8 MiB | 261 ms | 61 ms |
| Playwright WebKit | 68.6 ms | 329.9 MiB | 498 ms | 75 ms |
| Playwright Chromium | 100.0 ms | 262.2 MiB | 815 ms | 108 ms |

PSS and timing vary with other processes. The two builds produced the same 213,011-byte dashboard. The final counter image was 16,287 bytes, slightly larger than default Chromium's 15,641 bytes. CPU time for the final-only run was 65 ms versus 60 ms on the scalar build. Capture CPU is sampled at process tick resolution, so use longer runs to investigate small differences.

![Original and adaptive encoder CPU and PNG size, with the percentage change](../assets/encoder.svg)

`python bench/encoder.py out/*.png` measures process CPU on already captured images. The [five samples](encoder.jsonl) cover the dashboard, counter, checkout, a documentation page and launch film. Twenty alternating pairs per image gave 200 encodes. Every decoded image matched its source. Encoder CPU fell 33% to 70% and PNG sizes fell 1% to 26%. Those figures exclude WebKit, disk writes and image verification.

In six rotating rounds on a busy host, the warm dashboard median fell from 42.6 to 32.4 ms and the settled median from 171 to 156 ms. The ten-click run with ten screenshots fell from 608 to 384 ms. Cold startup went the other way, from 640 to 729 ms, and memory rose from 211 to 213 MiB. Load exceeded 40 on 12 logical CPUs during the run. Repeat on an idle machine before attributing the cold-start difference to the encoder. Scene still used less memory and rendered its dashboard faster.

## Verify a real navigation loop

Run `python bench/switches.py out/site.json --rounds 6` on a trusted app with two or more repeatable steps. Use the same `BONKER_BASELINE` variable to alternate two builds. Put the private configuration in `out/`. For example, a site with Overview and Activity links might use:

```json
{
  "url": "http://localhost:3000/overview",
  "viewport": [1280, 720, 2],
  "ready": {"selector": "h1", "text": "Overview"},
  "steps": [
    {"name": "Activity", "wait": [{"selector": "h1", "text": "Activity"}, {"selector": "a[aria-current=page][href='/activity']"}]},
    {"name": "Overview", "wait": [{"selector": "h1", "text": "Overview"}, {"selector": "a[aria-current=page][href='/overview']"}]}
  ]
}
```

The timer includes inspection, a trusted click, all waits and the settled file write. Each step has one image reference across all rounds and both builds. The script checks every pixel after timing and removes the temporary captures. It reports CPU and PNG bytes per run and proportional memory after the last switch. Use `"reduced_motion": true` to check that preference in both builds. If a known clock changes, `ignore` accepts a device-pixel rectangle `[left, top, right, bottom]` for the comparison only. `changed_bounds` still reports the original differences.

Add `--browsers` for an HTTP or HTTPS app with visible, uniquely named navigation links. The script rotates Bonker, tuned Chromium, WebKit and standard Chromium through the same steps. It also includes `BONKER_BASELINE` when set. Each browser gets a separate reference for each step because they can paint the same elements differently. Both Bonker builds still share one reference. The browser drivers compare successive PNG bytes after waiting for fonts and finite animations. Bonker checks its exported pixels before encoding. Compare the `ready_ms`, `state_ms` and `switch_ms` fields separately: startup, time to the expected UI state, and time through the saved PNG.

Only use the loop on a read-only test flow. Each step runs repeatedly, and the reference adapter is intended for stable control lists. `python bench/switches.py out/site.json --browsers --rounds 4` gives each of the four drivers one turn in each position when no extra baseline is set. See the [real app results](../docs/LINUX.md).

Add `--together` to check the heading, page content and selected link in one page sample per attempt. Bonker uses `wait_all`. Each Playwright driver evaluates the same conditions in one `waitForFunction` call. Every selector must match exactly one visible element. Without the flag, the drivers run separate waits to reproduce the earlier measurements.

In one private app we alternated two documentation pages at 2560 × 1440, with normal motion. A 14 × 14 theme indicator changes colour twice a second. It was the only rectangle excluded from the cross-run comparison. Each capture still had to settle across the whole screen. All remaining pixels matched. Across six paired runs, 48 switches per build, the pooled median barely changed, from 349 to 347 ms. The 95th percentile fell from 509 to 421 ms. The script uses inclusive percentiles. This effect depends on when a late change lands during the capture.

### Compare session memory

Use the same trusted page configuration as above. Both commands rotate five drivers through the same eight actions. The first checks state without writing images. The second also captures every result and checks all pixels outside the configured moving indicator. One reference per step covers both Bonker modes.

```sh
env -u BONKER_BASELINE python bench/switches.py out/site.json --browsers --compare-memory --together --state-only --rounds 10 > out/memory-state.jsonl
env -u BONKER_BASELINE python bench/switches.py out/site.json --browsers --compare-memory --together --rounds 5 > out/memory-verified.jsonl
```

The [session comparison](../docs/LINUX.md#low-memory-sessions) uses the same installed wheel for both modes. Compare elapsed time within a workload. The state-only run can start the next action while the previous transition is still playing.

### Three agents on the same site

Run `python bench/parallel.py out/site.json` with the read-only navigation fixture above. Each trial starts three independent sessions, waits for all three to be ready, checks the links concurrently and saves a final screenshot for each agent. All three pages stay open until the last screenshot. Five rounds rotate the driver order. The [recorded run](parallel.jsonl) used two links, four cycles per agent and three assertions per action, for 600 checked actions and 75 final images.

One Python client starts three Bonker workers. One Node client opens three Playwright contexts in a single browser. Bonker uses `inspect`, a native click and `wait_all`. Playwright locates a visible link by its label and checks the centre before a mouse click. Both verify the heading, page content and selected link together. Each screenshot must settle and the final state must still match. A reference per browser covers all agents and rounds. Both Bonker modes share one reference. Only the moving theme indicator is excluded from repeat comparisons.

Time through the checks is readiness plus the action stage. Time through the screenshots adds the save stage. The harness stops the timers while reading Linux process clocks and proportional memory. CPU excludes startup and shutdown. A new child adds its time since birth. A measured child disappearing fails the run. A process born and gone between samples can escape the count. Memory is the sum for the client and its browser processes at each checkpoint, not the peak.

The [second run](simultaneous.jsonl) uses `python bench/parallel.py out/site.json --simultaneous` to start all three captures together. We separated the schedules after Playwright WebKit failed to get two matching images within ten seconds on the first simultaneous attempt. A later attempt passed. We kept the same image checks and timeout. The [comparison](../docs/LINUX.md#when-three-agents-work-together) uses five completed rounds per schedule, with 1,200 checked actions and 150 output images in total. A failed run does not enter the medians.

### Memory while checking one element

Run `python bench/switches.py out/site.json --together --region h2 --rounds 8` with a previous `BONKER_BASELINE` and a heading on both pages. The [recorded run](region-live.jsonl) used the two documentation pages above. Both builds captured the same 1872 × 71 heading after checking the content, heading and active link. Region comparisons ignore no pixels, including when the full-screen test has a mask. All 128 crops matched the corresponding reference and each eight-image set contained 50,252 PNG bytes.

![Worker peak, active session memory, time and CPU for heading captures](../assets/region-live.svg)

The worker used to copy a full 2560 × 1440 export to check that heading. Keeping only the selected pixels lowered its peak resident memory from 178.6 to 123.8 MiB in the median. Each of eight pairs used less CPU and finished sooner. The median switch took 259 ms against 282 ms. Proportional memory across the whole session after the last switch went from 441.4 to 444.9 MiB and varied both ways. The browser still paints the full viewport.

## Settled capture results

The [settled capture run](runtime.jsonl) rotated six configurations through six rounds. The dashboard and ten counter images matched the original alpha at every pixel. For a quiet page Bonker compares two actual exports across two animation ticks. WebKit's display buffer can draw edges differently, so its presentation count only determines whether we also need an intermediate export.

| Engine | Cold PNG | Warm instant PNG | Memory after first PNG | Ten clicks and one instant PNG |
| --- | ---: | ---: | ---: | ---: |
| Dormer Scene | 201 ms | 14.6 ms | 27.8 MiB | Synthetic input only |
| Bonker | 221 ms | 17.4 ms | 225.9 MiB | 35.8 ms |
| Original alpha | 229 ms | 26.1 ms | 232.2 MiB | 47.4 ms |
| Tuned Chromium | 373 ms | 45.7 ms | 256.6 MiB | 51.4 ms |
| Playwright WebKit | 495 ms | 69.5 ms | 318.9 MiB | 77.9 ms |
| Playwright Chromium | 427 ms | 99.7 ms | 260.6 MiB | 86.9 ms |

Settled dashboard capture took 66.6 ms and 45 ms of process-tree CPU, down from 84.2 ms and 53.8 ms. Memory after four settled captures was 238.1 MiB against 242.6 MiB. The first-shot memory ranking against Chromium has changed between runs. PSS shares library costs between running processes. Measure on your own runner before choosing for memory.

## Original alpha measurements

The [raw trials](results.jsonl) rotate engine order over ten rounds. Cold time starts before launching the client and ends after the first PNG is written. Warm time is the median of eight repeat captures per round, then the median across rounds. The dashboard uses 800 × 450 CSS pixels at 2×. The test checks decoded dimensions, contrast and repeatability within each renderer. Fonts and layout can differ between engines. We did not run Native Kit's macOS backend.

| Engine | Cold PNG | Warm PNG | CPU per warm PNG | Memory after first PNG |
| --- | ---: | ---: | ---: | ---: |
| Dormer Scene | 256 ms | 21.6 ms | 20 ms | 27.8 MiB |
| Bonker | 324 ms | 33.6 ms | 31 ms | 225.6 MiB |
| Tuned Chromium | 553 ms | 55.0 ms | 87 ms | 200.8 MiB |
| Playwright WebKit | 748 ms | 93.6 ms | 96 ms | 317.1 MiB |
| Playwright Chromium | 607 ms | 121.0 ms | 128 ms | 202.6 MiB |

Bonker uses `instant` here. This skips the default readiness checks. On a separate ten-pair spot check returning base64 rather than writing files, the same static dashboard took 28 ms instant and 88 ms settled. All twenty PNGs matched. Use settled capture for changing pages. A late timer can still change pixels after the check.

The [tuned Chromium driver](driver.cjs) disables vsync and frame limiting and sets `optimizeForSpeed` on CDP screenshot requests. It retries transient capture failures up to three times inside the timer. Scene uses a manual clock. CPU is sampled from Linux process-tree ticks. Memory sums proportional set size across the client and children at one point, not peak memory.

The [counter](../examples/counter.html) increments only on a trusted click. Each run finds the button, clicks and checks the value ten times. Scene uses synthetic input so it sits out this test. Each renderer's final pixels must match whether we saved every step or just the last.

| Engine | Ten PNGs | Final PNG only | CPU, final only |
| --- | ---: | ---: | ---: |
| Bonker | 314 ms | 80.4 ms | 120 ms |
| Tuned Chromium | 315 ms | 79.8 ms | 170 ms |
| Playwright WebKit | 661 ms | 152.9 ms | 195 ms |
| Playwright Chromium | 678 ms | 112.7 ms | 120 ms |

## Ten pictures with less data

The [patch runs](patches.jsonl) return images through the same Python session instead of writing files. We alternate order, include the initial full frame and measure ten instant responses. Full images took 209 ms and 161,183 PNG bytes. Changed rectangles took 122 ms and 39,952 bytes. Median worker-tree CPU dropped from 285 to 190 ms. Byte counts exclude JSON and base64 overhead. Reconstruction and pixel comparison happen outside the timer. All 100 reconstructed frames matched a separate full run.

This counter changes only a small area. A full-page transition may save nothing. If you only need the final state, skip the intermediate images entirely.

### Updating only the rows that changed

After full PNGs got faster, copying a whole frame for every small change made patches slower than full images. We compared the installed wheel at `3ba2907` with the row update on the same counter. Run `python bench/changes.py 4` and `python bench/changes.py 4 --settled` using each installation. For each mode the [log](patch-rows.jsonl) contains six pairs of fresh sessions, alternating which build ran first. Each session ran four trials. CPU comes from Linux process clocks for the worker and its children. Memory is their proportional share after ten images.

![Time and CPU for instant and settled patches](../assets/patch-rows.svg)

All 960 reconstructed frames matched their full images. Each ten-step sequence sent 39,038 PNG bytes against 147,306 for full images. Instant patches took 88.35 ms against 97.97 ms before the change and 94.08 ms for full images on the new build. Elapsed time, CPU and memory improved in all six instant pairs.

Settled patches used less memory in all six pairs, down from 263.8 to 257.9 MiB in the median. Time went from 505 to 506 ms, with the new build slower in five pairs. CPU went both ways. Use settled mode whenever a page could still be changing.

## Production film

Render the full eight-second scene once per transport at each resolution:

```sh
FILM_SCALE=1 FILM_FPS=60 FILM_FRAMES=480 python bench/film.py 1 > out/film-1080p60.jsonl
FILM_SCALE=2 FILM_FPS=60 FILM_FRAMES=480 python bench/film.py 1 > out/film-2160p60.jsonl
```

The four paths are lossless PNG on a pipe, raw BGRA on a pipe, raw BGRA over a local Unix stream and the same stream with WebKit presentation paused. The scene and x264 options stay the same. For a longer comparison use `4` instead of `1` to rotate the starting path. `FILM_PATHS=raw,socket` isolates the transport change. `FILM_PATHS=socket,hidden` isolates the preview cost.

Elapsed time starts after loading the page and ends when FFmpeg exits. CPU includes the worker, live WebKit processes and the finished encoder. A separate process samples proportional memory at the first frame, every 16 frames and the last frame. The highest sample can miss a short spike. Each output is decoded after timing. The script rejects a missing frame or a different sequence of frame hashes.

The checked-in [1080p](film-1080p60.jsonl) and [4K](film-2160p60.jsonl) runs start with `FILM_PATHS=hidden,socket,raw,png`. Each is a single full film per path on a shared host. Use `python bench/film_report.py` to check file sizes and hashes before rebuilding the chart.

On this 4K scene the hidden stream took 47.6 s and 94.8 CPU seconds. The original raw pipe took 51.6 s and 143.4 CPU seconds. Keeping the preview visible on the Unix stream took 53.5 s and 154.1 CPU seconds. The largest saving came from skipping the display paint, and a scene that needs a visible view cannot take that shortcut. The stream also bounds stalled writes in both modes.

In [four additional 4K pairs](film-visible-4k.jsonl) with presentation on, we alternated order and used the first 60 frames. The stream finished sooner in all four pairs. Median time fell from 7.81 s to 7.26 s. Sampled memory rose from 1,458 MiB to 1,471 MiB. Run `FILM_PATHS=raw,socket FILM_SCALE=2 FILM_FRAMES=60 FILM_FPS=60 python bench/film.py 4` to repeat. The short and full runs disagree on elapsed time, so measure the visible path with your own film.

All four 4K runs matched the 480 decoded frames of the master in `exports/`. There are 470 distinct images in that sequence. The comparison checks each frame in order, including the repeated frames.

![Four FFmpeg paths for a complete 480-frame scene at both resolutions](../assets/film.svg)

## The same film through Playwright

The transport test above keeps WebKit fixed. This [five-path run](browser-film.jsonl) changes the browser too. Install the browser dependencies above, Inter, Git LFS and FFmpeg with libx264. From the repository root:

```sh
FILM_SCALE=2 FILM_FPS=60 FILM_FRAMES=480 python bench/browser_film.py > out/browser-film.jsonl
```

Every path loads the same local scene at 1920 × 1080 CSS pixels and 2× scale. The timer starts after page load, before starting FFmpeg, and ends on encoder exit. Each frame awaits `window.render(index / 60)` and the fonts. The encoder uses H.264 High, CRF 14, four threads, veryfast, BT.709 and 4:2:0. The highest memory sample covers the worker and its children at the first frame, every sixteenth frame and the last frame. It can miss shorter spikes.

The two Bonker paths send raw BGRA frames. Both must reproduce the Git LFS master byte for byte. Only a scene that opts in can pause presentation. The Playwright drivers send PNGs straight from Node into the encoder pipe. Chromium and WebKit use `page.screenshot()`. Tuned Chromium uses the same fast DevTools capture and flags as the dashboard test. The timed Playwright paths also hash each PNG and acknowledge each frame over a local pipe.

After timing, FFprobe checks the movie and all 480 timestamps. FFmpeg decodes every frame. Both Chromium runs use fresh browser renders as references. Each PNG must match the hash from the timed run at that position. Bonker uses the visible source check below. Every RGB and YUV score must reach 0.95. Each score measures compression against that browser's own rendering. Different browsers can draw different text and still score well.

The first Playwright WebKit replay failed the PNG hash check. We discarded that score and reran WebKit with `FILM_PATHS=webkit`. FFmpeg copied its original PNG packets to temporary files while encoding. The scorer checks each packet against the driver's hash before using it. The WebKit timing includes that extra write. An independent replay tests reproducibility separately. `replay_differences` maps zero-based frame numbers to changed RGBA bounds, or `null` if only the file bytes differed.

![Measured render time, process CPU, memory samples and movie size for five paths](../assets/browser-film.svg)

For this scene, hidden Bonker used 33% less time, 47% less CPU and 17% less sampled memory than tuned Chromium. With the preview visible, those differences shrank to 16%, 7% and 11%. These are individual runs on a shared host, in the order shown. We measured the driver, PNG or raw transport and encoder together.

| Renderer | Lowest RGB SSIM | Mean RGB SSIM | Lowest YUV SSIM | Bytes |
| --- | ---: | ---: | ---: | ---: |
| Bonker, both modes | 0.997358 | 0.998756 | 0.999388 | 2,902,886 |
| Tuned Chromium | 0.997288 | 0.998782 | 0.999142 | 2,977,467 |
| Chromium | 0.997287 | 0.998784 | 0.999142 | 2,977,316 |
| Playwright WebKit | 0.997358 | 0.998756 | 0.999388 | 2,902,886 |

The second WebKit replay matched every source PNG. The first mismatch remains unexplained. Playwright WebKit and both Bonker paths produced the same decoded frame sequence. Chromium produced different pixels, with a slightly higher mean RGB score against its own source. All five passed all 480 timestamps and both quality thresholds.

There are 470 distinct decoded pictures in the WebKit movies. All ten repeats fall within the logo hold at zero-based frames 421 through 433. We compared the original WebKit pixels at each repeat with the first source image in its group. At most 1,382 of 8,294,400 pixels differed, by up to 12 channel levels. H.264 compressed those small changes away. Keep the original PNGs for exact visual comparisons.

## Check the master against the source

Run `python bench/fidelity.py` from the repository root with the pinned WebKit runtime, Inter, FFmpeg, FFprobe and the Git LFS master present. It checks all 480 presentation timestamps, the eight-second duration, resolution, H.264 profile and colour metadata. A fresh, visible WebKit view draws the original scene at each timestamp. FFmpeg compares that frame with the decoded master twice:

- RGB measures the end result, including the colour conversion and chroma subsampling.
- YUV 4:2:0 compares against the same conversion used before compression, isolating the encoder loss.

The [recorded run](fidelity.json) had a minimum RGB structural similarity of 0.997358 on frame 208, at 3.450 seconds. The minimum YUV score was 0.999388 on frame 209. A score of 1 means identical structure. Every frame must reach 0.95 in both comparisons. This uses the [Dormer film check](https://github.com/danielwh2/native-kit/blob/9f6e52d673bb3bee769047de2f847af66205a40d/BENCHMARKS.md) as the YUV reference threshold. An overall score can hide a local colour difference, so review the worst frame and keep the exact frame hashes for transport comparisons.

CI checks that the scorer rejects a gap, a duplicate frame number, a non-finite score and a single poor frame. The full render check runs locally because it needs the master and the matching font.

## Original film experiment

The [film runs](film.jsonl) sample the eight-second launch animation at 6 fps for 48 distinct frames at 1920 × 1080. Five pairs alternate PNG and raw input to the same FFmpeg build, x264 High, four threads, veryfast, CRF 14. Both paths use a pipe. The timer runs from the first render call through encoder exit. The raw path took 1.27 s against 2.09 s for PNG. Child CPU time including process startup was 1.73 s against 3.12 s.

All ten encoded files decoded to the same sequence of frame hashes. That checks the input paths against each other. H.264 itself is lossy. The [4K master](../exports/cruncher-8s.mp4) is a separate 480-frame, 60 fps render.
