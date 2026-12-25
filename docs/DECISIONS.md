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

- `goto` waits for the scripts and requests that are running when the page loads, then gives the page
  20 turns to run them. A turn is one message the page posts to itself. At most 300 ms.
- The first click, key or read of one element on a new page waits until the page has stopped building
  itself: 30 turns in a row changed no element, and nothing changed in the last 20 ms either. At most a
  second. Playwright asks again every so often and arrives late by itself. Bonker is told the moment an
  element appears, which can be before the app has filled it in. `count`, `isVisible` and
  `page.evaluate` still answer at once.
- Turns count work, so a slow machine has no more to wait for than a fast one. Two earlier rules got
  this wrong. One judged by the clock, and a busy machine always waited the full second. The other
  waited for two painted frames, which cost WebKit 100 ms on every page. A page that adds one piece per
  painted frame can still be read too early when its frames are more than 20 ms apart.
- After a click or a key, the next look at the page waits for one drawn frame. Ten key presses in a
  row wait once.
- An assertion that had to wait answers after a drawn frame, so the next line sees what a person would.

## Stop when nothing can change any more

Most failed runs we looked at were a wrong name for something that was on the page all along, and each
one waited 30 seconds to say so. When nobody chose a timeout, a wait now ends once the page has been
still for 5 seconds: no change to an element, no request, no running animation, no `aria-busy`. The
error names what comes closest. A timer longer than 5 seconds that shows nothing meanwhile is the case
this gets wrong, so a timeout in the test or the config is always kept in full, and `--patient` turns
the early stop off.

## Warm servers go away by themselves

Starting the dev server was the longest part of a run with one test in it. `--warm` leaves it up, in a
small process of its own that counts the quiet time and stops it after 10 minutes. It starts over when
the config, `package.json`, the lockfile or an `.env` file changes. A command with `build` in it is
never kept, because its output would be old. It's a switch and not the default, since a server that
outlives its command surprises people.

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
