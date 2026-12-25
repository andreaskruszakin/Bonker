# Decisions

## One worker per session, 25 December 2026

Each job starts a fresh WebKit network session and keeps the view until the client closes.
This costs memory per concurrent job. A shared background service would need another
protocol for ownership, cancellation and idle cleanup.

## Leave the display policy up to each job

WPE normally forces compositing, which keeps display buffers alive even while
an agent only reads page state. `--low-memory` clears `ForceCompositingMode` on
the session's own view before loading a page. WebKit can still composite layers
when needed. Canvas, WebGL, resolution and motion settings stay available.

Without forced compositing, WebKit can paint without a `buffer-rendered` signal.
The first experiment missed a background alternating between two colours because
the first and third exports matched. Low-memory sessions check the middle export
on every settled capture and restart after any change. This costs time on pages that
already look still, so the existing display policy stays the default.

## Keep the renderer separate from the encoder

WPE WebKit supplies browser input and pixels. FFmpeg handles colour conversion and H.264.
The film page controls time. A synchronous write finishes before WebKit releases its frame.
Instant screenshots encode while WebKit owns the pixels too. For settled screenshots
the worker keeps a reference to WebKit's immutable bytes until the comparison and
encoding finish.

## Pack large flat screenshots in strips

Packing one 4K frame into RGB used another 23.7 MiB before compression. The worker
now feeds whole rows to one zlib-ng stream in batches of at most 256 KiB. It chooses
the encoder from samples across the full image before packing the first row. A detailed
band halfway down the page cannot change the filter or break the stream.

Below two million pixels, small batches sometimes took more CPU than packing the frame
in one pass. Those images keep the previous path. The cutoff is a choice for the tested
Linux CPU. Neither path skips a pixel or reuses a screenshot.

## Keep one copy of the last patch frame

An agent can ask for a patch long after WebKit has released the image. Holding a
native reference across calls increased CPU in our first trial. The worker now
owns one baseline. It compares the new export against that baseline and encodes the
changed rectangle while the export is alive. After encoding succeeds, one copy
updates the rows from the first through the last change. Copying whole rows keeps
the update in one operation, even when the rectangle is only a few pixels wide.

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
