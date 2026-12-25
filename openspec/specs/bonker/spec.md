# bonker Specification

## Purpose

Bonker opens a page in Chromium or WebKit, acts on it the way a person does, and proves what happened,
for an agent typing commands and for a suite of test files.

## Requirements

### Requirement: Playwright test files run unchanged

`bonker test` SHALL run test files that import `@playwright/test`, with the project's own Playwright config, without a change to either.

#### Scenario: A project written for Playwright

- **WHEN** a project has a `playwright.config.ts` and test files, and someone runs `bonker test`
- **THEN** Bonker finds the same tests, starts the same web servers and reports each test as passed, failed, skipped or flaky

#### Scenario: Something Bonker does not have

- **WHEN** a test calls a method Bonker does not support, such as `routeFromHAR`
- **THEN** that test fails with a message that names the method

### Requirement: Actions wait until a person could do them

Bonker SHALL press a control only once it is attached, visible, still, enabled and uncovered, and SHALL send real input through the browser.

#### Scenario: A control that arrives late

- **WHEN** a test clicks a button that appears after 300 ms
- **THEN** the click waits for it and lands once

#### Scenario: A control under something else

- **WHEN** another element covers the button until the timeout
- **THEN** the click fails and names the element that is in the way

#### Scenario: A page that covers the spot as the press goes down

- **WHEN** the page draws a layer over the button in answer to the press
- **THEN** the click counts and is not repeated

#### Scenario: A key on a page that is still starting

- **WHEN** the page replaces the button several times while it starts, and a test presses Enter on it
- **THEN** Enter reaches the button that stays

#### Scenario: A page that builds itself in pieces

- **WHEN** a test reads an element on the line after `goto` and the page still adds elements in slices or on a short timer
- **THEN** the read waits until the page has stopped adding them, for at most a second

### Requirement: A failure says what is wrong

A locator that matches nothing SHALL name the closest things on the page. A wait that nobody chose a limit for SHALL end early once nothing on the page can change any more.

#### Scenario: A button under another name

- **WHEN** a test looks for a button named "Save changes" and the page has one named "Save"
- **THEN** the error gives the locator of that button

#### Scenario: A page where nothing happens

- **WHEN** a locator finds nothing, no timeout was chosen, and the page has been still for 5 seconds without a request, an animation or a busy region
- **THEN** the test fails then, and says that the wait was cut short

#### Scenario: A timeout somebody chose

- **WHEN** the test or the config sets a timeout
- **THEN** the wait takes that long, however still the page is

### Requirement: Running one test again is quick

`bonker test --warm` SHALL reuse the web servers of the run before it. `--hold` SHALL leave the first failed test's page open for the shell commands. `bonker flaky` SHALL say under which conditions a test fails.

#### Scenario: The second run

- **WHEN** `bonker test --warm` runs again within 10 minutes and no config, dependency or environment file changed
- **THEN** it uses the server that is already up

#### Scenario: Nobody comes back

- **WHEN** 10 minutes pass without a run
- **THEN** the kept servers stop

#### Scenario: Looking at a failure

- **WHEN** a test fails under `--hold`
- **THEN** `bonker look` shows the page at the moment it failed

### Requirement: A look at the page sees the last action's result

After a click, a key, a wheel or a resize, Bonker SHALL wait for a drawn frame before it answers the next question about the page.

#### Scenario: Reading right after a click

- **WHEN** a test clicks a tab and reads the panel's text on the next line
- **THEN** the text is the one the click brought up

### Requirement: One background session per agent

The shell commands SHALL share one browser between calls, and agents that work side by side SHALL each get their own.

#### Scenario: Two agents on one machine

- **WHEN** two agents run `bonker open` with different session names
- **THEN** neither sees the other's page, cookies or storage

#### Scenario: A session nobody uses

- **WHEN** 20 minutes pass without a command
- **THEN** the browser closes and its scratch profile is removed

### Requirement: Every action reports what changed

A command that acts SHALL answer with what changed on the page, console errors and failed requests since the last command.

#### Scenario: A button that breaks

- **WHEN** a click makes the page log an error
- **THEN** the answer to that click has a line that starts with `!` and holds the error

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

#### Scenario: The file cannot be written

- **WHEN** the folder does not allow writing
- **THEN** the command fails with the reason and an older picture stays as it was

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

`page.film` SHALL draw each frame at its exact time and write H.264, however long a frame takes to draw.

#### Scenario: A slow machine

- **WHEN** a frame takes 200 ms to draw in a film of 60 frames a second
- **THEN** the film still has 60 frames for each second

#### Scenario: FFmpeg stops halfway

- **WHEN** the encoder fails during a film
- **THEN** the command fails with FFmpeg's message, and an older film at that path stays as it was

### Requirement: The same on Linux, macOS and Windows

Bonker SHALL drive Chromium and WebKit on Linux, macOS and Windows, with the same commands and the same test files.

#### Scenario: A machine that has Playwright's browsers

- **WHEN** `npx playwright install chromium webkit` has run and someone types `bonker doctor`
- **THEN** both engines open a page, from the folder Playwright uses on that system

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
