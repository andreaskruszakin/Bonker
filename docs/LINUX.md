# Linux alpha verification

25 December 2026. Use Bonker for a coding agent checking a trusted web app, especially when most steps need a control name or a state assertion. Keep target-browser tests for the final compatibility check.

## Low-memory sessions

Use `--low-memory` for a job that checks page state and rarely needs a picture. Keep the default when the agent takes a settled screenshot after most clicks.

![Time, CPU and RAM for 400 state checks and 200 switches with screenshots](../assets/memory.svg)

The [state-only run](../bench/memory-state.jsonl) checked the page content, heading and selected link together after every click. Low-memory Bonker used 356 MiB against the default's 452 MiB and finished startup plus eight actions in 533 ms against 612 ms. Standard Chromium used 362 MiB and finished in 605 ms. Once open, Chromium took 15 ms per switch against 19 ms in low-memory Bonker. A longer job can favour Chromium.

The [second run](../bench/memory-verified.jsonl) added a full settled PNG after every action. Low-memory Bonker still used less RAM, 349 MiB against 435 MiB, but the job took 35% longer. WebKit can now draw without sending a display notification. To catch a page alternating between two images, Bonker checks the export on both animation ticks. The default can skip the middle export on a quiet page. All 200 screenshots matched each driver's reference outside the moving theme indicator described below. Both Bonker modes shared one reference.

These measurements use the same 1280 × 720 CSS viewport, 2× scale and normal motion. RAM is process-tree proportional memory immediately after eight switches. Action CPU excludes startup. Each time total adds readiness and the eight timed actions before taking the median across runs. [Reproduce the two runs](../bench/README.md#compare-session-memory).

## When three agents work together

Use shared Chromium when RAM limits the number of agents you can run together. Three agents each switched between two documentation pages eight times. Playwright shared one browser across three isolated contexts. Bonker started a separate worker per session. Before taking their screenshots, the three agents used 846 MiB in low-memory Bonker and 514 MiB in standard Chromium in the simultaneous run.

![Combined time, CPU and session memory for three agents](../assets/parallel.svg)

With all three screenshots requested together, tuned Chromium finished first at 1.10 seconds. Low-memory Bonker took 1.20 seconds and used 2.16 seconds of CPU after startup against 2.62 seconds for tuned Chromium. Standard Chromium used about the same CPU as low-memory Bonker and wrote the smallest set of PNGs, 433 KB against 463 KB. The single-agent launch figures do not predict this workload.

When the agents took turns capturing, tuned Chromium also finished first. The schedules ran at different times on a shared host. Even the stages before the screenshots varied, so the difference between schedules cannot be attributed to capture order alone. [Reproduce both runs](../bench/README.md#three-agents-on-the-same-site).

## What changed on a real app

A private documentation site has two pages that an agent can switch between. One has a grid of drawings, the other a colour reference. Each step locates the next control, clicks it, waits for the selected link, heading and page content, then saves a verified 2560 × 1440 PNG. Normal motion stays on.

We rotated four drivers through four rounds of eight switches each on the same Ubuntu 24.04 x86-64 host. All 128 steps reached the expected state. A theme dot changes colour every half second. Chromium draws it one device pixel lower than WebKit. We excluded the union of those two positions, a 14 × 15 rectangle, from repeat comparisons only. The capture itself still had to settle across the entire page. All other pixels matched each driver's first capture of the same step.

![Elapsed time, CPU, memory and PNG size on the live app](../assets/switches.svg)

| Driver | Ready | State only | With PNG | CPU for eight | Memory at end | Eight PNGs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Bonker | 376 ms | 19 ms | 337 ms | 2.77 s | 463 MiB | 1.33 MB |
| Tuned Chromium | 441 ms | 24 ms | 335 ms | 5.62 s | 447 MiB | 1.80 MB |
| Chromium | 439 ms | 22 ms | 484 ms | 3.77 s | 398 MiB | 1.25 MB |
| Playwright WebKit | 657 ms | 35 ms | 632 ms | 15.23 s | 625 MiB | 1.61 MB |

The 2 ms gap against tuned Chromium is too small to call. Bonker used about half as much CPU. Default Chromium used the least memory and wrote the smallest files. Earlier runs of Bonker took longer, particularly when the theme indicator changed mid-capture.

The [recorded measurements](../bench/switches.jsonl) pool 32 switches per driver for the two action columns. State time ends at the last assertion and is included in the time with PNG. The other figures are medians of four runs. CPU and proportional memory cover the driver and browser children. The Playwright drivers checked consecutive PNGs for byte equality. Bonker compared raw export pixels before encoding. The runners use different browser APIs and the timings include those costs. The app, URLs and screenshots are private. Use the [navigation loop](../bench/README.md#verify-a-real-navigation-loop) with `--browsers` to measure your own app.

## After retaining the snapshot during verification

We [repeated all 128 switches](../bench/active-live.jsonl) after changing how the worker holds the frame during comparison. Bonker's median memory use after eight switches fell from 463 to 442 MiB. Tuned Chromium used 446 MiB, Chromium 398 MiB and WebKit 625 MiB. Only the theme indicator changed across repeated images.

The Bonker median was 333 ms, close to its previous 337 ms. Tuned Chromium varied more, from 335 to 377 ms, so a claim that Bonker always wins on latency would overstate the result. The [separate 4K check](../bench/README.md#settled-full-screen-captures) compares both builds in alternating order.

## Checking one consistent page state

A heading can say "Paid" and disappear before the page shows "Confirmed". Separate waits can pass even though the two never appeared together. The alternating fixture in `tests/test_browser.py` reproduces this. `wait_all` retries the whole group each frame and rejects that combination.

We [repeated the four-driver run](../bench/joint-live.jsonl) with `--browsers --together`. Each driver checked the heading, content and selected link in one sample before every full screenshot. All 128 switches passed. The only pixel differences on repeated visits fell inside the same theme indicator.

![Linux drivers checking three conditions together before each screenshot](../assets/joint-live.svg)

Tuned Chromium finished a switch 15 ms sooner in the median. Bonker used 33% less CPU than tuned Chromium. Default Chromium used about 39 MiB less memory than Bonker and this time it also used less CPU. The shared host had a one-minute load average of 12.5 on 12 logical CPUs during this run. Compare drivers within a run. The times across runs do not isolate the cost of changing the checks.

## Which results travel

- [Tool discovery](../bench/README.md#agent-startup-and-release) needs no WebKit worker. The first page action pays startup. Use `park` for a short pause, `release` when the job is over.
- [Layout](../bench/README.md#layout-accuracy) matched 110 boxes in both reference browsers on the measured Linux setup. Daniel White's Linux Scene also passed the one-pixel tolerance and used far less memory on its dashboard. [Compare the checkout](../bench/README.md#screenshot-fidelity) before choosing a renderer. In the tested revision Scene omitted the name field.
- [Patches](../bench/README.md#ten-pictures-with-less-data) help when only a small area changes. A whole-screen transition can still need a whole image.
- [Timed films](../bench/README.md#production-film) can save CPU if the page renders correctly while hidden. The visible stream did not win every transport run. In a [direct Playwright comparison](../bench/README.md#the-same-film-through-playwright), visible Bonker took 50 seconds and tuned Chromium took 59 seconds. All five recording paths passed the quality check on every frame. The Playwright WebKit run included an extra copy to verify its input.

## Limits

Playwright supplies the pinned WPE runtime. A Chrome-free workflow still needs that browser engine. Linux WebKit cannot establish Safari or Chromium compatibility. The measured Scene backend runs on Linux, while Native Kit's Apple hardware path does not. No head-to-head claim here compares different machines.

Use the CLI on trusted pages with disposable data. The browser can follow links. Filling a field dispatches synthetic input and change events. A visible, stationary page can still have a pending application request. Always assert the result that matters.
