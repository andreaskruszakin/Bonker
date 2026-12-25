# Cruncher for Linux

POC. Test whether a coding agent can inspect a trusted web app, activate controls, check the outcome and save a settled picture without Chrome. Measure a ten-step run both ways. Send raw frames to FFmpeg to avoid compressing and decoding a PNG for each frame.

- Native driver in cruncher/wpe.py. Verify trusted clicks, async JavaScript, 1× and 2× pixels and navigation failure.
- CLI and Python client. Keep one ephemeral view per session. Exercise stale targets, failures, deadlines, changing pixels and machine-readable output.
- Video. Decode the H.264 output and check count, dimensions and actual changes. Document how a page supplies deterministic frames.
- Launch. Show the data path and a repeatable comparison. Prepare an original silent film and a private MIT release candidate. Keep browser bundles and private assets out of the repo.
- Agent feedback. Send a lossless patch when a control changes. Reconstruct ten screenshots from their patches and compare each pixel against an independent capture. Measure the total bytes and elapsed time.

## Verified capture iteration

Profile first paint, encoding, trusted clicks and steady memory independently against the
merged alpha. Try ISA-L on the same filtered rows, including high-entropy photos, text,
gradients, large flat areas and small odd-width crops. Check decoded RGB against WebKit
and retain a compiler-free path. Time default and instant capture separately. Compare
output sizes, cold starts and CPU as well as repeat latency.

Keep timing runs serial. Run the browser suite on the installed package. Check the film
route separately against decoded reference frames at the same resolution and quality.
Record any environment that remains untested.

## Settled capture iteration

An idle 1600 × 900 dashboard triggers three synchronous repaints per screenshot.
Check whether we can skip the middle repaint when WebKit has no new presentation.
Keep two animation ticks and fresh pixels at both ends, including when the displayed
buffer lags behind the snapshot. Compare static, changed and continuously moving
pages. Repeat the installed builds on Debian and Ubuntu and measure the original
and candidate side by side on a clean runner.

## Linux film transfer

Compare a local Unix stream against the existing raw pipe and a PNG pipe. Feed all
three the same timed WebKit scene at 1080p60 and 4K60, with identical x264 settings.
Reject mismatches in decoded content, order or count. Measure elapsed time, process
CPU, sampled memory and movie size. Bound blocked writes and check that a failed
encoder is reaped before the worker reports the error.
Compare parked and visible rendering only for scenes that explicitly support
running hidden. Verify visibility is restored on success and failure.

## Real app verification

Keep two matching exports. Compare the second WebKit buffer in place before copying
it into Python, and retain the old bytes only on a full match. Check padded rows and
single-pixel changes. Profile the full app with normal motion, then repeat with the
system reduced-motion preference set before loading. Pages must see the preference
through both CSS and JavaScript. Keep the default unchanged.

## Pixel packing

The latest dashboard still spends time reordering BGRA bytes before PNG compression.
Compare CPU dispatch with a forced scalar build, including odd row widths and native
fallback. Require identical PNG bytes and matching decoded pixels across the whole
ten-step sequence. Discard cached output when it costs extra resident memory.

## Settled frame memory

Check whether a GLib reference to the first immutable snapshot saves a full
allocation during the next comparison. Test the last pixel, stride padding,
truncation and final release. Compare normal and reduced motion with the same
page and pixel references. Leave cache and tile settings alone unless they
improve the repeated workload. Keep an owned baseline for changed rectangles.
