# Linux capture Specification

## Purpose

Coding agents can check a trusted app on a Linux runner, save evidence of the outcome and render a page that supplies its own film frames.

## Requirements

### Requirement: Bonker keeps existing agent scripts working

The `bonker-linux` distribution MUST expose the `bonker` command and Python client. MCP MUST identify the server as `bonker`. Existing `cruncher` commands and public `Session` and `CrunchError` imports SHALL delegate to the same implementation.

#### Scenario: Runtime settings change during migration

- **WHEN** a runner sets both `BONKER_WPE` and `CRUNCHER_WPE`
- **THEN** the new setting wins, and the older setting still works on its own

#### Scenario: The launch film compares warm screenshots

- **WHEN** the announcement is rebuilt from the stored dashboard measurements
- **THEN** the displayed speed ratio and PNG reduction use the medians for Bonker and standard Playwright Chromium across twelve complete rounds

#### Scenario: The launch film compares a live app workflow

- **WHEN** the film reports CPU and elapsed time for eight checked switches with screenshots
- **THEN** both reductions use five complete runs of default Bonker and tuned Chromium, with startup included only in elapsed time
- **AND** the film keeps the original checkout timing and identifies the live comparison separately from the warm dashboard test

### Requirement: Each session starts with fresh storage

The browser MUST run without a desktop and keep storage private to the session.

#### Scenario: Two jobs load the same fixture

- **WHEN** one job saves a value in session storage
- **THEN** the other job starts without that value

### Requirement: The page keeps running between commands

Timers, animations and navigation MUST continue while the client is idle, until it parks or releases the view.

#### Scenario: An agent thinks for a second after a click

- **WHEN** the click started a short slide and the agent takes an instant screenshot later
- **THEN** the picture shows the panel where it came to rest

### Requirement: Agents can choose a lower-memory browser session

The CLI, Python and MCP server MUST offer a per-session low-memory option without changing the default. It MUST keep the requested resolution, motion preference, browser input and state checks. If the engine cannot apply the option, startup MUST report that failure.

#### Scenario: An uncomposited page alternates every frame

- **WHEN** an element switches between two colours without a display notification
- **THEN** a settled low-memory capture checks the middle export and times out while the colours alternate

#### Scenario: The agent pauses and starts another job

- **WHEN** an MCP client parks the view, captures an element, releases the browser and repeats the job
- **THEN** the new browser applies the same startup preferences with fresh storage and produces the same pixels on a deterministic page

### Requirement: A session can request reduced motion

The browser MUST expose the optional reduced-motion preference to CSS and JavaScript before the first page script, without changing the preference of other sessions.

#### Scenario: Two jobs test different motion settings

- **WHEN** one job requests reduced motion and another uses the default
- **THEN** the first job sees the reduced-motion media query match on each navigation and the other keeps the platform default

### Requirement: Inspection returns current controls

An inspection SHALL return up to 500 visible controls with IDs, names and CSS bounds.

#### Scenario: A button gets replaced

- **WHEN** an agent clicks an ID whose element has been replaced
- **THEN** the operation reports a stale target

### Requirement: A field must accept the requested text

`fill` MUST check that the field remains focused and editable after focus and beforeinput, respect maxlength and cancellation, and verify the text after the input and change handlers run. Failure messages MUST omit the text.

#### Scenario: A focus handler replaces or locks the field

- **WHEN** a page replaces the field, transfers focus or makes it read-only before the edit
- **THEN** the action fails without writing to the old or new field

#### Scenario: A handler rewrites the submitted value

- **WHEN** the field rejects the edit or keeps a different value
- **THEN** the agent receives an error instead of a successful fill

#### Scenario: A textarea accepts multiple lines

- **WHEN** the agent sends CRLF text within the field's length limit
- **THEN** the textarea stores LF line endings and the page receives beforeinput, input and change in order

#### Scenario: The field is a dropdown

- **WHEN** the agent fills a select with the label of one enabled option
- **THEN** the page receives input and change with that option selected
- **AND** a disabled or missing option fails without changing the selection

#### Scenario: The field takes a date or a number

- **WHEN** the browser refuses the text as a value for that field type
- **THEN** the agent receives an error instead of a successful fill

### Requirement: Clicks reach an unambiguous target

A click MUST use native pointer events and reject ambiguous, disabled or covered targets.

#### Scenario: The checkout checks event trust

- **WHEN** the agent fills a name and clicks the order button
- **THEN** the fixture recognises a trusted click and shows the receipt

#### Scenario: Hover changes the action

- **WHEN** moving the pointer replaces, disables, renames or covers the chosen control
- **THEN** the action fails before pressing a different target

#### Scenario: A link changes destination

- **WHEN** the href changes between inspection and clicking the ID
- **THEN** the agent must inspect the link again

#### Scenario: A row is clipped by its own list

- **WHEN** the control sits inside the window but outside the visible part of a scrolling list
- **THEN** the click scrolls it into view first and reaches that control

### Requirement: A document load must finish before the next assertion

The driver SHALL wait for a document navigation that WebKit starts during a click. It MUST discard the patch baseline on a new document and report failed loads. When a page navigates by itself between commands, reads, waits and captures MUST run on the page that opened, within the same time budget. Clicks and fills MUST fail and ask for a new inspection.

#### Scenario: A login redirects after its request returns

- **WHEN** a script or a form post opens the dashboard after the click has returned
- **THEN** the next wait, joint check, capture and inspection use the dashboard

#### Scenario: The server rejects a form

- **WHEN** a clicked form returns an HTTP error with a page
- **THEN** the click reports the status and the agent can read that page

#### Scenario: A page guards unsaved edits

- **WHEN** a clicked link triggers a request to confirm leaving
- **THEN** the page is left, the destination loads and the reply says so

#### Scenario: A link opens another document

- **WHEN** a flow immediately checks a heading on the destination
- **THEN** the assertion runs in the new document and the next changes call returns a full image

#### Scenario: The app cancels the link action

- **WHEN** a router prevents default navigation and updates the current page
- **THEN** the next assertion can check the same document

#### Scenario: A navigation fails

- **WHEN** the target document cannot load
- **THEN** the agent sees an error and must open a page before inspecting again

### Requirement: The agent hears about what a headless page cannot show

A reply MUST carry a notice when the page opens a script dialog, asks for a new window or starts a download. Alerts are closed, confirms and prompts get Cancel, new windows stay closed and downloads are not saved. The current page MUST stay usable, and each notice SHALL appear once.

#### Scenario: A delete button asks for confirmation

- **WHEN** the agent clicks Delete and the page calls confirm
- **THEN** the page sees Cancel and the reply quotes the question with the answer given

#### Scenario: An export link starts a download

- **WHEN** the agent clicks a link that returns a file or an empty response
- **THEN** the reply names the address and the agent can keep using the same page

### Requirement: Related assertions describe one page state

`wait_all` MUST sample 1 to 32 checks together under one deadline. Each selector MUST resolve to exactly one element, which must be visible. Text checks match a substring unless `exact` requests the whole rendered text. A successful reply SHALL return CSS bounds in request order.

#### Scenario: A payment changes state

- **WHEN** the page alternates between Paid with Pending and Cancelled with Confirmed
- **THEN** checking Paid and Confirmed together times out even though separate waits can pass

#### Scenario: A counter passes the expected number

- **WHEN** an agent asks for the exact text 1 and the counter shows 10
- **THEN** the check does not match

#### Scenario: A check list is malformed

- **WHEN** an MCP client sends an empty list, more than 32 checks or an invalid condition
- **THEN** the server rejects the request before opening the app

### Requirement: A checked screenshot must still describe the expected state

`capture` with `checks` MUST wait for the same joint conditions as `wait_all` and for the checked text to be on screen, uncovered and unclipped, then recheck them after readiness, on each verification tick and immediately after the final export. A failed recheck MUST reject the image without retrying the assertion against a later state. Instant mode MUST reject checks.

#### Scenario: The payment changes during motion

- **WHEN** a receipt says Paid at the initial check and Cancelled by the end of the transition
- **THEN** the flow stops and the previous receipt file stays intact

#### Scenario: Something covers the receipt

- **WHEN** the receipt says Paid under an opaque error panel, below the fold or in text only a screen reader gets
- **THEN** the capture fails, says the text is covered or off screen and writes no image

#### Scenario: Something transparent lies over the receipt

- **WHEN** a clear link or a dimming layer covers text that a person can still read
- **THEN** the capture succeeds

#### Scenario: A check outside the crop no longer holds

- **WHEN** an agent requests an image of a button and its required count is missing elsewhere on the page
- **THEN** MCP returns an error without an image and the agent can retry after the count changes

### Requirement: Tests stop on a failed step

A test SHALL identify the first failed step and stop before later actions.

#### Scenario: A required receipt never appears

- **WHEN** the wait deadline expires
- **THEN** the test exits with an error and skips the following capture

### Requirement: Capture follows the requested region

Settled capture MUST sample the visible crop in device pixels after finite motion, including movement by a parent.

#### Scenario: The region starts below the fold

- **WHEN** the agent captures an element that is off screen
- **THEN** it scrolls into view and the PNG shows it

#### Scenario: The export changes after the display stops painting

- **WHEN** a later snapshot differs from the earlier one inside the requested area
- **THEN** capture waits for matching exported pixels across two animation ticks and returns the checked image

#### Scenario: An isolated late update ends

- **WHEN** a changed export is followed by two ticks without another presentation
- **THEN** one more matching export completes the check
- **AND** a presentation during that interval requires another matching sample

#### Scenario: A page alternates between two colours

- **WHEN** the background flips every frame and returns to its first colour every second frame
- **THEN** a settled capture fails by the deadline

#### Scenario: A page draws only a background

- **WHEN** the viewport has a solid colour and no elements take up height
- **THEN** a full capture shows the painted background at the requested resolution

#### Scenario: A full screenshot falls between incremental updates

- **WHEN** the agent takes a settled screenshot after the counter advances
- **THEN** the next incremental update still uses the last patch as its base and reports the changed pixels

#### Scenario: A page has a missing image

- **WHEN** a visible image fails to load and another swaps to a working fallback
- **THEN** the PNG shows the page with the broken image and the loaded fallback

#### Scenario: A panel slides 300 CSS pixels

- **WHEN** the agent captures a 50 by 50 square in the panel at scale two
- **THEN** the PNG contains the entire square at 100 by 100 pixels

#### Scenario: An element crosses the viewport edge

- **WHEN** an agent captures a partly visible element while an adjacent pixel column keeps changing
- **THEN** the PNG matches the visible rectangle in a full screenshot, including the last in-bounds pixel
- **AND** the crop leaves the previous incremental frame intact

#### Scenario: A colour keeps changing inside the crop

- **WHEN** the region fails to settle by the deadline
- **THEN** the operation fails without replacing the destination

### Requirement: Instant capture is explicit

Instant capture SHALL skip readiness checks and only accept the full viewport.

#### Scenario: The caller also supplies a crop

- **WHEN** a caller combines instant mode with a region
- **THEN** the request fails before writing a PNG

#### Scenario: A flow supplies a string instead of a boolean

- **WHEN** the agent passes `"false"` as the instant option
- **THEN** the request fails without skipping checks or replacing an earlier image

#### Scenario: The same view is captured before and after parking

- **WHEN** the page is unchanged and an instant screenshot follows a full patch
- **THEN** the inline and file captures preserve the same RGB values and the patch baseline remains valid after resuming

### Requirement: PNG encoders preserve the same RGB pixels

The runtime SHALL report whether it can accelerate flat images. The fast path MUST preserve all pixels, including the last pixel of each odd-width row.

#### Scenario: A mostly flat viewport has a single contrasting corner

- **WHEN** the agent captures a 513 by 257 image with and without the flat encoder
- **THEN** both decoded PNGs match the source RGB values, including the bottom right corner

#### Scenario: The CPU supports a different pixel packing path

- **WHEN** a frame is packed with SSSE3 or the portable loop
- **THEN** the packed RGB bytes match the reference at every row boundary, including incomplete groups of four

#### Scenario: A detailed band interrupts a mostly flat screenshot

- **WHEN** a screenshot contains rows of nonrepeating colours and a partial final strip
- **THEN** all bands and the last pixel decode to the original RGB values, with no additional PNG bytes on the reference fixture

### Requirement: Agents can reconstruct changed pixels

The changes operation MUST identify the base frame and supply a lossless changed rectangle, with a full frame on reset.

#### Scenario: No pixels change

- **WHEN** two consecutive calls see the same image
- **THEN** the second advances the sequence and omits image data

#### Scenario: Encoding a changed rectangle fails

- **WHEN** an image cannot be encoded and the agent retries the request
- **THEN** the next patch uses the last successful frame as its base and includes every change since that frame

### Requirement: MCP starts WebKit only when the page is needed

The MCP server SHALL handle discovery, ping, an idle park and invalid arguments without creating a browser. The first valid page action SHALL load only the source selected at launch.

#### Scenario: WebKit is missing

- **WHEN** the client connects and lists tools before asking to inspect a page
- **THEN** discovery succeeds and the inspection reports the missing runtime

#### Scenario: A link fails

- **WHEN** the client calls `reopen` without arguments
- **THEN** the server reloads the starting page and resets the screenshot baseline

#### Scenario: The browser dies between two actions

- **WHEN** the worker stops and the client calls a page tool
- **THEN** that call reports it, and the next one starts a new browser on the starting page

### Requirement: MCP can release the browser separately from the connection

The `release` tool MUST close the worker and drop its storage, patches and control IDs. A `park` MUST keep the running session available.

#### Scenario: The agent starts another job on the same connection

- **WHEN** it releases a session twice and inspects the starting page again
- **THEN** the first session's IDs no longer work and the next patch is a full image

#### Scenario: The agent pauses between steps

- **WHEN** the agent parks the page halfway through the counter flow
- **THEN** the same button ID still works and all subsequent patches reconstruct the current image

### Requirement: MCP returns evidence inline

MCP tools SHALL return images inline and reject output path arguments.

#### Scenario: A capture specifies a host path

- **WHEN** the client calls capture with a path
- **THEN** the server returns an argument error

### Requirement: Comparison counts exact changes

The comparison SHALL count pixels that differ in any channel and optionally save a pair.

#### Scenario: A single blue channel changes

- **WHEN** the images differ in one pixel
- **THEN** the count is one and the bounds cover that pixel

#### Scenario: Transparent pixels and distant rows differ

- **WHEN** a colour changes behind zero alpha, a second pixel changes alpha and a third pixel changes several channels in the last row
- **THEN** the comparison counts three pixels, returns bounds that include all three and preserves both RGBA images in the saved pair

#### Scenario: Image sizes differ

- **WHEN** the two input dimensions differ
- **THEN** comparison fails without writing a pair

### Requirement: The film page controls time

Recording SHALL await each frame at its index divided by the requested rate and publish the movie only after the encoder succeeds.

#### Scenario: A page renders 24 distinct frames

- **WHEN** a client records at 30 frames per second
- **THEN** the video decodes to all 24 frames in order at the requested rate

#### Scenario: Rendering fails on the second frame

- **WHEN** the page throws during recording
- **THEN** an existing movie at the destination stays intact

### Requirement: Only an opted-in film may pause presentation

Recording MUST keep the page visible unless `window.render.canRunHidden` is true. After an opt-in render, the page MUST resume presentation on success or failure.

#### Scenario: A scene awaits a browser animation frame

- **WHEN** the page has not opted in and each render awaits an animation callback
- **THEN** the callback runs and the film contains each requested frame

#### Scenario: A hidden scene succeeds and then fails

- **WHEN** an opted-in scene completes one recording and throws during the next
- **THEN** the page can receive animation frames again after each recording

### Requirement: A stalled encoder cannot hold a recording open

Recording MUST bound each frame write and the final encoder wait using the session timeout. A failed recording MUST stop its encoder and discard its temporary output.

#### Scenario: An encoder never reads its input

- **WHEN** the input buffer fills and the write deadline expires
- **THEN** the agent sees that the encoder stopped reading and the encoder process has exited

#### Scenario: An encoder stalls after the last frame

- **WHEN** the encoder misses its exit deadline
- **THEN** the operation reports a finish timeout and reaps the child

#### Scenario: An encoder exits early or returns no movie

- **WHEN** FFmpeg stops while the worker is sending frames or exits successfully with an empty output
- **THEN** the old movie remains intact and the session can still inspect the page
