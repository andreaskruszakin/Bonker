# How the numbers were measured

Everything ran on one Linux machine, 12 cores and 62 GB, on 25 December 2026, against Playwright 1.63.0.
Other work was running on it, so each row records the load at that moment, and the tools took turns.
The charts, the README and the film read these files. To draw them again, run `node bench/report.mjs`.

## Whole jobs

`node bench/jobs.mjs 15` writes `jobs.jsonl`. [flows.mjs](flows.mjs) has the two jobs, and both tools run
that same code. [once.mjs](once.mjs) is one job in one fresh process: start Node, launch, work, close.

- Both tools get the same browser file, the build Playwright 1.63.0 installs.
- The window is 1280 x 720 at two pixels per point, so a picture is 2560 x 1440.
- Playwright takes its pictures with `animations: 'disabled'`, as Bonker does.
- CPU and peak memory come from the job's own cgroup, with every browser process in it. New Chromium
  builds move their main process into a systemd scope of their own. The job runs without a session bus
  to stop that, because otherwise the numbers miss most of the browser. This needs a systemd user session.

## Motion

`node bench/motion.mjs 5` writes `motion.jsonl`. A box moves 600px in 400 ms on
`cubic-bezier(0.22, 1, 0.36, 1)`, so its exact position at every moment is known. Each way of recording
is scored by its worst miss in pixels, frame by frame.

| Way | How |
| --- | --- |
| `playwright boundingBox` | `locator.boundingBox()` in a loop, timed in Node |
| `playwright script` | A `requestAnimationFrame` loop written into the page, the most accurate thing you can write by hand |
| `playwright video` | `recordVideo` at 1280 x 720, with the box's edge read from each frame |
| `bonker track` | `page.track()` |
| `bonker film` | `page.film()` at 60 frames a second, with the edge read the same way |

Playwright's ways don't know when the movement began, so each is given the start that makes it look
best. Bonker's are held to the start they claim.

The script gets within 0.01px in Chromium on most runs. That is why the README says you can match
`track` by hand. The two recordings differ for a plainer reason. A video in real time holds what the
screen showed at 25 moments a second. A film draws each frame first and gives it its time afterwards.

## Traces

`node bench/traces.mjs chromium 5` runs the parity file with traces off and on, in both tools, and adds
a row per run to `traces.jsonl`. The machine was busy with other work, so each turn starts with another
tool and the medians count. `bonker-main-off` is the build before traces existed, and shows that a run without
one costs the same as before.

## Real test suites

`suites.json` holds the seconds each run took. The first suite belongs to a private design system, so its
files aren't here. It has 700 tests in Chromium and WebKit, and both tools ran it with the same config and
no edits. The second is [tests/api/parity.spec.ts](../tests/api/parity.spec.ts), which you can run yourself:

```sh
node dist/cli.js test tests/api/parity.spec.ts --workers 2
pnpm exec playwright test -c tests/playwright.config.ts --workers 2
```
