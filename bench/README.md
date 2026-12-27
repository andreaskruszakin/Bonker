# How the numbers were measured

Everything ran on one Linux machine, 12 cores and 62 GB, on 26 December 2026, against Playwright 1.66.1.
Other work was running on it, so each row records the load at that moment, and the tools took turns.
The charts, the README and the film read these files. To draw them again, run `node bench/report.mjs`.

## Single commands

`node bench/steps.mjs 10` writes `steps.jsonl`. An agent in a shell types one command, reads the answer and
types the next. The six steps are open, fill, click, check, picture and close, on
[checkout.html](../examples/checkout.html), with `bonker` and with `playwright cli`. Each command is a process of
its own, and `npx` is left out on both sides because it costs both the same.

`read` counts the characters an agent has to read. Playwright's `open` and `click` print the name of a file with
the page in it, so that file is counted too. Playwright's check is `find "Paid by Alex"`, the shortest way it has.
`bonker click` has already said "Paid by Alex" at that point, so an agent could leave the check out.

Set `AGENT_BROWSER` to the program that [agent-browser](https://github.com/vercel-labs/agent-browser) installs and it takes
its turn too, in the same browser. We ran version 0.45.1. It needs a seventh command, because its `open` doesn't
show the page. Its client is compiled, and so is Bonker's since 0.4, where Playwright starts Node for each command. Its
`click` answers "Done", so the agent learns what happened from the check.

`node bench/steps.mjs 10 1000` leaves a second between two commands, and only the commands themselves are timed. That is
closer to an agent, which reads and thinks in between. Bonker gains the most from it, because its session does the
waiting for the next command in that second.

How many tokens an agent reads, against three other tools made for agents, is in [agents](agents/README.md).

## Whole jobs

`node bench/jobs.mjs 10` writes `jobs.jsonl`. [flows.mjs](flows.mjs) has the two jobs, and both tools run
that same code. [once.mjs](once.mjs) is one job in one fresh process: start Node, launch, work, close.

- Both tools get the same browser file, the build Playwright 1.66.1 installs.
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
| `playwright video 60 fps` | The same with `fps: 60`, which Playwright has since 1.64 |
| `bonker track` | `page.track()` |
| `bonker film` | `page.film()` at 60 frames a second, with the edge read the same way |

Playwright's ways don't know when the movement began, so each is given the start that makes it look
best. Bonker's are held to the start they claim.

The script gets within 0.02px in Chromium on most runs. That is why the README says you can match
`track` by hand. The two recordings differ for a plainer reason. A video in real time holds what the
screen showed at 25 moments a second. A film draws each frame first and gives it its time afterwards.
At 60 frames a second Playwright's video is within 2px in Chromium. In WebKit it is still 77px off,
because the frames arrive late.


## Films

`npm install --prefix bench/films && node bench/films/films.mjs 10` writes `films/films.jsonl`. The same box, filmed by every
tool in our tests that can record a video. It is Chromium only, because Puppeteer and agent-browser film nothing else. Our
rows come from GitHub's own machines, where the Benchmarks workflow runs it too. Write `films` into its last field to run this
alone.

| Film | px off, usually | Worst of ten | Places seen |
| --- | ---: | ---: | ---: |
| Bonker, 60 fps | 0.09 | 0.09 | 19 |
| Flashwright 1.64.1-flashwright.19, 60 fps | 1.9 | 1.9 | 19 |
| Playwright 1.66.1, 60 fps | 1.9 | 2.2 | 19 |
| Puppeteer 26.3.0, 60 fps | 1.9 | 2.2 | 19 |
| agent-browser 0.45.1, 60 fps | 0.09 to 51 | 51 | 13 to 19 |
| agent-browser, 30 fps | 0.09 | 47 | 9 or 10 |
| Puppeteer, 30 fps | 1.1 | 1.8 | 9 or 10 |
| Flashwright, 25 fps, its default | 109 | 109 | 9 or 10 |
| Playwright, 25 fps, its default | 109 | 109 | 9 or 10 |

A film at 60 frames a second can see the box in 19 places on its way. Every tool gets the start that makes it look best,
Bonker included. agent-browser gives each picture an exact time as well, and five of its ten films are as good as ours. In the
others frames are missing, and the box jumps.

## Does it fail at random?

**A real suite.** A design system's 2,151 tests in Chromium, WebKit and on a phone's size, with five workers and nothing in
them changed. They ran on 27 December 2026 with Bonker 0.4.5 and then with Playwright 1.66.1, on our 12 cores with other work
running. The suite is private, so you can't repeat this one.

| | Passed | Failed | Time |
| --- | ---: | ---: | ---: |
| Bonker | 2,068 | 2 | 19 min 6 s |
| Playwright | 2,064 | 6 | 30 min 24 s |

One test failed in both. It holds the pages to a speed limit, and the machine was too busy for it. Bonker's other one waits
five seconds for a list to stop moving. Repeated 60 times on three processors it fails 15 times in Bonker and 25 in Playwright. We
also had other tests running during Playwright's turn, so don't read much into the time. The version before, 0.4.4, failed eight of
these tests every time, and all eight were Bonker's fault. 0.4.5 is the release that fixes them.

**Who comes first.** `tests/api/order.spec.ts` asks the page to listen, doesn't wait for that, and clicks. 13 tests, 50 times each
in three browsers, with four workers on two processors:

| Lost | Chromium | WebKit | Firefox |
| --- | ---: | ---: | ---: |
| Bonker | 0 of 650 | 0 of 650 | 0 of 650 |
| Playwright | 18 of 650 | 0 of 650 | 12 of 650 |

Playwright doesn't promise this order, so it is no fault of theirs. A suite that counts on it fails now and then all the same.

**Overloaded.** `node dist/cli.js test --repeat-each 3 --workers 24` on 12 cores that were busy already: 3,901 passed and 14
failed. Those were ten different tests. Three of the 14 failures were Playwright's half of a comparison, one was a test of ours
that looked too late, and the others ran out of the time they are given.

## Traces

`node bench/traces.mjs chromium 5` runs the parity file with traces off and on, in both tools, and adds
a row per run to `traces.jsonl`. The machine was busy with other work, so each turn starts with another
tool and the medians count. `bonker-main-off` is the build before traces existed, and shows that a run without
one costs the same as before.

## Broken tests

`node bench/mistakes.mjs 3` writes `mistakes.jsonl`. [mistakes.spec.ts](mistakes/mistakes.spec.ts) has twelve
tests that are wrong the way tests usually are: a button got another label, a test id was renamed, something
covers the control. All twelve fail in both tools, and the clock runs until the last one has.

Both tools use the timeouts a new project starts with, 30 seconds for a test and 5 for an assertion. You can
make Playwright stop early too, with `actionTimeout: 5000`. Then a page that needs six seconds fails as well.
Bonker gives that page its time, because it only stops when nothing is loading, moving or changing.

## Real test suites

`suites.json` holds the seconds each run took. The first suite belongs to a private design system, so its
files aren't here. It has 700 tests in Chromium and WebKit, and both tools ran it with the same config and
no edits.

Each round runs both tools at the same moment, with four workers, five processor cores each and the same
browser files. An earlier version of this page said 26% less time. Those runs took turns on a
machine whose load kept changing, and the two tools had different browser builds, so that number is gone.

The second is [tests/api/parity.spec.ts](../tests/api/parity.spec.ts), which you can run yourself:

```sh
node dist/cli.js test tests/api/parity.spec.ts --workers 2
pnpm exec playwright test -c tests/playwright.config.ts tests/api/parity.spec.ts --workers 2
```
