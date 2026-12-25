# Decisions

## One worker per session, 25 December 2026

Each job starts a fresh WebKit network session and keeps the view until the client closes.
This costs memory per concurrent job. A shared background service would need another
protocol for ownership, cancellation and idle cleanup.

## Keep the renderer separate from the encoder

WPE WebKit supplies browser input and pixels. FFmpeg handles colour conversion and H.264.
The film page controls time. A synchronous write finishes before WebKit releases its frame.
The screen capture path instead copies the pixels so it can compare them over time.

## Bound the FFmpeg stream, 25 December 2026

An ordinary pipe can block inside a frame write with no deadline. A Unix socket pair
lets the worker put a timeout on `sendall` and pass the other endpoint to FFmpeg
as standard input. The worker closes its copy of the reader immediately so it can
detect an encoder exit. Keeping the writer synchronous lets WebKit reclaim a frame
as soon as the kernel accepts it. There is no unbounded queue of 32 MiB frames.

## Let the scene choose whether it needs a visible view

WebKit also draws the display while exporting each requested frame. The launch
scene sets the entire SVG from time alone, so it can skip that display work.
An ordinary page may wait for an animation callback that never fires while hidden.
Only `window.render.canRunHidden = true` opts in, and the worker restores the view
even if rendering throws.

## Require a state check

A heading can change before the selected navigation link. Wait for both when both
matter. On twelve live page switches the selected link and main content matched each
time, but an unrelated theme indicator still changed. A stable crop is useful there.
