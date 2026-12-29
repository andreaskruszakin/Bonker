# bonker Specification

## Purpose

Bonker opens a page in Chromium, WebKit or Firefox, acts on it the way a person does, and proves what happened,
for an agent typing commands and for a suite of test files.

## Requirements

### Requirement: Playwright test files run unchanged

`bonker test` SHALL run test files that import `@playwright/test`, with the project's own Playwright config, without a change to either.

#### Scenario: A project written for Playwright

- **WHEN** a project has a `playwright.config.ts` and test files, and someone runs `bonker test`
- **THEN** Bonker finds the same tests, starts the same web servers and reports each test as passed, failed, skipped or flaky

#### Scenario: Something Bonker does not have

- **WHEN** a test calls a method Bonker does not support, such as `page.pickLocator`
- **THEN** that test fails with a message that names the method

#### Scenario: An option Bonker does not have

- **WHEN** a test passes an option Bonker does not support, such as `clientCertificates`
- **THEN** the call throws one sentence that names the option

#### Scenario: A setting in the config that nothing reads

- **WHEN** the config sets something Bonker does not support, such as `preserveOutput`
- **THEN** the run prints one line that names it, and the tests still run

#### Scenario: A method that goes missing

- **WHEN** a change removes a method or an option that `docs/PLAYWRIGHT.md` says Bonker has
- **THEN** a test in Bonker's own suite fails

#### Scenario: A message into a frame

- **WHEN** a page or `page.evaluate` posts a message into a frame of that page
- **THEN** the frame hears it from the page, with the page as `event.source`

### Requirement: A new tab is announced with its address

When a page opens a tab, `page` and `popup` SHALL fire once the tab's first address has begun to load, so `url()` gives that
address. A tab without an address, or whose address fails, is announced all the same. A tab that opens only for a file SHALL
give the download to the page that opened it.

#### Scenario: A link to another site in a new tab

- **WHEN** a test clicks a link with `target="_blank"` and waits for the `page` event of the context
- **THEN** `url()` of the new page is the address of the link

#### Scenario: A file behind a link that opens a new tab

- **WHEN** the address answers with `content-disposition: attachment`
- **THEN** the page with the link gets the `download` event

### Requirement: Playwright scripts run unchanged

`bonker run` SHALL run a script that imports Playwright, by name or by the place it is installed at, on Bonker.

#### Scenario: A script outside any project

- **WHEN** a script imports `/work/app/node_modules/playwright/index.mjs` and someone types `bonker run` with its name
- **THEN** Bonker drives the browser and the script needs no change

#### Scenario: Arguments and exit code

- **WHEN** someone types `bonker run say.mjs --help` and the script ends with 3
- **THEN** the script reads `--help` as its own argument, and the command exits with 3

### Requirement: Traffic can be recorded and played back

`recordHar` SHALL write the requests of a context to a `.har` or `.zip` file, and `routeFromHAR` SHALL answer a page or a context from one.

#### Scenario: A page without its server

- **WHEN** a test routes a page from a HAR file and the server is gone
- **THEN** the page gets the recorded answers, and a request that is not in the file fails, or goes to the network with `notFound: 'fallback'`

#### Scenario: Recording again

- **WHEN** a test calls `routeFromHAR` with `update: true`
- **THEN** requests go to the server and the file holds the new answers once the context closes

### Requirement: WebSockets can be routed

`routeWebSocket` SHALL answer a page's WebSocket in place of the server, or sit between the two.

#### Scenario: A mock

- **WHEN** a route answers `ping` with `pong` and never connects to the server
- **THEN** the page's socket opens and gets `pong`

#### Scenario: A proxy that changes messages

- **WHEN** a route connects to the real server and handles messages from it
- **THEN** the page gets what the handler sends, and messages without a handler pass as they are

### Requirement: A route sees every request it matches, with the cache on

Bonker SHALL keep the browser's cache on in Chromium while a route exists, and a handler SHALL still see every request it matches.

#### Scenario: Files that no route matches

- **WHEN** a test routes `**/api/**` and loads the same page twice
- **THEN** the page's scripts come from the cache on the second load

#### Scenario: A file the page already has in memory

- **WHEN** a script matches a route and the page asks for it again on the next load
- **THEN** the handler runs again

#### Scenario: An answer that may be kept

- **WHEN** a route calls `route.continue()` for an answer the page got before, sent with `cache-control: max-age=3600`
- **THEN** the server is asked again and the page gets the new answer

### Requirement: A route leaves files alone

A page SHALL be able to read files and blobs while a test routes its requests.

#### Scenario: Reading a file on a page with a route

- **WHEN** a test routes any request and the page calls `file.text()` or uses a `FileReader`
- **THEN** the page gets the content of the file

### Requirement: An open browser can be joined

`chromium.connectOverCDP` and `bonker open --attach` SHALL work in a Chromium somebody else started, and SHALL never close it or a tab they did not open.

#### Scenario: Closing what was joined

- **WHEN** a test joins a browser with two tabs open and calls `browser.close()`
- **THEN** the browser and both tabs stay open

#### Scenario: An agent in a browser with a login

- **WHEN** an agent runs `bonker open <url> --attach http://127.0.0.1:9222` and then `bonker close`
- **THEN** it works in a new tab with that browser's cookies, and only that tab closes

#### Scenario: A frame from another site

- **WHEN** the joined browser keeps that frame in a process of its own
- **THEN** a test finds, fills and clicks controls in it as in any other frame

#### Scenario: A busy frame with a process of its own

- **GIVEN** a page and a frame of another origin in Chromium, both sent with the header `Origin-Agent-Cluster: ?1`
- **WHEN** a script keeps the frame busy for 400 ms at a time
- **THEN** the timers of the page around it go on

#### Scenario: A window of another origin

- **WHEN** `page.evaluate` returns the window of a frame from another origin, by itself, in a list or in an object
- **THEN** an empty object stands in its place, and nothing is thrown

#### Scenario: A press on a frame that draws late

- **WHEN** a click, a press or a tap goes to a point, and a frame from another site lies there that has not drawn anything yet
- **THEN** it waits for that frame, up to a second, and the frame gets it

### Requirement: Elements can be found by where they are

Selectors SHALL take `:near()`, `:right-of()`, `:left-of()`, `:above()` and `:below()`, engines added with `selectors.register`, and the attribute set with `selectors.setTestIdAttribute`.

#### Scenario: The field beside a label

- **WHEN** a test looks for `input:right-of(:text("Password"))`
- **THEN** it gets the inputs to the right of that text, nearest first

### Requirement: Workers are part of the page

A page's web workers and, in Chromium, a context's service workers SHALL be reachable, and routes SHALL see the requests a web worker makes.

#### Scenario: A worker that calls an API

- **WHEN** a web worker fetches a URL that a route matches
- **THEN** the worker gets the route's answer

### Requirement: Saved state opens in either tool

`storageState` SHALL save cookies, local storage and, when asked, IndexedDB and private files for every site the context visited, in Playwright's format.

#### Scenario: A login kept in a database

- **WHEN** a test signs in, saves with `indexedDB: true` and a new context starts from that file
- **THEN** the new context is signed in

### Requirement: Three engines behind the same names

Bonker SHALL drive the Chromium, WebKit and Firefox builds that Playwright installs, picked by `browserName`, a device or `--browser`, and SHALL refuse what an engine cannot do with a sentence that names it.

#### Scenario: A project with a Firefox project

- **WHEN** a config has a project with `devices['Desktop Firefox']` and someone runs `bonker test`
- **THEN** its tests run in Firefox, with the same waiting rules and the same page clock as in the other two

#### Scenario: Firefox is not installed

- **WHEN** someone runs `bonker doctor` or opens Firefox on a machine without that build
- **THEN** the answer names Firefox and says `npx playwright install firefox`

#### Scenario: A Firefox page dies while it starts

- **WHEN** the process behind a new page crashes before anything has run in it
- **THEN** `newPage` fails with "Page crashed", and nobody waits for the page

#### Scenario: A picture without a background in Firefox

- **WHEN** a test asks for a screenshot with `omitBackground` in Firefox
- **THEN** it fails and says that Firefox draws a page on white, and which engines can do it

#### Scenario: Every browser at once

- **WHEN** someone runs `bonker test --browser all`
- **THEN** each test runs in Chromium, in Firefox and in WebKit

#### Scenario: A browser nobody knows

- **WHEN** `--browser` or `browserName` says `safari`
- **THEN** the run fails and lists the names there are, and no other browser stands in for it

### Requirement: Actions wait until a person could do them

Bonker SHALL press a control only once it is attached, visible, still, enabled and uncovered, and SHALL send real input through the browser.

#### Scenario: A page that fetches at once

- **WHEN** a new page sends a request before the browser has reported the page itself, as Firefox does now and then
- **THEN** the request counts as on its way until its answer is there

#### Scenario: A frame drawn at another size

- **WHEN** a page draws a frame scaled, turned or flipped and a test clicks a button in it
- **THEN** the press lands on the button, and `boundingBox()` gives the box as the page shows it

#### Scenario: A control that arrives late

- **WHEN** a test clicks a button that appears after 300 ms
- **THEN** the click waits for it and lands once

#### Scenario: A control that is still sliding in

- **WHEN** a CSS transition or an animation with one start and one end carries the control, less than a second of it is left, and the page has nothing of its own due before it ends
- **THEN** Bonker finishes the movement, the page hears that it ended, and the press lands where the control stays

#### Scenario: A test that wants to see the movement

- **WHEN** the context has `waitForAnimations: true`, the run has `--patient`, the browser has a window or the test records a video
- **THEN** the click waits until the control stands still by itself

#### Scenario: A machine that falls behind

- **WHEN** the click waits for a movement and the machine draws two frames with the same time on them
- **THEN** those two frames don't count as standing still, and the click waits on

#### Scenario: A movement the browser hasn't started

- **WHEN** an element has just appeared with an entrance animation, the browser hasn't drawn its first step, and a test scrolls to the element or takes its picture
- **THEN** the element counts as moving, and the picture shows it where the animation ends

#### Scenario: A control under something else

- **WHEN** another element covers the button until the timeout
- **THEN** the click fails and names the element that is in the way

#### Scenario: The old element and the new one, both there for a moment

- **WHEN** a page swaps an element for a new one, and for a few frames both answer to the name a test uses
- **THEN** a click, a check and a read wait until one is left

#### Scenario: Two elements that both stay

- **WHEN** two elements answer to a name that means one, and the page has done nothing for 100 ms or a second has passed
- **THEN** the step fails with a strict mode violation that lists both

#### Scenario: A page that covers the spot as the press goes down

- **WHEN** the page draws a layer over the button in answer to the press
- **THEN** the click counts and is not repeated

#### Scenario: A key on a page that is still starting

- **WHEN** the page replaces the button several times while it starts, and a test presses Enter on it
- **THEN** Enter reaches the button that stays

#### Scenario: A button that a timer moves

- **WHEN** a page moves a button in steps with timers, and the machine is so slow that it draws several frames between two of them
- **THEN** the click waits until the page has taken its last step

#### Scenario: Enter right after typing

- **WHEN** a page draws its list on a timer a few milliseconds after a key, and the test presses Enter
- **THEN** Enter goes out once the list is there

#### Scenario: Enter right after the arrow keys

- **WHEN** a test presses an arrow 25 times in a menu that draws only the rows in view, and then Enter
- **THEN** Enter goes out once the page has drawn the highlighted row

#### Scenario: A script that has come and not run yet

- **WHEN** a test reads an element while a script behind an `import()` has just arrived
- **THEN** the read waits until that script has run

#### Scenario: A page that builds itself in pieces

- **WHEN** a test reads an element on the line after `goto` and the page still adds elements in slices or on a short timer
- **THEN** the read waits until the page has stopped adding them, for at most a second

#### Scenario: A page that moves things when a size changes

- **WHEN** a page listens for sizes with a `ResizeObserver` and moves the button at the end of the frame
- **THEN** the press lands on the button where it ends up, and the page hears the click

#### Scenario: A test that starts to listen and then clicks

- **WHEN** a test calls `page.evaluate` without `await` to listen for a click, and clicks on the next line
- **THEN** the page listens before the click arrives

#### Scenario: A flick

- **WHEN** a test moves the mouse with a button held and lets go, on a page that takes 25 ms to draw a frame
- **THEN** no more frames pass between the last move and the release than on Playwright, and a sheet that closes on a flick closes

#### Scenario: A page that never stops drawing

- **WHEN** a page needs longer than a frame to draw each frame and draws all the time, as a shader does without a graphics card
- **THEN** clicks, typing and checks work in all three engines, and none waits for a timer that the page is never given

#### Scenario: A chosen file

- **WHEN** a test chooses a file in a file input
- **THEN** the page hears `input` once and `change` once

#### Scenario: An element without a box

- **WHEN** a test scrolls to an element with `display: contents`
- **THEN** what the element holds comes into view

#### Scenario: A date in a React form

- **WHEN** a test calls `fill()` on a date, time, range or color field that React controls
- **THEN** React's `onChange` runs with the new value

#### Scenario: A page with its own version of a browser function

- **WHEN** a page has replaced `focus`, `blur`, `select`, `scrollIntoView` or `dispatchEvent`, or has a `Map`, an `Event` or a `getComputedStyle` of its own
- **THEN** clicks, typing and checks work as they do on any other page

### Requirement: The test's clock is the page's only clock

`page.clock` SHALL move every clock that a page can read together, and SHALL run the page's timers in the order they are due.

#### Scenario: A press measured by the page

- **WHEN** a test has installed the clock and a page compares `event.timeStamp` with `performance.now()`
- **THEN** both come from the test's clock

#### Scenario: A timer that sets itself again at once

- **WHEN** a page sets a timer of 0 ms inside every timer, and the test calls `clock.runFor(1000)`
- **THEN** the call ends, and each of those timers ran a millisecond after the one before

#### Scenario: A timer the page is about to set

- **WHEN** the pointer reaches an element, the page sets a timer for it a few turns later, as React does, and the test calls `clock.runFor(16)` right after the move
- **THEN** the page sets that timer before the clock moves, and the timer runs

### Requirement: Polling keeps Playwright's steps

`expect.poll` and `expect(...).toPass` SHALL ask again after 100, 250 and 500 ms and then once a second, unless the test names its own intervals.

#### Scenario: A function that counts

- **WHEN** the function in `expect.poll` counts how often it is asked and passes the third time
- **THEN** it was asked at about 0, 100 and 350 ms

### Requirement: A failure says what is wrong

A locator that matches nothing SHALL name the closest things on the page. A wait that nobody chose a limit for SHALL end early once nothing on the page can change any more.

#### Scenario: A button under another name

- **WHEN** a test looks for a button named "Save changes" and the page has one named "Save"
- **THEN** the error gives the locator of that button

#### Scenario: A button that was renamed

- **WHEN** no name on the page is like the one a test looks for
- **THEN** the error lists the elements with that role, the ones a person can click now before the ones that are inert or behind a dialog

#### Scenario: A server that can still push

- **WHEN** nothing on the page changes for longer than 5 seconds and the app holds a WebSocket or an event stream open
- **THEN** the wait gets its full time, and the connection a development server uses for reloading doesn't count

#### Scenario: An app inside a web component

- **WHEN** only the inside of a web component changes
- **THEN** the page doesn't count as still

#### Scenario: A click that goes through the element

- **WHEN** the element is inside something `inert`, or has `pointer-events: none`
- **THEN** the error names the element that carries it

#### Scenario: The place of a failing test

- **WHEN** a config keeps its tests in `e2e` and one of them fails
- **THEN** the terminal names it as `e2e/cart.spec.ts:7:1`, from the folder the command ran in, and `bonker test e2e/cart.spec.ts:7:1` runs it alone

#### Scenario: The same failure in another browser

- **WHEN** a test fails in WebKit with the same message as in Chromium
- **THEN** the second one takes one line that points to the first

#### Scenario: A page that has nothing left to do

- **WHEN** an assertion or an action fails, the page has no timer due before the limit, no request, animation or connection, and the test has nothing else going
- **THEN** it fails within a second, also when the test chose a timeout, and says how long it waited and that nothing was left

#### Scenario: Something else that ends before the limit

- **WHEN** a check can't pass, and the test has something going or the runner is still clearing up after the test before
- **THEN** the check fails within two seconds of the end of that, and doesn't take the time it was given

#### Scenario: A tab that was closed right behind its goto

- **WHEN** a tab is closed before the browser has answered its `goto`, and a later check in the same worker can't pass
- **THEN** that check still ends early, because a closed tab leaves no command open

#### Scenario: A page with frames

- **WHEN** the page holds iframes of its own site and none of them has anything left to do either
- **THEN** a check that can't pass fails within a second, and with a frame from another site it takes the time it was given

#### Scenario: Something still on its way

- **WHEN** what a check waits for comes late from a timer, a request, a worker, a frame, a socket, another tab or the test itself
- **THEN** the check passes once it is there

#### Scenario: A page that only looks still

- **WHEN** a locator finds nothing, no timeout was chosen, Bonker can't be sure that nothing is left, and the page has been still for 5 seconds without a request, an animation or a busy region
- **THEN** the test fails then, and says how long it waited, out of how long, and why it stopped

#### Scenario: A timeout somebody chose, on such a page

- **WHEN** the test or the config sets a timeout and Bonker can't be sure that nothing is left
- **THEN** the wait takes that long

#### Scenario: An event and the end of a page in the same instant

- **WHEN** the event a test waits for arrives together with the page's word that it has nothing left to do
- **THEN** the test gets its turn first, and the wait goes on if the test then does something

#### Scenario: Patience

- **WHEN** a run is started with `--patient`
- **THEN** every wait takes its full time

### Requirement: Tests don't see each other

A test SHALL start with a page and a context that hold nothing of the tests before it.

#### Scenario: A context that is passed on

- **WHEN** a test in Chromium, WebKit or Firefox leaves cookies, storage, databases, caches, service workers, routes or scripts behind
- **THEN** none of the tests after it can find them

#### Scenario: A test that asks for a context and no page

- **WHEN** a test takes `context` and not `page`
- **THEN** `context.pages()` is empty until the test opens one, and the `page` event comes when it does

#### Scenario: The whole Chrome

- **WHEN** a suite runs in the whole Chrome, headless or not
- **THEN** contexts are passed on there too, and Chrome's own pages and requests don't show up in a test

#### Scenario: Something that can't be undone

- **WHEN** a test grants a permission, opens a second tab, leaves a dialog open or hangs its page
- **THEN** its context ends with it, and the next test gets a new one

#### Scenario: A request that outlives its page

- **WHEN** a test ends while a beacon or a `fetch` with `keepalive` has no answer yet
- **THEN** a cookie in that answer reaches none of the tests after it

#### Scenario: A new context every time

- **WHEN** the config sets `isolation` to `strict`
- **THEN** every test gets a context the browser has just made

#### Scenario: A test that fails

- **WHEN** a test fails and others are left
- **THEN** the next one runs in a new worker with a new index, and a worker that was made ahead and never used has run no fixture

### Requirement: Saved pictures compare as in Playwright

`toHaveScreenshot` and `toMatchSnapshot` SHALL count the same pixels as different as Playwright does.

#### Scenario: A smoothed edge

- **WHEN** the edge of a shape is drawn a third of a pixel to the side
- **THEN** the picture passes

#### Scenario: A failing comparison

- **WHEN** more pixels differ than the test allows
- **THEN** the test fails with their number and leaves the saved picture, the new one and the difference

#### Scenario: A saved JPEG

- **WHEN** `toMatchSnapshot` gets a JPEG that shows the saved picture and is packed into other bytes
- **THEN** the pixels are compared, with the test's own tolerance

#### Scenario: A file that is neither a picture nor text

- **WHEN** `toMatchSnapshot` gets a buffer that differs from the saved file
- **THEN** the error gives both sizes and leaves the bytes out

### Requirement: Running one test again is quick

`bonker test --warm` SHALL reuse the web servers of the run before it. `--hold` SHALL leave the first failed test's page open for the shell commands. `bonker flaky` SHALL say under which conditions a test fails.

#### Scenario: The second run

- **WHEN** `bonker test --warm` runs again within 10 minutes and no config, dependency or environment file changed
- **THEN** it uses the server that is already up

#### Scenario: Nobody comes back

- **WHEN** 10 minutes pass without a run on the server and without a connection to it
- **THEN** the kept servers stop

#### Scenario: Somebody else uses the server

- **WHEN** a run without `--warm` reuses the server, or a page is open on it
- **THEN** it stays up until 10 minutes after they are done

#### Scenario: A test that fails by itself

- **WHEN** `bonker flaky` sees the test fail with nothing around it
- **THEN** it stops there, names a line of the test that waits for a length of time if there is one, and leaves the list for `--last-failed` as it was

#### Scenario: Looking at a failure

- **WHEN** a test fails under `--hold`
- **THEN** `bonker look` shows the page at the moment it failed

### Requirement: A change to the app picks its tests

`bonker test --only-changed` SHALL run the tests that import a changed file and the tests whose pages loaded one the last time they ran, and SHALL name every changed source file it can't connect to a test.

#### Scenario: One screen of an app changes

- **WHEN** the whole suite has run once against a development server that sends each source file on its own, and someone changes the cart's file
- **THEN** only the tests that opened the cart run, and one line says how many loaded that file

#### Scenario: A file every screen uses

- **WHEN** the changed file is loaded by every test
- **THEN** every test runs

#### Scenario: A page opened once for several tests

- **WHEN** a page is opened in `beforeAll` or lives for a whole worker
- **THEN** what it loaded counts for every test that uses it

#### Scenario: Nothing is known about a file

- **WHEN** no test imported or loaded the changed file, or a test has never run in this folder
- **THEN** the run says which file or how many tests, so an empty run is never taken for a pass

### Requirement: A look at the page sees the last action's result

After a click, a key, a wheel or a resize, Bonker SHALL read the page inside its next frame, after the page's own frame callbacks and before painting. When the page is known to hear something in that frame, Bonker waits up to 2 seconds for it, and otherwise 20 ms. An assertion SHALL look at once and keep looking. A `goto` or a reload that brings a new document ends the wait for a frame, because that document has the new size from the start.

#### Scenario: Reading right after a click

- **WHEN** a test clicks a tab and reads the panel's text on the next line
- **THEN** the text is the one the click brought up

#### Scenario: Reading a page that was opened after a resize

- **WHEN** a test sets the size of the window, goes to another page and reads something there
- **THEN** Bonker asks the page without waiting for its next frame

### Requirement: A page that is gone says so

A call SHALL fail as soon as the page it waits for has crashed, and a command SHALL end when the page has stopped answering.

#### Scenario: A crash

- **WHEN** a page crashes while a test waits for something on it
- **THEN** the call fails with "Page crashed", and so does every later one on that page

#### Scenario: A script that never ends

- **WHEN** an agent's click starts a script that never ends
- **THEN** the command says after 10 seconds that the page has stopped answering, and `bonker open` and `bonker close` still work

### Requirement: One background session per agent

The shell commands SHALL share one browser between calls, and agents that work side by side SHALL each get their own.

#### Scenario: Two agents on one machine

- **WHEN** two agents run `bonker open` with different session names
- **THEN** neither sees the other's page, cookies or storage

#### Scenario: A session nobody uses

- **WHEN** 20 minutes pass without a command
- **THEN** the browser closes and its scratch profile is removed

### Requirement: A command starts without Node

On Linux and macOS an installed `bonker` SHALL reach the open page through a compiled program, and SHALL work the same through Node where that program is not in place.

#### Scenario: Both ways in

- **WHEN** one command goes through the compiled program and the next through Node, from the same folder
- **THEN** both reach the same page, print the same answer and end with the same exit code

#### Scenario: The install step did not run

- **WHEN** a package manager installs Bonker without running its install step
- **THEN** every command works through Node, and `bonker doctor` says that this makes each one slower and how to change it

#### Scenario: No page is open

- **WHEN** an agent runs `bonker click Save` before any `bonker open`
- **THEN** the command exits with 1 and says to start with `bonker open <url>`

### Requirement: A command ends with its answer

A shell command SHALL exit once its whole answer is printed, also when the system never says that the session has hung up. `bonker open` SHALL give up on a browser that says nothing after 30 seconds.

#### Scenario: The line stays open

- **WHEN** the session has answered and the connection stays open
- **THEN** the command exits with the answer's exit code

#### Scenario: WebKit on a Mac with nobody at the screen

- **WHEN** an agent opens a page in WebKit over plain ssh on a Mac
- **THEN** the command fails after 30 seconds and says that WebKit needs a user who is signed in on the screen

### Requirement: Every action reports what changed

A command that acts SHALL answer with what changed on the page, console errors and failed requests since the last command.

#### Scenario: A long table

- **WHEN** an agent looks at a page with a table or a list
- **THEN** each text is there once, and an empty cell under column headings keeps its place

#### Scenario: A button that breaks

- **WHEN** a click makes the page log an error
- **THEN** the answer to that click has a line that starts with `!` and holds the error

#### Scenario: A name that isn't there

- **WHEN** nothing on the page has changed for 2 seconds, nothing is loading, and an agent clicks a name that isn't on it
- **THEN** the command fails at once and lists what is on the page

#### Scenario: A button that a request will bring

- **WHEN** the page is still waiting for a request and the button isn't there yet
- **THEN** the click waits for it, up to its limit

#### Scenario: A link that scrolls the page

- **WHEN** a click makes the page scroll by more than half a window
- **THEN** the answer waits for the scroll to end and says how far it went and which heading is on top

### Requirement: Checks have exit codes

`bonker expect` SHALL wait up to 5 seconds, exit with 0 when the claim holds and with 1 when it does not.

#### Scenario: The text never comes

- **WHEN** the receipt does not show within 5 seconds
- **THEN** the command exits with 1 and says what the page shows instead

### Requirement: Pictures show a finished page

`bonker shot` SHALL wait for running motion to end and for images to load before it saves, unless `--live` is given.

#### Scenario: A panel that slides in

- **WHEN** a command opens a panel that takes 300 ms and the next one is `bonker shot`
- **THEN** the picture shows the panel at rest

#### Scenario: A page that has been still since the last command

- **WHEN** nothing on the page has changed, scrolled or loaded for 100 ms before `bonker shot` arrives
- **THEN** the picture is taken after two frames that look the same, without watching the page any longer

#### Scenario: A script that moves something

- **WHEN** a click makes a script move a box for 600 ms and the next command is `bonker shot`
- **THEN** the picture shows the box where it ends up

#### Scenario: A page that draws with WebGL on a machine without a graphics card

- **WHEN** a page asks for a `webgl2` context in Chromium on a server that has no graphics card
- **THEN** it gets one, drawn on the processor, and the picture shows what it drew

#### Scenario: The file cannot be written

- **WHEN** the folder does not allow writing
- **THEN** the command fails with the reason and an older picture stays as it was

#### Scenario: Two pictures of a page that stands still

- **WHEN** a page has finished drawing and a test takes two pictures of it
- **THEN** both files hold the same bytes, and a page without a field sees no change to its elements

#### Scenario: A style for the picture and a shadow root

- **WHEN** a test asks for a screenshot with `style` and the page has an open shadow root
- **THEN** the style counts inside it too, and is gone after the picture

### Requirement: Before and after pictures match in size and state

`bonker proof after` SHALL repeat the widths, themes and steps that `bonker proof before` recorded, and save each pair side by side.

#### Scenario: A change to one page

- **WHEN** someone runs `proof before`, changes the page and runs `proof after`
- **THEN** there is one picture per width with both states and the share of pixels that changed

#### Scenario: An app that builds itself in the browser

- **WHEN** the page is empty as it loads and draws its content 400 ms later
- **THEN** the outline and the pictures show the content

#### Scenario: A page that stays blank

- **WHEN** both pictures are one flat colour
- **THEN** the answer says they prove nothing, and that the page is still blank

### Requirement: Motion is measured on the page's own clock

`page.track` SHALL return where an element is at each frame, and a name for the curve it followed.

#### Scenario: A CSS transition with a known curve

- **WHEN** a box moves 300px in 400 ms on `cubic-bezier(0.22, 1, 0.36, 1)`
- **THEN** every sample is within 0.01px of the exact position and the answer names that curve and length

#### Scenario: A spring written in JavaScript

- **WHEN** the movement follows a spring with stiffness 300 and damping 20
- **THEN** the answer names a spring with those values

### Requirement: A film holds every frame

`page.film` SHALL draw each frame at its exact time and in the page's own colours, and write H.264, however long a frame takes to draw.

#### Scenario: A white page

- **WHEN** a page that is white and light grey is filmed
- **THEN** both play back without a colour cast, and white as the brightest value a video has

#### Scenario: A slow machine

- **WHEN** a frame takes 200 ms to draw in a film of 60 frames a second
- **THEN** the film still has 60 frames for each second

#### Scenario: FFmpeg stops halfway

- **WHEN** the encoder fails during a film
- **THEN** the command fails with FFmpeg's message, and an older film at that path stays as it was

### Requirement: The same on Linux, macOS and Windows

Bonker SHALL drive Chromium, WebKit and Firefox on Linux, macOS and Windows, with the same commands and the same test files.

#### Scenario: A machine that has Playwright's browsers

- **WHEN** `npx playwright install chromium webkit firefox` has run and someone types `bonker doctor`
- **THEN** all three engines open a page, from the folder Playwright uses on that system

#### Scenario: Test files named with forward slashes

- **WHEN** a config on Windows says `testMatch: '**/checkout/*.spec.ts'`, or someone runs `bonker test tests/checkout`
- **THEN** Bonker finds the same files as on Linux

#### Scenario: A shortcut on a Mac

- **WHEN** a test presses `ControlOrMeta+A` in a field on macOS and types
- **THEN** the text in the field is replaced

### Requirement: Nothing is left running

Every browser, background session and web server that Bonker starts SHALL end with the command or the session that started it, however that ends. Two things stay because someone asked for them: the server of `--warm` and the page of `--hold`.

#### Scenario: Ctrl+C in the middle of a run

- **WHEN** someone presses Ctrl+C while a test has a page open and a web server is up
- **THEN** the run exits with 130, and its browsers and web servers are gone

#### Scenario: A worker that is killed

- **WHEN** a worker of a run gets a SIGKILL, and its browser hangs or is slow to close
- **THEN** the run ends that browser, and nothing of it stays in the temp folder

#### Scenario: A run that is killed

- **WHEN** the run's process is killed in a way it can't answer, such as `kill -9`
- **THEN** its browsers and web servers end by themselves

#### Scenario: A browser that hangs while it starts

- **WHEN** a browser has not answered yet and the program that started it ends or is killed
- **THEN** the browser ends too

#### Scenario: A closed session

- **WHEN** someone runs `bonker close`
- **THEN** no process that the session started is left

#### Scenario: A server kept by `--warm`

- **WHEN** someone runs `bonker servers stop`, or the process that keeps the server is killed
- **THEN** the server and everything it started are gone

### Requirement: Traces open in Playwright's viewer

`bonker test` SHALL record a `trace.zip` in version 8 of Playwright's trace format when the `trace` option or `--trace` asks for one, SHALL attach it to the test under the name `trace`, and SHALL run no trace code when neither does.

#### Scenario: A test that fails with traces kept on failure

- **WHEN** the config has `trace: 'retain-on-failure'` and one test of two fails
- **THEN** the failed test has `trace.zip` in its output folder and in its attachments, and the passed test has none

#### Scenario: Opening the file in the viewer

- **WHEN** someone runs `npx playwright show-trace trace.zip`
- **THEN** the viewer lists the actions with their call logs and source lines, draws the page before and after each action, and shows the console, the requests with their bodies and the errors

#### Scenario: A mode that does not exist

- **WHEN** someone runs `bonker test --trace sometimes`
- **THEN** the run stops with a message that lists the modes

#### Scenario: A script that records its own trace

- **WHEN** a script calls `context.tracing.start({ screenshots: true, snapshots: true })`, clicks, and calls `context.tracing.stop({ path })`
- **THEN** the file at that path opens in the same viewer

### Requirement: A trace reads as plain text

`bonker trace <zip>` SHALL print a trace's actions, the step that failed, its console errors and its failed requests as plain text, in fewer than 60 lines.

#### Scenario: A long test that failed

- **WHEN** an agent runs `bonker trace trace.zip` on a test with 200 actions whose last one failed
- **THEN** the output is under 60 lines, names the failed action with its source line and says how many actions it left out

### Requirement: The HTML report is one folder

With `reporter: 'html'` Bonker SHALL write `playwright-report/index.html` with the failed tests first, each with its error, its pictures and its trace, and SHALL copy every file the page links to into the same folder.

#### Scenario: A run with a failure

- **WHEN** one test of three fails and has a screenshot and a trace
- **THEN** the page opens on that test with the message, the source lines, the picture and a link that downloads the trace

#### Scenario: A folder of its own

- **WHEN** the config has `['html', { outputFolder: 'report' }]`
- **THEN** the page is at `report/index.html` beside the config file
