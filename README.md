<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/mark-dark.svg">
    <img src="assets/mark.svg" width="72" alt="">
  </picture>
  <br>
  Bonker
</h1>

<p align="center">
  <strong>A browser driver for AI agents and tests. It clicks through your app in Chromium and WebKit, runs your Playwright tests as they are, and films motion frame by frame.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-0.2.3-18191b?style=flat-square&labelColor=26282d" alt="Version 0.2.3">
  <img src="https://img.shields.io/badge/engines-Chromium%20and%20WebKit-18191b?style=flat-square&labelColor=26282d" alt="Chromium and WebKit">
  <img src="https://img.shields.io/badge/node-22.15%2B-18191b?style=flat-square&labelColor=26282d" alt="Node 22.15 or newer">
  <img src="https://img.shields.io/badge/MCP-10%20tools-18191b?style=flat-square&labelColor=26282d" alt="10 MCP tools">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-18191b?style=flat-square&labelColor=26282d" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#install">Install</a> |
  <a href="#run-the-playwright-tests-you-have">Run your tests</a> |
  <a href="#give-it-to-an-agent">For agents</a> |
  <a href="#measure-and-film-motion">Motion</a> |
  <a href="#how-fast-is-it">Benchmarks</a> |
  <a href="#what-it-doesnt-do">Limits</a>
</p>

<p align="center">
  <img src="assets/demo.gif" alt="Bonker fills in a checkout, takes the picture and compares its speed with Playwright">
</p>

## Install

```sh
npm install -D https://github.com/andreaskruszakin/Bonker/releases/download/v0.2.3/bonker-browser-0.2.3.tgz
npx playwright install chromium webkit
npx bonker doctor
```

The second line downloads the browsers. Skip it if you already use Playwright, because Bonker finds those. Films need FFmpeg.

## Run the Playwright tests you have

```sh
npx bonker test
```

It reads your `playwright.config.ts`, starts the same web servers and runs the same files. You change nothing, so you can try it on a branch and go back a minute later. To move over for good, import `test` and `expect` from `bonker-browser`.

**A failing locator says what it nearly matched**, so you don't have to open the page to find out:

```
TimeoutError: locator.click: Timeout 29639ms cut short after 5.1 s. The page had stopped changing and nothing was loading.
Call log:
  - waiting for getByRole('button', { name: 'Save changes' })

Nothing matches on http://localhost:3000/settings. 2 elements have the role button, none with that name.
Closest:
  - getByRole('button', { name: 'Save', exact: true })
```

That test had 30 seconds. Bonker stopped after 5, because the page had no request, spinner or animation left that could bring the button. A timeout you type yourself always gets its full time, and `--patient` turns the early stop off.

Four switches for the loop of running, reading and fixing:

- **`bonker test --warm`** keeps your dev server up between runs. It goes away after 10 quiet minutes, or when the config or a dependency changes.
- **`bonker test --hold`** leaves the page of the first failed test open. `bonker look`, `click` and `shot` then work on it, right where the test stopped.
- **`bonker flaky tests/cart.spec.ts:41`** runs one test alone, on a slowed machine and next to the rest of its file, and says which of the three breaks it.
- **`bonker open localhost:3000`** waits for a server that is still starting.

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
- **`bonker shot` waits** until motion has ended and images are in.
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

The box in this test travels 600px in 400 ms, and its exact position is known at every moment. Playwright's video runs at 25 frames a second, so it holds about ten positions of that move. You can match `track` with a script of your own inside the page. Here it is one command, and it names the curve.

One thing it can't tell you is whether your visitor's laptop drops frames. It shows the design, drawn perfectly.

## How fast is it?

<!-- bench/report.mjs writes everything between these two lines -->

![Time for a whole job on both tools](assets/jobs.svg)

Both tools run [the same script](bench/flows.mjs) in the same browser build, and took turns for 15 rounds. A job starts Node, opens the browser, does its work, saves the pictures and quits.

- **The checkout takes 39% less time in Chromium and 28% less in WebKit.** Fill, click, check, one picture.
- **Ten clicks with ten pictures take 17% less time in Chromium and 4% less in WebKit.** Most of that is the browser packing 2560 x 1440 PNGs, and WebKit leaves no room to hurry it.
- **In Chromium the checkout uses 49% less CPU and 35% less memory.** WebKit needs 22% less memory. Its ten-click job costs 15% more CPU than Playwright's.
- **A design system's own suite, 700 tests: 6 min 27 s against 8 min 40 s, 26% less.** Its files import `@playwright/test`, and not one line changed. Three runs each, all of them listed in `bench/suites.json`.
- **Our parity file, 54 tests: 7.2 s against 15.6 s, 54% less.** Two workers each. You can [run this one yourself](bench/README.md#real-test-suites).

[How it was measured](bench/README.md), with every raw row beside it.

<!-- /bench -->

## What it doesn't do

Keep Playwright for these:

- Firefox.
- The trace viewer, the HTML report and UI mode. Bonker prints to the terminal and writes JSON, JUnit and GitHub annotations.
- HAR files, faked WebSockets, and connecting to a browser that is already open.
- Custom selector engines and layout selectors such as `:near()`.
- Windows.
- Catching an animation right after a click in WebKit, when the machine is overloaded. One of our 700 tests does that. Bonker came too late 10 times in 150 and Playwright once in 90.
- WebKit on a Mac, for now. Linux runs all our tests in both engines, and CI repeats that on Ubuntu 24.04. On macOS the Chromium half passes, and nobody has run the WebKit half yet.

Only point it at pages you trust. A page can run scripts and reach whatever the machine can reach.

## Architecture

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
    IN["Bonker's in-page code<br/>finds, waits, checks"]
  end

  CLI & MCP & TEST --> API
  CLI & MCP & TEST --> MOTION
  ENGINE --> CR & WK
  CR & WK --- IN
```

The waiting happens inside the page. A click or an assertion is one message: the page looks on every frame and answers when the element is there, still and uncovered. That is most of the speed. [Decisions](docs/DECISIONS.md) has the rules and why each exists.

## Development

```sh
pnpm install
pnpm build
pnpm test
```

One [file of 27 tests](tests/api/parity.spec.ts) runs on both Bonker and Playwright in CI, so "the same behaviour" stays true.

[Behaviour spec](openspec/specs/bonker/spec.md) | [Changelog](docs/CHANGELOG.md) | [MIT license](LICENSE)

Version 0.1 was a Python driver for WebKit alone. It is still at the tag [`v0.1.0`](https://github.com/andreaskruszakin/Bonker/tree/v0.1.0). Inspired by Daniel White's [Native Kit](https://github.com/danielwh2/native-kit). The API and the browser builds are the work of the [Playwright](https://github.com/microsoft/playwright) team.
