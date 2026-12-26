# Whole test suites, against everything else

Two races and a stopwatch. The races time the complete command, from the moment it is typed until it has exited, because that is what you wait
for.

- **[The matrix](matrix.mjs)** runs the same Playwright test files in Playwright, in
  [Flashwright](https://github.com/xcodebeast/flashwright) and in Bonker. 16 suites. The four that have several files run with 1 and with 4 workers.
- **[Ten tools](frameworks)** run the same 24 TodoMVC tests, each written the way that tool wants them.

- **[Where the time goes](where.mjs)** puts a stopwatch around the steps of those 24 tests in the three tools that run Playwright files.
  It explains the other two, and draws the picture under "Why is it fast?" in our README.

The suites, the apps and the ports for eight of the ten tools are Flashwright's own benchmark. We kept them on purpose: nobody can
say that we picked tests we are good at. [What we changed](#what-is-different-from-flashwrights-benchmark) is short.

## Run it yourself

On your machine, from the root of this repository. You need Node 22.15 or newer and pnpm, and Linux or macOS.

```sh
pnpm install && node scripts/build.mjs --fast     # Bonker, from this checkout
sh bench/suites/setup.sh                          # the other nine tools, about 2 GB inside this folder
node bench/suites/matrix.mjs 15                   # 15 rounds, about 45 minutes
sh bench/suites/frameworks/run-all.sh 15          # about 80 minutes
node bench/suites/tables.mjs                      # the results as tables
node bench/suites/where.mjs 11                    # the steps inside one test, about 5 minutes
```

For a first look, `node bench/suites/matrix.mjs 3 1 todomvc,shop` takes a minute. So does
`LAYOUT=grouped node bench/suites/frameworks/run.mjs 4 3 bonker,playwright,cypress`.

On GitHub's machines: fork this repository, open Actions, pick Benchmarks and press "Run workflow". The tables appear on
the page of the run. The numbers in our README come from [that workflow](../../.github/workflows/benchmarks.yml), so
the machine isn't ours either.

## What keeps it fair

- **One browser.** Every tool drives the Chromium that Playwright 1.66.1 installs. Playwright, Flashwright and Bonker use
  its headless shell in the matrix. Among the ten tools everybody gets the whole browser in headless mode, because Cypress and the
  WebDriver tools can't use the shell.
- **They take turns.** Each round runs every tool once and starts with a different one. We give the median.
- **A run has to be right.** Every run is checked: 24 of 24 passed, and in the two suites that fail on purpose, the right tests
  failed with the right message.
- **Each tool's own defaults.** Its recommended way to wait, its isolation between tests, no retries, no videos, no fixed
  pauses. Settings that only add delays are off, such as `keystrokeDelay` in Cypress.
- **No head start.** Flashwright can keep a browser open between two runs. That is off, as it is in CI and in its own benchmark,
  and Bonker has nothing like it.

## The 16 suites

| Name | Tests | What it is |
| --- | ---: | --- |
| `todomvc` | 24 | Playwright's example suite for TodoMVC |
| `svgomg` | 6 | Playwright's example suite for SVGOMG |
| `shop` | 18 | A shop with a login that runs first, and an API that takes 40 ms |
| `inventory` | 19 | An admin page with 8,500 elements, found by role, label and text |
| `workload:noop` | 15 | Tests that do nothing |
| `workload:interaction` | 15 | A click and a check |
| `workload:assertion` | 15 | A check on something that comes late |
| `workload:navigation` | 15 | Opening pages |
| `workload:setup` | 15 | Fixtures only |
| `workload:backend` | 15 | A form sent to a server that takes 20 ms |
| `workload:failure` | 15 | Checks that fail as they should, after 250 ms |
| `workload:broken` | 15 | Every third test fails |
| `workload:screenshot` | 15 | `toHaveScreenshot()` against a saved picture |
| `workload:capture` | 15 | `page.screenshot()` into a file |
| `one:click` | 1 | One test of `workload:interaction` alone, the way an agent repeats the test it is fixing |
| `one:todomvc` | 1 | One test of TodoMVC alone |

The ones with a colon in their name hold a single file, and a file runs in one worker. So four workers don't help them, and the matrix
runs them with one.

Add `flashwright-strict` or `bonker-strict` to see what a new browser context for every test costs:
`node bench/suites/matrix.mjs 5 1 todomvc playwright,flashwright-strict,bonker-strict`.

## The ten tools

[`scenarios.mjs`](frameworks/scenarios.mjs) describes the 24 tests once. The `adapter.mjs` in each tool's folder turns that
into code for the tool, with the same actions, checks and CSS selectors. Run `node bench/suites/frameworks/generate.mjs` and read what
comes out in `frameworks/<tool>/tests`.

| Tool | Runner | How it waits | What separates two tests | Side by side |
| --- | --- | --- | --- | --- |
| Bonker | Its own | By itself | A cleared context and a new tab | `--workers` |
| Flashwright | Its own | By itself | A cleared context and a new tab | `--workers` |
| Playwright | Its own | By itself | A new context | `--workers` |
| Cypress | Its own | It retries `should` | `testIsolation` | One file at a time without Cypress Cloud |
| WebdriverIO | Mocha | `$()` and `expect` wait | A session per file, storage cleared | `maxInstances` |
| Selenium | Mocha | `driver.wait(until...)` | A driver per file, storage cleared | `--parallel` |
| Puppeteer | Jest | Locators and `waitForSelector` | A new context | `--maxWorkers` |
| TestCafe | Its own | By itself | Its default | `-c` |
| Nightwatch | Its own | `expect` retries | A session per file, storage cleared | `test_workers` |
| Bun | `bun test` | A helper of 40 lines, because `Bun.WebView` has no checks of its own | A new view, storage cleared | `--parallel` |

Two layouts, because it changes the result: `grouped` keeps the tests of a feature in one file, seven in all, as most people do.
`files` gives every test a file of its own, as Playwright's example does. Tools that open a browser for each file lose there.

Bonker runs the files written for Playwright, down to the import of `@playwright/test`.

## What is different from Flashwright's benchmark

- Bonker takes part.
- Every tool is the newest version of the day we ran it. The tables name them.
- Chrome starts with `--no-sandbox` in the tools that don't do that by themselves. Newer Ubuntu versions refuse the sandbox to a
  browser that wasn't installed as a package. Playwright, Flashwright and Bonker never use it in tests.
- The scripts find the browsers themselves, and they write one table.

A port that its users would write differently? A setting that makes a tool faster? Please [open an
issue](https://github.com/andreaskruszakin/Bonker/issues/new/choose). A win that came from a bad port is worth nothing.
