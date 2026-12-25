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

Bonker uses the Chromium, WebKit and Firefox builds that `npx playwright install` puts on the machine. They are
patched, tested builds, and most people who try Bonker already have them.

## Firefox speaks Juggler, 26 December 2026

Playwright's Firefox build has Juggler compiled in, and Playwright itself drives Firefox that way. It uses
the same two descriptors and the same zero-terminated JSON as our other engines, so `src/engine/firefox.ts`
meets `driver.ts` without a second transport. The cost is that Bonker can't drive the Firefox a person
installed themselves, because that one has no Juggler inside.
