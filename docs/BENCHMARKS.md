# Benchmarks

<!-- Written by bench/report.mjs from bench/suites/matrix.json, frameworks.json and browsers.json. Change it there. -->

Every number is the time of a complete test command, from the moment it is typed until it has exited, because that is what you
wait for. Each tool ran each suite 15 times, the tools took turns, and the tables give the median. A run counts only
when the right tests passed and, in the suites that fail on purpose, the right ones failed.

Measured on 2026-12-26, GitHub's own machines (ubuntu-24.04, 4 cores, 16 GB), Google Chrome for Testing 161.0.8219.4, Node 24.22.3.

## The same 24 tests in 10 tools

![The same 24 tests in 10 tools](../assets/tools.svg)

Playwright's TodoMVC example, ported from one description of its 24 tests, with the same actions, checks and CSS selectors.
Every tool drives the same Chromium, with the waits it recommends and the isolation it has by default.

| Tool | Version | Seven files, 1 worker | Seven files, 4 workers | A file per test, 1 worker | A file per test, 4 workers |
| --- | --- | ---: | ---: | ---: | ---: |
| Bonker | 0.4.8 | **2.49 s** | **3.51 s** | **3.00 s** | **3.04 s** |
| Flashwright | 1.64.1-flashwright.19 | 4.57 s | 5.17 s | 5.37 s | 4.51 s |
| Bun test + Bun.WebView | 1.5.0 | 6.89 s | 6.81 s | 7.86 s | 8.88 s |
| Playwright | 1.66.1 | 8.41 s | 8.24 s | 9.84 s | 7.11 s |
| Puppeteer + Jest | 26.3.0 | 8.67 s | 7.88 s | 9.81 s | 6.75 s |
| Selenium + Mocha | 4.55.0 | 8.94 s | 7.69 s | 18.21 s | 11.08 s |
| Nightwatch | 3.16.0 | 10.35 s (2 of 15 runs failed) | 9.32 s | 20.49 s | 12.56 s |
| WebdriverIO | 10.2.0 | 16.90 s | 12.99 s | 42.61 s | 22.56 s |
| Cypress | 16.7.0 | 18.71 s | 19.42 s | 43.60 s | 34.94 s |
| TestCafe | 3.7.9 | 25.40 s | 13.30 s | 27.00 s | 12.58 s |

- "Seven files" keeps the tests of a feature together, as most people do. "A file per test" is how Playwright's example is laid out. Tools that
  open a browser for each file lose there.
- Each column ran on a machine of its own, so compare the tools down a column and not one column with the next.
- Each Cypress worker is a whole Cypress process with a browser of its own. The flag is new in 16.7.0, and until 27 December 2026 this
  table had Cypress running one file at a time.
- `Bun.WebView` has no checks of its own. Its port waits with a helper of 40 lines.

## The same test files in three tools

![The same test files in Playwright, Flashwright and Bonker](../assets/suites.svg)

Playwright 1.66.1, Flashwright 1.64.1-flashwright.19 and Bonker 0.4.0, all in Chromium's headless shell. The files are the same, down to the import.

| What the tests do | Tests | Workers | Playwright | Flashwright | Bonker | Bonker against Playwright |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| TodoMVC, Playwright's example suite | 24 | 1 | 4.64 s | 1.74 s | **1.46 s** | 3.18× |
| TodoMVC, Playwright's example suite | 24 | 4 | 3.38 s | 1.90 s | **1.43 s** | 2.36× |
| SVGOMG, Playwright's example suite | 6 | 1 | 2.25 s | **0.97 s** | 1.17 s | 1.93× |
| SVGOMG, Playwright's example suite | 6 | 4 | 2.00 s | 1.31 s | **1.03 s** | 1.93× |
| A shop with a login and a slow API | 18 | 1 | 7.12 s | **3.69 s** | 3.79 s | 1.88× |
| A shop with a login and a slow API | 18 | 4 | 3.87 s | 2.47 s | **1.96 s** | 1.97× |
| An admin page with 8,500 elements | 19 | 1 | 7.72 s | 4.72 s | **3.64 s** | 2.12× |
| An admin page with 8,500 elements | 19 | 4 | 5.52 s | 3.50 s | **2.75 s** | 2.01× |
| Tests that do nothing | 15 | 1 | 2.35 s | 1.01 s | **0.94 s** | 2.51× |
| A click and a check | 15 | 1 | 3.01 s | 1.16 s | **1.03 s** | 2.91× |
| A check on something that comes late | 15 | 1 | 2.63 s | 1.20 s | **1.03 s** | 2.55× |
| Opening pages | 15 | 1 | 2.81 s | 1.30 s | **1.16 s** | 2.42× |
| Fixtures only | 15 | 1 | 2.56 s | 1.09 s | **0.95 s** | 2.68× |
| A form sent to a server | 15 | 1 | 3.52 s | 1.53 s | **1.33 s** | 2.65× |
| Checks that fail on purpose | 15 | 1 | 5.71 s | 2.13 s | **1.73 s** | 3.30× |
| Every third test fails | 15 | 1 | 6.74 s | 2.63 s | **2.18 s** | 3.09× |
| Comparing a screenshot | 15 | 1 | 2.60 s | 1.40 s | **1.33 s** | 1.96× |
| Taking a screenshot | 15 | 1 | 2.65 s | **1.10 s** | 1.13 s | 2.34× |
| One test alone, a click and a check | 1 | 1 | 1.35 s | 0.53 s | **0.48 s** | 2.80× |
| One test alone, from TodoMVC | 1 | 1 | 1.52 s | 0.66 s | **0.63 s** | 2.40× |

Over all 20 rows Bonker is 2.4× as fast as Playwright, and Flashwright 2.1×. Bonker is first in 17 of them. Flashwright wins "SVGOMG, Playwright's example suite" with 1 worker, "A shop with a login and a slow API" with 1 worker and "Taking a screenshot" with 1 worker. These are geometric means, so a long suite counts as much as a short one.
The small suites hold a single file, and a file runs in one worker, so they aren't run with four.

## The same test files in WebKit and Firefox

Bonker 0.4.8, on the same kind of machine, 10 times each. In WebKit Bonker is 2.5× as fast as Playwright, and in Firefox 1.7×. Flashwright leads in both, with 2.6× and 1.8×.

A new tab is a new process, which costs about 0.1 s in WebKit and 0.3 s in Firefox. Playwright opens one for every test.
Flashwright clears the tab and uses it again. Bonker clears the sites the test has been to, and opens the next tab in the process that is already there.

WebKit:

| What the tests do | Tests | Workers | Playwright | Flashwright | Bonker | Bonker against Playwright |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| TodoMVC, Playwright's example suite | 24 | 1 | 8.12 s | **2.70 s** | 2.95 s | 2.75× |
| TodoMVC, Playwright's example suite | 24 | 4 | 6.01 s | **2.88 s** | 2.96 s | 2.03× |
| A shop with a login and a slow API | 18 | 1 | 11.82 s | **4.61 s** | 4.86 s | 2.43× |
| A shop with a login and a slow API | 18 | 4 | 6.77 s | 4.05 s | **3.41 s** | 1.98× |
| An admin page with 8,500 elements | 19 | 1 | 15.14 s | **8.35 s** | 8.91 s | 1.70× |
| An admin page with 8,500 elements | 19 | 4 | 11.35 s | **6.33 s** | 6.75 s | 1.68× |
| A click and a check | 15 | 1 | 4.79 s | **1.22 s** | 1.42 s | 3.36× |
| A check on something that comes late | 15 | 1 | 4.18 s | **1.26 s** | 1.42 s | 2.94× |
| Opening pages | 15 | 1 | 4.39 s | **1.31 s** | 1.51 s | 2.91× |
| A form sent to a server | 15 | 1 | 5.17 s | **1.55 s** | 1.61 s | 3.22× |
| Checks that fail on purpose | 15 | 1 | 7.28 s | 2.40 s | **1.94 s** | 3.75× |
| One test alone, from TodoMVC | 1 | 1 | 1.38 s | 0.67 s | **0.66 s** | 2.09× |

Firefox:

| What the tests do | Tests | Workers | Playwright | Flashwright | Bonker | Bonker against Playwright |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| TodoMVC, Playwright's example suite | 24 | 1 | 12.73 s | **5.77 s** | 6.22 s | 2.05× |
| TodoMVC, Playwright's example suite | 24 | 4 | 10.12 s | **6.78 s** | 8.80 s | 1.15× |
| A shop with a login and a slow API | 18 | 1 | 19.56 s | **8.83 s** | 9.95 s | 1.97× |
| A shop with a login and a slow API | 18 | 4 | 14.09 s | **9.77 s** | 12.01 s | 1.17× |
| An admin page with 8,500 elements | 19 | 1 | 19.23 s | 10.79 s | **6.49 s** | 2.96× |
| An admin page with 8,500 elements | 19 | 4 | 14.50 s | **9.22 s** | 9.61 s | 1.51× |
| A click and a check | 15 | 1 | 8.35 s | **4.42 s** | 4.80 s | 1.74× |
| A check on something that comes late | 15 | 1 | 8.05 s | **4.01 s** | 4.70 s | 1.71× |
| Opening pages | 15 | 1 | 7.60 s | **4.19 s** | 4.62 s | 1.64× |
| A form sent to a server | 15 | 1 | 8.66 s | **4.44 s** | 5.46 s | 1.59× |
| Checks that fail on purpose | 15 | 1 | 10.29 s | **4.87 s** | 5.27 s | 1.95× |
| One test alone, from TodoMVC | 1 | 1 | 3.05 s | **2.10 s** | 2.58 s | 1.18× |

## What an agent reads

Four whole web pages read to the end, in tokens, and four commands in a row, open, fill, click and close.

| Tool | Version | Tokens | Time |
| --- | --- | ---: | ---: |
| FlashBrowse | 1.14.1 | 35,200 | 2.35 s |
| Bonker | 0.4.2 | 35,303 | **0.50 s** |
| agent-browser | 0.45.1 | 56,487 | 0.57 s |
| Playwright CLI | 0.1.27 | 81,018 | 3.67 s |

FlashBrowse and Bonker tie on tokens. After a click Bonker says a few words more than FlashBrowse and agent-browser, 91
tokens against 69 and 74, and Playwright CLI says 214. [bench/agents](../bench/agents/README.md) has the scripts, every
round and what is counted.

## Where the difference comes from

- Bonker passes a cleared context on to the next test, and so does Flashwright. Playwright makes a new one. That is a real difference
  in what happens, and `isolation: 'strict'` turns it off. [What gets cleared, and when Bonker doesn't dare](DECISIONS.md#chromium-passes-a-cleared-context-on-26-december-2026).
- Bonker asks the page whether it has anything left to do, and waits only then. A click on a page at rest takes about a millisecond.
- A test that fails doesn't sit out its timeout when nothing is left that could still make it pass.
- The rest of the time belongs to the browser and the app. No tool can take that away.

## What these numbers don't say

- It is one kind of machine, with Linux on it. The ten tools ran in Chromium only.
- Small suites on a quiet app show the tool. In a suite that waits for a slow server all day, the server decides.
- Flashwright can keep a browser open between two runs, and then a single test starts in about 0.1 s. It is off here, as in its own
  benchmark and in CI. Bonker has nothing like it for tests yet.
- We wrote one of the tools. The ports, the scripts and the raw rows are in this repository so you can check.

## Run it yourself

```sh
pnpm install && node scripts/build.mjs --fast     # Bonker, from this checkout
sh bench/suites/setup.sh                          # the other nine tools, about 2 GB
node bench/suites/matrix.mjs 15
BENCH_BROWSER=webkit BENCH_OUT=webkit.json node bench/suites/matrix.mjs 10
sh bench/suites/frameworks/run-all.sh 15
node bench/suites/tables.mjs
```

Or without your own machine: fork the repository, open Actions, pick Benchmarks and press "Run workflow". The tables appear on the page of the run.
[bench/suites](../bench/suites/README.md) says what each suite and each port does, and [bench](../bench/README.md) how the numbers about
agents, broken tests, films and reliability were made.

A port that its users would write differently, or a setting that makes a tool faster? Please [open an
issue](https://github.com/andreaskruszakin/Bonker/issues/new/choose).
