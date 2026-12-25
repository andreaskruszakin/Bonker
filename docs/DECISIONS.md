# Decisions

## One TypeScript package, 25 December 2026

Version 0.1 was a Python program that drove one WebKit build on Linux. It took quick pictures, but it
could not press a key, run a test file or open Chromium, so everyone who tried it kept Playwright
next to it. Version 0.2 is a new package. The old driver is under the tag
[`v0.1.0`](https://github.com/andreaskruszakin/Bonker/tree/v0.1.0).

## Playwright's names, so existing tests run as they are

People have years of test files. A new API, however good, asks them to rewrite those first. Bonker
answers to `@playwright/test`, and `bonker test` points that import at itself while a file loads. The
project's files stay as they are. `tests/api/parity.spec.ts` runs on both tools to keep that honest.

## A private pipe

Bonker writes to the browser's own pipe from your process. No port opens, so nothing else on the
machine can reach the browser. The browser goes away with the process that started it.

## Wait inside the page

A locator, an assertion or a click sends one message. The page looks for the element on each frame
and answers once it is there, still and uncovered. Polling from outside would add a round trip per look.

Waiting less than Playwright broke real tests, so these rules hold:

- `goto` waits for the scripts and requests that are running when the page loads, for at most 150 ms.
- The first click or key on a new page waits until the page has stopped building itself: two frames
  in a row without a new element, and a main thread that answers. At most 500 ms.
- After a click or a key, the next look at the page waits for one drawn frame. Ten key presses in a
  row wait once.
- An assertion that had to wait answers after a drawn frame, so the next line sees what a person would.

## Motion gets its own clock

A recording made in real time shows what the machine managed that second. `track` and `film` take the
page's clock instead: timers, animation frames, CSS transitions and videos move only when Bonker says
so. Each frame is exact, and it can take as long as it needs to draw. The clock only listens until a
measurement starts, so a page runs on the browser's timers the rest of the time.

The cost: a film says what the design does, and cannot show a frame your visitor's laptop dropped.
Smooth scrolling stays on the browser's clock.

## Longest test first

Six workers that take files in order often leave one of them alone with the slowest file at the end.
Bonker remembers how long each test took and starts the long ones first. With one worker the order in
the files holds, because a suite may count on it.

## No browser download of its own

Bonker uses the Chromium and WebKit builds that `npx playwright install` puts on the machine. They are
patched, tested builds, and most people who try Bonker already have them.

## Nothing outlives the command that started it

Agents get killed halfway, and a browser or a dev server left behind holds memory and a port until
someone finds it. A program can clean up after Ctrl+C, but not after `kill -9`, so something else has to
notice that it is gone.

- On Linux and macOS a small shell reads from a pipe that only Bonker holds. When Bonker goes, the pipe
  closes and the shell ends the web server's process group. A browser gets one only when it has said
  nothing for a second: a running browser sees its own pipe close and leaves by itself.
- Windows ends a direct child with its parent, but not that child's children, and `npm run dev` is always
  a child of a shell. So there a second Node sits between Bonker and the web server.
- `tests/api/stop.spec.ts` reads the system's own process list to check it, on all three systems.
