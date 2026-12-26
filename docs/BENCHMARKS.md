# Benchmarks

<!-- Written by bench/report.mjs from bench/suites/matrix.json and frameworks.json. Change it there. -->

Every number is the time of a complete test command, from the moment it is typed until it has exited, because that is what you
wait for. Each tool ran each suite 3 times, the tools took turns, and the tables give the median. A run counts only
when the right tests passed and, in the suites that fail on purpose, the right ones failed.

Measured on 2026-12-26, GitHub's own machines (ubuntu-24.04, 4 cores, 16 GB), Google Chrome for Testing 161.0.8219.4, Node 24.22.3.

## The same 24 tests in 10 tools

![The same 24 tests in 10 tools](../assets/tools.svg)

Playwright's TodoMVC example, ported from one description of its 24 tests, with the same actions, checks and CSS selectors.
Everybody drives the same Chromium with their own recommended waits and their own default isolation.

| Tool | Version | Seven files, 1 worker | Seven files, 4 workers | A file per test, 1 worker | A file per test, 4 workers |
| --- | --- | ---: | ---: | ---: | ---: |
| Flashwright | 1.64.1-flashwright.19 | **4.50 s** | **5.23 s** | **4.53 s** | **3.31 s** |
| Bonker | 0.4.0 | 5.67 s | 6.15 s | 5.51 s | 3.99 s |
| Bun test + Bun.WebView | 1.5.0 | 6.81 s | 6.74 s | 6.68 s | 6.72 s |
| Playwright | 1.66.1 | 8.35 s | 8.31 s | 8.30 s | 5.28 s |
| Puppeteer + Jest | 26.3.0 | 8.76 s | 7.92 s | 8.41 s | 5.12 s |
| Selenium + Mocha | 4.55.0 | 9.46 s | 7.63 s | 16.63 s | 8.09 s |
| Nightwatch | 3.16.0 | 10.77 s | 9.24 s | 17.55 s (2 of 3 runs failed) | 9.50 s |
| WebdriverIO | 10.2.0 | 17.20 s | 13.00 s | 37.42 s | 16.87 s |
| Cypress | 16.7.0 | 18.68 s | 21.37 s | 37.90 s | 31.64 s |
| TestCafe | 3.7.9 | 25.80 s | 13.32 s | 25.59 s | 10.92 s |

- "Seven files" keeps the tests of a feature together, as most people do. "A file per test" is how Playwright's example is laid out. Tools that
  open a browser for each file lose there.
- Cypress runs one file at a time without Cypress Cloud, so four workers don't help it.
- `Bun.WebView` has no checks of its own. Its port waits with a helper of 40 lines.

## The same test files in three tools

![The same test files in Playwright, Flashwright and Bonker](../assets/suites.svg)

Playwright 1.66.1, Flashwright 1.64.1-flashwright.19 and Bonker 0.4.0, all in Chromium's headless shell. The files are the same, down to the import.

| What the tests do | Tests | Workers | Playwright | Flashwright | Bonker | Bonker against Playwright |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| TodoMVC, Playwright's example suite | 24 | 1 | 5.61 s | 2.48 s | **1.91 s** | 2.94× |
| TodoMVC, Playwright's example suite | 24 | 4 | 4.47 s | 2.60 s | **2.23 s** | 2.00× |
| SVGOMG, Playwright's example suite | 6 | 1 | 2.64 s | **1.34 s** | 1.68 s | 1.57× |
| SVGOMG, Playwright's example suite | 6 | 4 | 2.62 s | 1.77 s | **1.49 s** | 1.76× |
| A shop with a login and a slow API | 18 | 1 | 8.40 s | **4.28 s** | 4.31 s | 1.95× |
| A shop with a login and a slow API | 18 | 4 | 4.92 s | 2.93 s | **2.43 s** | 2.02× |
| An admin page with 8,500 elements | 19 | 1 | 11.58 s | 6.50 s | **4.52 s** | 2.56× |
| An admin page with 8,500 elements | 19 | 4 | 8.56 s | 4.91 s | **3.85 s** | 2.22× |
| Tests that do nothing | 15 | 1 | 1.74 s | 0.80 s | **0.75 s** | 2.31× |
| Tests that do nothing | 15 | 4 | 1.78 s | 0.79 s | **0.72 s** | 2.47× |
| A click and a check | 15 | 1 | 2.42 s | 0.89 s | **0.80 s** | 3.04× |
| A click and a check | 15 | 4 | 2.43 s | 0.90 s | **0.80 s** | 3.02× |
| A check on something that comes late | 15 | 1 | 1.98 s | 0.91 s | **0.80 s** | 2.48× |
| A check on something that comes late | 15 | 4 | 2.00 s | 0.90 s | **0.81 s** | 2.48× |
| Opening pages | 15 | 1 | 2.09 s | 0.94 s | **0.83 s** | 2.52× |
| Opening pages | 15 | 4 | 2.09 s | 0.93 s | **0.84 s** | 2.50× |
| Fixtures only | 15 | 1 | 1.94 s | 0.80 s | **0.71 s** | 2.72× |
| Fixtures only | 15 | 4 | 2.00 s | 0.80 s | **0.73 s** | 2.73× |
| A form sent to a server | 15 | 1 | 2.89 s | 1.23 s | **1.07 s** | 2.69× |
| A form sent to a server | 15 | 4 | 2.89 s | 1.23 s | **1.08 s** | 2.68× |
| Checks that fail on purpose | 15 | 1 | 5.22 s | 1.85 s | **1.55 s** | 3.37× |
| Checks that fail on purpose | 15 | 4 | 5.25 s | 1.89 s | **1.56 s** | 3.36× |
| Every third test fails | 15 | 1 | 5.49 s | 2.05 s | **1.68 s** | 3.28× |
| Every third test fails | 15 | 4 | 5.53 s | 2.09 s | **1.75 s** | 3.16× |
| Comparing a screenshot | 15 | 1 | 3.34 s | 2.13 s | **1.78 s** | 1.88× |
| Comparing a screenshot | 15 | 4 | 3.32 s | 1.98 s | **1.74 s** | 1.91× |
| Taking a screenshot | 15 | 1 | 3.31 s | 1.66 s | **1.46 s** | 2.27× |
| Taking a screenshot | 15 | 4 | 3.33 s | 1.71 s | **1.45 s** | 2.30× |

Over all 28 rows Bonker is 2.5× as fast as Playwright, and Flashwright 2.1×. Bonker is first in 26 of them. Flashwright wins "SVGOMG, Playwright's example suite" with 1 worker and "A shop with a login and a slow API" with 1 worker. These are geometric means, so a long suite counts as much as a short one. The small suites hold a single file, and a file
runs in one worker, so four don't help them.

## Why the difference is what it is

- Bonker passes a cleared context on to the next test in Chromium, and so does Flashwright. Playwright makes a new one. That is a real difference
  in what happens, and `isolation: 'strict'` turns it off. [What gets cleared, and when Bonker doesn't dare](DECISIONS.md#chromium-passes-a-cleared-context-on-26-december-2026).
- Bonker asks the page whether it has anything left to do, and waits only then. A click on a page at rest takes about a millisecond.
- A test that fails doesn't sit out its timeout when nothing is left that could still make it pass.
- The rest of the time belongs to the browser and the app. No tool can take that away.

## What these numbers don't say

- It is one browser on one kind of machine. In WebKit and Firefox every test gets a new context in Bonker too, so the lead over Playwright is
  smaller there. Flashwright only speeds up Chromium.
- Small suites on a quiet app show the tool. In a suite that waits for a slow server all day, the server decides.
- Flashwright can keep a browser open between two runs, and then a single test starts in about 0.1 s. It is off here, as in its own
  benchmark and in CI. Bonker has nothing like it for tests yet.
- We wrote one of the tools. The ports, the scripts and the raw rows are in this repository so you can check.

## Run it yourself

```sh
pnpm install && node scripts/build.mjs --fast     # Bonker, from this checkout
sh bench/suites/setup.sh                          # the other nine tools, about 2 GB
node bench/suites/matrix.mjs 3
sh bench/suites/frameworks/run-all.sh 3
node bench/suites/tables.mjs
```

Or without your own machine: fork the repository, open Actions, pick Benchmarks and press "Run workflow". The tables appear on the page of the run.
[bench/suites](../bench/suites/README.md) says what each suite and each port does, and [bench](../bench/README.md) how the numbers about
agents, broken tests and motion were made.

A port that its users would write differently, or a setting that makes a tool faster? Please [open an
issue](https://github.com/andreaskruszakin/Bonker/issues/new/choose).
