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

- `goto` returns when the page has loaded. A call that reads once and has no way to try again, such as `count` or
  `page.evaluate`, first gives the page 20 turns to run the scripts that came with it, at most 300 ms. A turn is one
  message the page posts to itself.
- The first click, key or read of one element on a new page waits until the page has stopped building
  itself: 30 turns in a row changed no element, and nothing changed in the last 20 ms either. At most a
  second. Playwright asks again every so often and arrives late by itself. Bonker is told the moment an
  element appears, which can be before the app has filled it in.
- A page that has set nothing for itself, no timer, frame, request, idle work or message, has nothing to wait for, so
  both of these waits fall away. `src/page/work.ts` runs before the page's own scripts and keeps the list. That took
  a click on a page at rest from 33 ms to 1 in Chromium and WebKit, and from 52 to 4 in Firefox.
- Our code runs beside the page's, in the same world, where Playwright has a world of its own for most of what it does. That
  is quicker, and it means a page can put its own function in the place of one we use. So `src/page/work.ts` also keeps the
  browser's own names and the methods a test acts through, and `ask` calls those. React is why it matters: it has its own
  `value` on every field, and a date set through that is no news to it. New code that has an element do something goes
  through `ask`, and a new global name goes in `src/page/names.ts`.
- Turns count work, so a slow machine has no more to wait for than a fast one. Two earlier rules got
  this wrong. One judged by the clock, and a busy machine always waited the full second. The other
  waited for two painted frames, which cost WebKit 100 ms on every page. A page that adds one piece per
  painted frame can still be read too early when its frames are more than 20 ms apart.
- The first press into a frame waits until the page and the frame have been painted and two frames in a row
  came less than 40 ms apart, at most a second. A frame from another site runs in a process of its own, and until then
  Chromium can drop a click that lands in it: without this rule we lost 34 to 69 of every 100, and with it none of 1,800.
  What goes to the page around the frame doesn't wait. None of 1,500 clicks and keys got lost there. A press by
  coordinates always waits, because nobody has looked where it lands, and so does a browser with a window or one
  somebody else started.
- After a click or a key, the next read happens inside the page's next frame, once the page's own frame
  callbacks have run and before the frame is painted. When no frame comes within 20 ms it reads anyway.
  Ten key presses in a row wait once. Waiting for a finished frame was too late: two of our tests read
  a short animation right after the click, and WebKit missed it in 27% of the runs.
- That look, and the next action on an element, first let the page take 20 turns, half a second at most. React applies a
  slow change in slices, and our one message fell between two of them: a test that filtered a list and pressed
  the arrow got the old list in 13 of 24 runs on a development server. Playwright passed because it sends more
  messages and arrives later. An idle page takes 20 turns in well under a millisecond. The limit was 100 ms at
  first. With an eighth of a processor each, half of our own runs reached it in WebKit and read the old list.
- Tab, and the key after a Tab, wait a frame when the focus is on nothing or on something hidden. A dialog's
  focus trap has a hidden guard past its last field, and puts the focus back a frame after Tab got there. Bonker
  sent the next Tab a millisecond later, and the focus walked out of the dialog in 42 of 90 runs on a busy
  machine. Playwright takes a few milliseconds per key, so it fell into the same gap in 11 of 280. We tried a
  frame after every key first. A test with 230 arrow presses ran out of its 30 seconds.
- Enter and Space wait until the page has answered the keys before them (`Page.answered`). A long menu draws only
  the rows in view, so 25 arrows leave it highlighting a row that isn't on the page yet, and an Enter in the same
  frame runs nothing. With a busy processor that test failed 18 times in 24 here and 11 times in 24 in Playwright.
  It now fails in none. The arrows themselves still go out back to back, because a frame after every key made a
  test with 230 of them time out.
- An assertion looks at once and keeps looking, so it catches a state that lasts a few frames.
- What the test asked for a line ago has begun before the next click, key or answer goes out, even when the test
  didn't `await` it. A look that waits for the page's next frame can be overtaken otherwise, and suites do this on
  purpose: they start to listen and then click. It costs a message only when something is still open, and gives up
  after 3 seconds, because a page can be stuck in a script that a held request is keeping back.
- A page that has a `ResizeObserver` or an `IntersectionObserver` gets one more frame before a click. It hears of a new
  size at the end of a frame and may move things then, after our look at that frame. Pages without either pay nothing.
- A mouse that moves with a button held waits for nothing. We gave the page a frame after the first and the last move,
  so that it could take the drag in. A page measures how fast the pointer was when it let go, and those frames read as
  a pause. Playwright's drags do without, so whatever passes there has no need of it.
- A page that spends all its time drawing gets no turns. Bonker lets a page take 20 of them before it looks, because React
  renders in slices. With 40 ms per frame there is one turn per frame, and 20 took 0.8 s. After five such frames in a
  row the wait ends. WebKit gives such a page no timers either, so there our own timers also count its frames.
- The wait on a new page belongs before the mouse moves. Between the move and the press the page can measure it.
- Chromium holds a page's timers and messages back after every click and key until a frame is on the screen
  (`DeferRendererTasksAfterInput`). That helps a person who is watching and cost each click 16 ms, so the browsers
  Bonker starts have it off.
- WebKit reports "Load failed" in the old page when a test moves on while a script still loads. That
  is the test leaving, so it is no page error.

## An agent's command does nothing twice, 26 December 2026

An agent types a command, reads the answer and thinks for a few seconds. `playwright cli` needs 540 ms per
command. Bonker's took 170, and half of that was waste, which we only saw once we timed Vercel's
`agent-browser`, a compiled program that needs 60. Now it is 80.

- The command that is typed loads two small files and sends one line. The heavy part of the package loads
  in the background process that holds the browser. Keep it that way: an import at the top of `src/cli.ts` is
  paid for on every command.
- That process gets ready for the next command while the agent thinks (`Session.ready`). It does the waiting
  a new page needs before its first click.
- It also keeps note of when the page last changed (`Engine.watch`). A picture used to watch each page for
  100 ms to be sure that it was still, and so did the answer to `open`. Now only a page that moved a moment
  ago is watched. A script that moves something changes its style, and that counts as a change.
- For the same reason a wrong name fails at once. The agent has been thinking for seconds, so what isn't there by
  now isn't coming. `bonker expect` and `bonker wait` still look for their full time, because a wrong "no" from
  them would read as a fault in the app.

## A small C program sends the commands, 26 December 2026

After that, half of every command was Node starting: 40 ms of the 80. `agent-browser` is written in Rust and has no
such cost, so we asked whether Bonker should be too. It shouldn't. The browser and all the work sit in a process
that is already running, and a command only passes on what was typed and prints the answer. That small part is now
`starter/bonker.c`, and it needs 1 ms. Everything else stays TypeScript, where it can share its code with the
test runner and with your tests.

- It knows no commands. It sends the words, the folder and a count, each ending in a zero byte, and the session
  reads them. So a new command never touches the C file. `src/agent/remote.ts` says the same thing in TypeScript,
  and a test in `tests/api/shell.spec.ts` checks that both reach the same page and answer alike.
- The answer ends with a zero byte too. Until 0.4.1 the end was the session hanging up, and about one time in 100
  macOS never told the program that it had.
- What isn't for an open page, such as `bonker test`, it hands to Node with the same words.
- The four programs, for Linux and macOS on both kinds of processor, are in the package and take 150 KB together. The
  install step in `scripts/install.mjs` puts the right one in place and downloads nothing. pnpm and
  `npm --ignore-scripts` skip that step. Then Node starts the commands as before, and `bonker doctor` says so.
- Windows starts every command through a `.cmd` file and Node. The program would need Windows' own pipes and a
  second way to start a process, for a system where few agents work today.
- `open` starts the browser before it has loaded the rest of Bonker (`startAhead` in `src/engine/launch.ts`),
  because Chromium needs about as long to come up as our code does to load. Node's `http`, `https` and `tls` load when
  something uses them (`src/api/builtin.ts`). They took 20 ms of every start, in test workers too.

## Stop when nothing can change any more

Most failed runs we looked at were a wrong name for something that was on the page all along, and each
one waited 30 seconds to say so. Two rules end such a wait early. `--patient` turns both off.

**Nothing can change.** A check fails within about a tenth of a second when nothing is left that could make it pass. That
holds for a timeout you typed too, because more time could not have helped. Until 0.4 a typed timeout always ran its
full length, and a test that expects a failure paid for it every time. Bonker asks both sides and believes neither
after one look:

- The page has no timer that is due before the limit, no animation, frame, idle work, request, loading font or
  picture. It has opened nothing that reaches it from outside: no socket, event stream, worker or channel to other tabs. It hasn't asked its database, the clipboard or the crypto functions for anything in the last 30
  seconds, because nothing tells when those answer (`Work.shut`).
- Every iframe is asked the same, because a frame of the same site can change the page around it at any time and the other
  way round. One from another site can't be asked from inside the page, so there the wait gets its full time. The page
  says how many windows it asked, and when Bonker knows of more, one sits where nobody can look (`Page._alone`).
- The test has nothing going. `src/engine/alone.ts` takes Node's own list of what keeps the program alive and subtracts
  what is Bonker's. A timer of yours, a request to an API, a server that is about to answer or a second locator
  that is being waited for all keep the full time.
- Both looks are taken again after two frames and at least 50 ms, and anything that happened in between starts them over.

What this can't see is a page that something changes without a trace in either list, such as a timer you called
`unref()` on, or a debugger from outside. It is only used in a browser without a window that Bonker started itself, with one
tab open. A `blob:` frame in a page without an address isn't asked either: Chromium 161 crashes when such a frame looks at
the page around it, with or without Bonker. `tests/api/early.spec.ts` brings what a test waits for late in 41 different ways, and fails when Bonker gives up on one.

**Nothing seems to change.** When the first rule can't be sure, because of an open socket or a second tab, and nobody
chose a timeout, a wait ends once the page has been still for 5 seconds: no change to an element, no request, no running
animation, no `aria-busy`. A timer longer than 5 seconds that shows nothing meanwhile is the case this gets
wrong, so here a timeout in the test or the config is kept in full.

- An open WebSocket or event stream means that the server can still push something, so the wait gets its full
  time. The one a development server keeps for reloading doesn't count (`reloads` in `src/api/page.ts`). Without
  that, no page on Vite or Next would ever be still.
- Changes inside web components count. The page's own observer doesn't hear them, and nothing announces a new
  component, so `Changes.widen` looks for them before a wait ends.
- A style written to the root element doesn't count. Our design system shifts a theme colour there twice a second,
  and because of it no wait on that site ever ended early.

## Chromium passes a cleared context on, 26 December 2026

A new context means a new process in Chromium, and that one compiles the site's scripts again. On an app of any size that is
most of what a test costs. So two contexts take turns: while a test runs in one, the other is
cleared for the next test.

The second one starts cold too, and that has to be earned back at 5 to 11 ms per test. We timed both ways on five test
suites, and it pays from about 12 tests per worker. The runner knows how many each worker will get, so a worker with fewer keeps
one context and clears it between two tests (`expectTests` in `src/runner/fixtures.ts`).

A whole Chrome on Windows is the exception. We timed 2,304 hand-overs on GitHub's machines there, with four browsers at work on each. The 576 that
were the first in their browser took 591 ms in the middle and 2,170 at worst, nearly all of it in `Network.clearBrowserCache`. A usual one took 167 ms.
So two contexts always take turns there, and the slow one happens while a test runs (`clearsSlowly`). A browser that needs more than two seconds is
not asked again (`Browser._slowToPass`).

The page of the next test is opened before that test starts. It stays out of `context.pages()` until the test asks for a
page, and only then the `page` event goes out. `tests/api/context.parity.spec.ts` holds that against Playwright.

The next test gets a new `context` object and a new tab. Routes, scripts, bindings and settings belong to the old object
and end with it. Cookies, storage, databases, caches and service workers are cleared, and the browser is asked
whether that worked. Permissions, a login the site asked for, a second tab, a dialog that is still open, a page stuck in a loop: whatever
can't be undone for certain ends the context with its test, and the next one starts from nothing. So
does a clearing that takes more than 2 seconds. `tests/api/renewed.spec.ts` leaves 18 kinds of mess
and looks for them in the four tests behind each.

`isolation: 'strict'` in the config's `use` gives every test a new context, as Playwright does. Flashwright did this
first, and we took the name of its option so that a config fits both.

## WebKit and Firefox pass a context on too, 27 December 2026

Up to 0.4.7 every test there got a new context. A new tab is a new process, about 0.1 s in WebKit and 0.3 s in Firefox,
and that was most of what a small test cost. Flashwright was ahead in both for that reason.

Neither browser has a command that clears a site, as Chromium does. So the last page of a test goes back to each site it
visited, where a route answers with an empty page, and has the site delete what it kept (`forget` in `src/page/keep.ts`, `Page._goBack`).
Then that page opens the next test's tab with `window.open`, which puts the new tab in the process that is already running
(`clearsByPage` in `src/engine/driver.ts`). Cookies and the cache go through the browser.

Things we got wrong first, each of them a test in `tests/api/renewed.spec.ts` or `tests/api/early.spec.ts` now:

- **A beacon outlives its page.** So does a `fetch` with `keepalive`. The answer can bring a cookie half a second later, in the middle of
  another test. WebKit says such a request was cancelled when its page goes, and sends it all the same. A context with one of those
  in the air ends with its test (`Page._outlived`). Of the requests we tried, plain fetches, XHRs and pictures are really cut off, and Chromium
  drops the cookie of a late answer by itself.
- **A site inside another one can't be reached.** A page from the outside gets a different store than the same site in an iframe. Such a
  context isn't passed on.
- **`Playwright.clearMemoryCache` takes 3 seconds to answer** in WebKit while a process is on its way out. The browser does things in the order it gets
  them, so Bonker sends it and doesn't wait.
- **A question nobody answered kept a failing check alive.** A leftover timer of 500 ms and one open command made Bonker believe that something could still
  happen, so checks that fail took their whole timeout.
- **One page that hung ended the passing on for a whole worker.** Now it takes two in a row, because here it may be the page that is slow.

In a worker with fewer than 12 tests one context goes from test to test, and above that two take turns, as in Chromium. Firefox always keeps to one,
because it hands out input from the process that closes the page before.

## A click takes a transition to its end, 26 December 2026

A menu that slides in for 300 ms costs every test that clicks in it 300 ms, and a suite has hundreds of those. Playwright's
advice is to turn animations off in the app. That needs a change to the app, and it hides a transition that ends in the wrong place.

So a click on something that is on its way in finishes the movement with the browser's own `Animation.finish()`, lets the page answer
`transitionend`, and presses where the element now is (`arrive` in `src/page/engine.ts`). Only what carries the element
is finished. The rest of the page keeps moving.

It has to be sure that the end of the movement is the end of the matter, so it watches like Playwright does when:

- the movement has a stop on the way, repeats, or follows the scroll position. A message that slides in, waits and slides out again
  can be one animation, and at its end the button is gone.
- it has more than a second to go.
- the page has a timer, a request or a frame of its own that is due before it ends. Such a page may be
  counting on the time the movement takes. A scroll doesn't count here. A panel that slides in changes how far the box
  around it can scroll, and Chromium reports that as a scroll in every frame, so SVGOMG's settings cost 330 ms a click.
- somebody is watching: a window, a video, a browser Bonker didn't start.

`waitForAnimations: true` in the config's `use` turns it off, and so does `--patient`. The switch has the name Flashwright gave
it, so a config fits both. Flashwright clicks where the element is at that moment, and its README warns about apps that
ignore input while they move. Here the movement is over by then. `tests/api/arrive.spec.ts` holds each of these cases.

## The whole Chrome is tested too, 26 December 2026

Our own tests ran in the headless shell, the small Chromium that Playwright starts by default. In a race with nine other tools,
all in the whole Chrome, Flashwright beat us, 4.5 s against 5.7. The cause was four things that only the whole Chrome does:

- It has a page of its own behind the address bar. Bonker took that for something the test had opened, and so it never
  passed a context on. Such pages are left alone now.
- The first empty page of a tab can be there before our scripts are. Without them Bonker can't tell that a page
  is at rest, and each click took 33 ms instead of 1. They now run in that page when they missed it, in WebKit as well.
- It asks for `/favicon.ico` by itself. Playwright doesn't show that request, and neither do we now.
- Its window has a frame, also when nobody sees it.

`bonker.config.ts` has a project `whole-chrome` for the tests that touch any of this, and CI runs it on all three systems.
Bonker also turns off what Chrome asks Google for as it starts: the time, a search page and a list of accounts.

## The next worker is made before it is needed

A failed test ends its worker, so that nothing it broke reaches the test after it. Starting the next one took longer than
most tests. Now Bonker makes a spare as soon as one test has failed, and a spare opens nothing until a test needs it: no
fixture of yours runs in one that isn't used. `--hold` makes none.

## `expect.poll` keeps Playwright's steps, 27 December 2026

We asked again every 10 to 100 ms, because finding out sooner looked like a free win. It isn't free. The function
is the test's own code, and it can count, click or send a request each time it is asked. A suite written for 100,
250, 500 and 1,000 ms counts on them without knowing. The waits that only look, such as `toBeVisible`, still answer
in the frame it happens, because nobody can see how often they looked.

## Pictures are compared by Playwright's rules

A saved picture that passes in one tool has to pass in the other. So a pixel counts as different by the same measure of
colour, and the smoothed edge of a letter doesn't count, by the same rule as `pixelmatch`. We compared 400
random pairs in both tools, and all 400 gave the same number. A picture that is only looked at is packed for speed, and one that is kept is
packed small, so saved files don't grow.

## Warm servers go away by themselves

Starting the dev server was the longest part of a run with one test in it. `--warm` leaves it up, in a
small process of its own that counts the quiet time and stops it after 10 minutes. Quiet means that no
run used it and nobody is connected to it. The first version counted only runs with `--warm`, and one
night it stopped a server halfway through a run that had reused it without the flag. It starts over
when the config, `package.json`, the lockfile or an `.env` file changes. A command with `build` in it is
never kept, because its output would be old. It's a switch and not the default, since a server that
outlives its command surprises people.

## A name is ruled out before it is worked out

Finding a row by its name used to work out the name of every row, on an admin page with 8,500 elements in 77 ms. Most rows can't
have it, because the words aren't in them. So the text is looked at first, and only what could match gets
its name worked out by the rules, which takes 7 ms. A name can also come from a label, an `aria-` attribute, a picture's `alt` or
a style sheet, so the shortcut only rules out what has none of those (`tests/api/names.spec.ts`).

The same page takes 96 ms to print as an outline for an agent, half of what it takes Playwright. The outline
is worked out inside the page from roles, names and states, as Playwright does it. The browsers' own accessibility
trees differ from one engine to the next, so an outline saved in one would fail in the other two.

## Motion gets its own clock

A recording made in real time shows what the machine managed that second. `track` and `film` take the
page's clock instead: timers, animation frames, CSS transitions and videos move only when Bonker says
so. Each frame is exact, and it can take as long as it needs to draw. The clock only listens until a
measurement starts, so a page runs on the browser's timers the rest of the time.

The cost: a film says what the design does, and cannot show a frame your visitor's laptop dropped.
Smooth scrolling stays on the browser's clock.

When a test takes the clock with `page.clock`, everything a page can read the time from goes with it, down to
`event.timeStamp`. A page subtracts one from the other, and with one of them left on the real time a press seems to
have lasted hours, or less than nothing.

## Longest test first

Six workers that take files in order often leave one of them alone with the slowest file at the end.
Bonker remembers how long each test took and starts the long ones first. With one worker the order in
the files holds, because a suite may count on it.

## Traces for the viewer people have

Bonker writes version 8 of Playwright's trace format, from Playwright 1.53. The viewer upgrades an
older version and refuses a newer one, so 8 opens in every viewer since then, and there is no viewer
of ours to learn. A trace costs nothing until one is asked for: the code loads with the first trace.
Only then are the methods of `Page`, `Locator` and the rest wrapped, once per worker.

The HTML report is a page of ours. Playwright's own needs Playwright installed to build it, and
people run Bonker without it.

## No browser download of its own

Bonker uses the Chromium, WebKit and Firefox builds that `npx playwright install` puts on the machine. They are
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

## Firefox speaks Juggler, 26 December 2026

Playwright's Firefox build has Juggler compiled in, and Playwright itself drives Firefox that way. It uses
the same two descriptors and the same zero-terminated JSON as our other engines, so `src/engine/firefox.ts`
meets `driver.ts` without a second transport. The cost is that Bonker can't drive the Firefox a person
installed themselves, because that one has no Juggler inside.

On a Mac this Firefox does nothing with End in a text field, and loses letters typed right after Shift+Home.
Playwright gets the same from it. Command with an arrow and Command+A work, so a test there uses those.

## The cache stays on while a test routes

Playwright turns the browser's cache off as soon as one route exists, and Bonker did the same. A second
visit then downloads everything again. With 60 scripts from a server that takes 25 ms to answer
(`bench/routing.mjs`, Chromium, median of 12 visits):

| Route | Playwright 1.63 | Bonker before | Bonker now |
| --- | --- | --- | --- |
| none | 89 ms | 72 ms | 50 ms |
| `**/api/**` | 395 ms | 417 ms | 50 ms |
| `**/*` | 454 ms | 333 ms | 99 ms |

A route still has to see every request it matches, and Chromium has two caches. The one on disk sits
behind interception, so a request answered from disk reaches the route first and can stay on. The page's
own memory sits in front: a script, stylesheet, picture or font found there is never asked for again.
So Bonker does three things:

- The browser gets patterns made from the routes, and stops only the requests that fit one. A pattern may
  cover more than the route, never less. A regular expression or a function becomes `*`.
- A script, stylesheet, picture or font that a route let through or answered reaches the page with
  `cache-control: no-store`, so it stays out of memory. `response.headers()` shows what the server sent.
  Calls the page makes itself are left alone, because they always ask and the page may read that header.
- Adding a route empties the memory, for files that were there before it.

The cache still goes off in two cases where a file could slip past: a page with its own routes in a
context that has had more than one page, since those can share memory, and after a routed file answered
with a redirect. In WebKit the cache is still off while a route exists.

## A browser somebody else started stays theirs

`connectOverCDP` and `bonker open --attach` join a Chromium that is already open. Closing the result hangs
up, and never ends the browser or a tab. A tab keeps its window size, its colours, its downloads folder and
its dialogs until a test acts on it, where Playwright sets those on every tab when it connects. The agent
commands open a tab of their own and close only that one. A tab that sleeps to save memory is left out
until it wakes up, so one of those can't hold up the rest.

That browser puts a frame from another site in a process of its own, which the Chromium Bonker starts for
tests does not. Each such frame then has its own connection, and Bonker sends every question about a frame
to the connection that holds it. A frame outside the window gets no drawing turns there, so waiting inside
one falls back to a 100 ms timer.

## Saved state comes from every site the test visited

`storageState` writes Playwright's file format, databases and private files included, so a login saved by
one tool opens in the other. Storage can only be read from a page on the same site, so Bonker opens a hidden
tab, answers its requests with an empty page and reads each site the test has been to. In a joined browser
it opens no tab of its own and reads the sites that are open.

## What is missing is a checked list

`scripts/compare-playwright.mjs` reads Playwright's type files and writes `docs/PLAYWRIGHT.md`. A test
fails when the list and the code disagree. Using something on the list throws one sentence that names it,
because an option that is ignored without a word turns a test into one that proves less than it says.

## A change to the app picks its tests, 26 December 2026

Playwright's `--only-changed` follows imports, and no browser test imports the app it opens. Change a
button and it runs nothing. Vite's development server sends every source file on its own, so the address a page
asks for names the file. Bonker writes down what each test's pages asked a local server for, in
`test-results/.loaded.json`, and reads it back on the next run. The addresses were there already, because the
engine reports every request.

A changed file belongs to an address when its path ends with it. In a repo with two apps that can pick the tests of
both. What it can't see: code a bundler has joined into one file, code that runs only on the
server, and a login that one test does for the others. The first two are named in the output. So this is for
the loop while you work, and the whole suite still runs before a merge.
