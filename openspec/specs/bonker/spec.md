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
