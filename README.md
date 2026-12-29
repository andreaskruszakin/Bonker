<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/mark-dark.svg">
    <img src="assets/mark.svg" width="72" alt="">
  </picture>
  <br>
  Bonker
</h1>

<p align="center">
  <strong>A browser driver for AI agents and tests. It clicks through your app in Chromium, WebKit and Firefox, runs your Playwright tests as they are, and films motion frame by frame.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-0.4.12-18191b?style=flat-square&labelColor=26282d" alt="Version 0.4.12">
  <img src="https://img.shields.io/badge/engines-Chromium,%20WebKit,%20Firefox-18191b?style=flat-square&labelColor=26282d" alt="Chromium, WebKit and Firefox">
  <img src="https://img.shields.io/badge/node-22.15%2B-18191b?style=flat-square&labelColor=26282d" alt="Node 22.15 or newer">
  <img src="https://img.shields.io/badge/MCP-10%20tools-18191b?style=flat-square&labelColor=26282d" alt="10 MCP tools">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-18191b?style=flat-square&labelColor=26282d" alt="Apache License 2.0"></a>
</p>

<p align="center">
  <a href="https://usebonker.dev">Website</a> |
  <a href="#install">Install</a> |
  <a href="#run-the-playwright-tests-you-have">Run your tests</a> |
  <a href="#give-it-to-an-agent">For agents</a> |
  <a href="#measure-and-film-motion">Motion</a> |
  <a href="#how-fast-is-it">Benchmarks</a> |
  <a href="#why-is-it-fast">How it works</a> |
  <a href="#what-it-doesnt-do">Limits</a>
</p>

<p align="center">
  <img src="assets/demo.gif" alt="Bonker fills in a checkout, takes the picture and compares its speed with Playwright">
</p>

## Install

```sh
npm install -D bonker-browser
npx playwright install
npx bonker doctor
```

It runs on Linux, macOS and Windows. The second line downloads the browsers. Skip it if you already use Playwright, because Bonker finds those. Films need FFmpeg.

pnpm asks before a package may run its install script, so there the first line is `pnpm add -D bonker-browser --allow-build=bonker-browser --allow-build=esbuild`.

## Run the Playwright tests you have

```sh
npx bonker test
```

It reads your `playwright.config.ts`, starts the same web servers and runs the same files. You change nothing, so you can try it on a branch and go back a minute later. To move over for good, import `test` and `expect` from `bonker-browser`.

**A failing locator says what it nearly matched**, so you don't have to open the page to find out:

```
TimeoutError: locator.click: Timeout 30000ms exceeded ahead of time, after 82ms. The page had no timer, request or animation left that could change it before then.
Call log:
  - waiting for getByRole('button', { name: 'Save changes' })

Nothing matches on http://localhost:3000/settings. 2 elements have the role button, none with that name.
Closest:
  - getByRole('button', { name: 'Save', exact: true })
```

That test had 30 seconds. Bonker stopped as soon as nothing was left that could bring the button: no timer, request, animation or open connection in the page, and nothing going in the test. Where it can't be sure, it waits. `--patient` always takes the full time.

We read a month of our own agents' logs before writing this part. They had waited 79 hours for tests, half of that on runs that failed, and half of the runs repeated the file that had just run. Four commands came out of it:

- **`bonker run record.mjs`** runs a script written for Playwright as it is, wherever it imports Playwright from.
- **`bonker test --only-changed`** runs the tests your change can touch. Edit the cart and it runs the tests that opened the cart, because Bonker remembers which source files each test's page loaded. That needs a server that sends every file on its own, as Vite does in development. Playwright's switch of the same name looks at the imports of the test files alone.
- **`bonker test --warm`** keeps your dev server up between runs. It goes away after 10 minutes without a run or a visitor, or when the config or a dependency changes.
- **`bonker test --hold`** leaves the page of the first failed test open. `bonker look`, `click` and `shot` then work on it, right where the test stopped.
- **`bonker flaky tests/cart.spec.ts:41`** runs one test alone, on a slowed machine and next to the rest of its file, and says which of the three breaks it.

A trace opens in Playwright's own viewer, and `bonker trace test-results/cart/trace.zip` prints it as text: what the test did, what the page showed and where it stopped. `--reporter html` writes a report you can open or upload as one folder.

## Give it to an agent

An agent types commands. The browser stays open between them, and each answer is short text it can read.

```console
$ bonker open localhost:3000/checkout
title: Checkout

- main:
  - heading "Your order" [level=1]
  - text: Sketchbook $12 Name
  - textbox "Name" [ref=e1]
  - button "Place order" [ref=e2]

$ bonker fill Name Alex
$ bonker click "Place order"
clicked button "Place order"

- main:
  ...
  - status: Paid by Alex

$ bonker expect "Paid by Alex"
yes: "Paid by Alex" is on the page

$ bonker save tests/checkout.spec.ts
```

- **Every action reports back.** The answer holds what changed on the page, console errors and failed requests, so the agent doesn't have to ask.
- **`bonker save` turns the session into a test.** The next run needs no agent.
- **`bonker proof before` and `bonker proof after`** take the same pictures around a change, at each width, and put them side by side with the share of pixels that moved.
- **`bonker shot` waits** until motion has ended and images are in. `bonker open` waits for a server that is still starting.
- **`bonker open --attach http://127.0.0.1:9222`** opens a tab in a Chromium you already have open, with its logins. Closing takes only that tab.
- **A command starts in about a millisecond** on Linux and macOS, because a small C program passes it to the open browser. On Windows Node does that, in 40.
- **Agents that work side by side** each get their own browser. It closes itself after 20 quiet minutes.

`bonker help` lists the rest: tabs, dialogs, uploads, dragging, dark mode, phones, saved logins. For an agent without a shell, add the MCP server:

```json
{ "mcpServers": { "bonker": { "command": "npx", "args": ["bonker", "mcp"] } } }
```

## Measure and film motion

A normal recording shows what your machine managed that second. Bonker takes over the page's clock, so it draws every frame at its exact time, however long that takes.

```console
$ bonker track ".sheet" --do "click Open" --for 600
.sheet, 37 frames at 60 fps
  y 620px to 200px, 400 ms, cubic-bezier(0.22, 1, 0.36, 1)

$ bonker film sheet.mp4 --for 3s --at "500 click Open"
```

`track` names the curve, or the spring with its stiffness and damping, even when a script does the moving. In a test, `page.track()` returns every frame, so you can fail a build when an easing changes.

![Worst error of each recording, in pixels](assets/motion.svg)

The box in this test travels 600px in 400 ms, and its exact position is known at every moment. Playwright's video runs at 25 frames a second unless you ask for more, so it holds about ten positions of that move. At 60 it comes within 2px in Chromium, and WebKit still drops frames. You can match `track` with a script of your own inside the page. Here it is one command, and it names the curve.

![How far off a film at 60 frames a second is, in five tools, the worst of ten](assets/films.svg)

Five tools filmed that box ten times each on GitHub's machines. Bonker's film was 0.09px off every time. agent-browser did as well in five of its ten, and was 36 to 51px off in the other five. The rest record what the screen shows as it goes, and end up about 2px off. [How it was measured](bench/README.md#films).

One thing it can't tell you is whether your visitor's laptop drops frames. It shows the design, drawn perfectly.

## How fast is it?

<!-- bench/report.mjs writes everything between these two lines -->

![The same 24 tests in 10 tools, with 1 and with 4 workers](assets/tools.svg)

Playwright's TodoMVC example, written for each tool the way that tool wants it, in the same Chromium. Bonker takes 2.49 s with one worker, where the next one, Flashwright, needs 4.57 s. It takes 3.51 s with four, where the next one, Flashwright, needs 5.17 s.

![The same test files in Playwright, Flashwright and Bonker](assets/suites.svg)

These are Playwright test files, and all three tools run them without a change. Each bar is drawn as a share of Playwright's time. Over all 20 rows Bonker is 2.4× as fast as Playwright, and Flashwright 2.1×. Bonker is first in 17 of them. Flashwright wins "SVGOMG, Playwright's example suite" with 1 worker, "A shop with a login and a slow API" with 1 worker and "Taking a screenshot" with 1 worker.

That was Chromium. In WebKit Bonker is 2.5× as fast as Playwright, and in Firefox 1.7×. Flashwright leads in both, with 2.6× and 1.8×.

The suites come from the benchmark of [Flashwright](https://github.com/xcodebeast/flashwright), so nobody can say we picked tests we are good at. They ran on GitHub's machines, 15 times each. [Every row, and how to run it yourself](docs/BENCHMARKS.md).

### What an agent does

![Time for a whole job on both tools](assets/jobs.svg)

These ran on our own machine. Both tools had the same browser build and took turns, 10 rounds each. A job runs [the same script](bench/flows.mjs) in both: it starts Node, opens the browser, does its work, saves the pictures and quits.

- **Six commands an agent types: 0.4 s against 3.3 s, 87% less.** Open, fill, click, check, picture, close, [each its own process](bench/steps.mjs), next to `playwright cli`. The agent has 613 characters to read, where Playwright gives it 1,733. Vercel's [agent-browser](https://github.com/vercel-labs/agent-browser) needs seven commands and 0.45 s, where Bonker takes 0.41 s, and prints 211 characters. With a second between commands, the way an agent works, it's 0.26 s for Bonker and 0.42 s for agent-browser. It has no test runner.
- **As a script, the checkout takes 57% less time in Chromium and 47% less in WebKit.** Fill, click, check, one picture.
- **Ten clicks with ten pictures take 41% less time in Chromium and 29% less in WebKit.** Most of what is left is the browser packing 2560 x 1440 PNGs.
- **In Chromium the checkout uses 52% less CPU and 33% less memory.** WebKit needs 24% less memory. Its ten-click job costs 7% less CPU than Playwright's.
- **12 broken tests: 1.1 s against 91.8 s, 99% less.** The [usual mistakes](bench/mistakes/mistakes.spec.ts), such as a button that got another label, with the timeouts a new project starts with. Bonker stops once the page has nothing left that could help.
- **A design system's own suite, 700 tests: 8 min 11 s against 8 min 55 s, 8% less.** Its files import `@playwright/test`, and not one line changed. Both tools ran at the same moment with the same share of the processor, three times. Two tests are out of date and fail in both. On top of those, Bonker failed 1, 0 and 1, and Playwright 1, 4 and 3.
- **Our own parity file, 58 tests: 3.7 s against 7.8 s, 53% less.** Chromium and WebKit, two workers each. You can [run this one yourself](bench/README.md#real-test-suites).

[How it was measured](bench/README.md), with every raw row beside it.

<!-- /bench -->

## Does it fail at random?

A test that fails now and then is worse than a slow one, so we count.

- **2,151 real tests, not one line changed: 2 failed on Bonker, 6 on Playwright.** A design system's own suite, in Chromium and WebKit, one tool after the other on the same busy machine.
- **A listener that a test sets up without `await` is there before the next click: 1,950 of 1,950 times.** Playwright let the click or the key win 30 times. Both ran on two processors, like a small CI machine.
- **Overloaded on purpose, 14 of 3,915 of our own tests failed.** That is twice as many tests at once as there are cores. They ran out of time, or they test what Playwright does.

[What failed and why](bench/README.md#does-it-fail-at-random).

## Why is it fast?

![Where the time goes in one test, in Playwright, Flashwright and Bonker](assets/where.svg)

An average of 24 TodoMVC tests in the whole Chrome, one after the other. `node bench/suites/where.mjs` [measures it](bench/suites/where.mjs).

- **The page does the waiting.** A click or a check is one message. The page looks on every frame and answers when the element is there, still and uncovered. Asking from outside costs a trip for every look.
- **It waits for work, never for a length of time.** Bonker keeps a list of what the page has set for itself: timers, requests, frames, messages. An empty list means there is nothing to wait for, and a click takes 1 ms.
- **A check that can't pass any more fails in about 0.1 s.** Both the page and your test have to be out of things to do. Then more time can't help.
- **The browser keeps its process and the site's compiled scripts between tests, and the next page is ready before a test asks for it.** In a suite of some size two contexts take turns, and one is cleared while the other works. What can't be cleared for certain is thrown away.
- **The browser starts while your test file is still loading.** After a failed test the next worker is already there.
- **Names are ruled out before they are worked out.** Finding one row by its name among 8,500 elements takes 7 ms.
- **A picture that is only compared is packed for speed.** One that you keep is packed small.

Most of these had a wrong version first. [Decisions](docs/DECISIONS.md) says what broke and which number settled it.

## Where it differs from Playwright

Your tests can notice these:

| | Playwright | Bonker | To get Playwright's way |
| --- | --- | --- | --- |
| Context per test | A new one | A cleared one, with a new tab | `use: { isolation: 'strict' }` |
| A click on something that slides in with a CSS transition | Watches until it stands still | Takes the movement to its end and clicks there | `use: { waitForAnimations: true }` |
| A check that can't pass | Waits for the whole timeout | Fails when nothing is left to wait for | `--patient` |
| A check that passes, such as `toBeVisible` | Looks again after 100, 250 and 500 ms | Passes in the frame it becomes true | Not possible |
| Order with several workers | As in the files | The longest test goes first | `--workers 1` |
| A page that a test routes, Chromium | Turns the browser's cache off | Keeps it for everything else. A request the route matches reaches the route and then the server | Not possible |

The first three don't apply in a window you can see, or in a browser Bonker didn't start.

A test that reads a fade right behind such a check can read its beginning, where Playwright arrives after its end. Check for the end instead, with `expect.poll` for example.

Anything else is a bug, and [we want to hear about it](https://github.com/andreaskruszakin/Bonker/issues/new/choose).

## What it doesn't do

Keep Playwright for these:

- UI mode, picking a locator by pointing at the page, and `page.screencast`.
- The `signal` option, which stops a single call from outside.
- `connect()` to a Playwright server. Profile folders and `launchServer` work in Chromium only.
- A Firefox you installed yourself. Bonker needs the build Playwright downloads.
- WebKit on a Mac where nobody is signed in to the screen. It also can't write WebP pictures there.

Bonker has 799 of Playwright 1.66's 850 methods. [The whole list of what is missing](docs/PLAYWRIGHT.md) comes from Playwright's own type files, and a test fails when it stops being true. Using something on it throws an error that names it.

Only point it at pages you trust. A page can run scripts and reach whatever the machine can reach.

## How it is built

```mermaid
flowchart LR
  subgraph In["What you use"]
    CLI["bonker open, click, proof, film"]
    MCP["bonker mcp<br/>10 tools"]
    TEST["bonker test<br/>your Playwright files"]
  end

  subgraph Bonker["Bonker, one TypeScript package"]
    API["The Playwright API<br/>Page, Locator, expect"]
    MOTION["Motion<br/>track and film"]
    ENGINE["Engine<br/>one private pipe, no port"]
    API --> ENGINE
    MOTION --> ENGINE
  end

  subgraph Browser["A real browser"]
    CR["Chromium"]
    WK["WebKit, Safari's engine"]
    FF["Firefox"]
    IN["Bonker's in-page code<br/>finds, waits, checks"]
  end

  CLI & MCP & TEST --> API
  CLI & MCP & TEST --> MOTION
  ENGINE --> CR & WK & FF
  CR & WK & FF --- IN
```

| Folder | What it holds |
| --- | --- |
| [`src/engine/`](src/engine) | The pipe to the browser and the three protocols |
| [`src/page/`](src/page) | The code that runs inside the page: finding, waiting, names, the clock |
| [`src/api/`](src/api) | `Page`, `Locator`, `expect` and the rest, with Playwright's names |
| [`src/runner/`](src/runner) | `bonker test`: config, fixtures, workers, reporters |
| [`src/agent/`](src/agent), [`starter/`](starter) | The shell commands, the browser that stays open between them, MCP |
| [`src/media/`](src/media), [`src/trace/`](src/trace) | Pictures, films, easing curves, traces |
| [`bench/`](bench) | Every benchmark on this page, its raw rows and the charts |
| [`tests/`](tests) | Bonker's own suite. A `*parity.spec.ts` runs on Playwright too |

## Build it yourself

Node 22.15 or newer, pnpm, and FFmpeg for the films.

```sh
pnpm install
pnpm exec playwright install chromium webkit firefox
pnpm build
pnpm test
```

CI runs [every `*parity.spec.ts`](tests/api) on both Bonker and Playwright, more than 120 tests in three engines, so "the same behaviour" stays true. Bonker's own suite runs there on Linux, macOS and Windows.

[Contributing](CONTRIBUTING.md) | [Getting help](SUPPORT.md) | [Security](SECURITY.md) | [Code of conduct](CODE_OF_CONDUCT.md) | [Behaviour spec](openspec/specs/bonker/spec.md) | [Changelog](docs/CHANGELOG.md)

## License

[Apache License 2.0](LICENSE), like Playwright. Versions up to 0.3 are under the MIT license. Bonker is not affiliated with Microsoft.

Version 0.1 was a Python driver for WebKit alone. It is still at the tag [`v0.1.0`](https://github.com/andreaskruszakin/Bonker/tree/v0.1.0). Inspired by Daniel White's [Native Kit](https://github.com/danielwh2/native-kit). The API and the browser builds are the work of the [Playwright](https://github.com/microsoft/playwright) team.
