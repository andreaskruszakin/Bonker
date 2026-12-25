# Decisions

## One worker per session, 25 December 2026

Each job starts a fresh WebKit network session and keeps the view until the client closes.
This costs memory per concurrent job. A shared background service would need another
protocol for ownership, cancellation and idle cleanup.

## Keep the renderer separate from the encoder

WPE WebKit supplies browser input and pixels. FFmpeg handles colour conversion and H.264.
The film page controls time. A synchronous write finishes before WebKit releases its frame.
The screen capture path instead copies the pixels so it can compare them over time.

## Require a state check

A heading can change before the selected navigation link. Wait for both when both
matter. On twelve live page switches the selected link and main content matched each
time, but an unrelated theme indicator still changed. A stable crop is useful there.
