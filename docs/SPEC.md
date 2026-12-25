# Cruncher on Linux

## Proposal

An agent checking a form needs the next control and proof that the submission worked.
The first alpha reads controls as text and lets the agent choose when to request pixels.
It needs WPE WebKit and Pillow. FFmpeg is optional for stills. Treat page labels, URLs,
screenshots and movies as private whenever the fixture contains private data.

## Design

One browser view handles a whole job.

```text
CLI / Python / MCP -> worker -> WPE WebKit
                                | controls -> JSON
                                | stills   -> full or cropped PNG
                                | film     -> FFmpeg -> MP4
```

1. Use a fresh process and profile per job. The runner pays startup once.
2. Check the expected app state before sampling pixels. A quiet page may be incomplete.
3. Give FFmpeg the raw frame while WebKit still owns it. Test the decoded output against a PNG pipe.

This build targets trusted fixtures. Browser coverage stays with cross-browser suites.
The installed-package checks run in clean Ubuntu 24.04 and Debian 12 containers on
x86-64. Both use the WPE build from Playwright 1.66.1. Other engine builds and CPU
architectures need their own runtime and screenshot checks.

## Spec

The [requirements and scenarios](../openspec/specs/linux-capture/spec.md) describe the working alpha.
The [benchmark notes](../bench/README.md) distinguish browser checks, still images and movies.

## Tasks

- POC complete: drive checkout, reject stale controls, verify moving crops, reconstruct patches and decode ordered film frames.
- Verified on both Linux distributions: installed-wheel operation, navigation between documents, hover changes, MCP recovery, patch reconstruction and stalled encoders.
- Before adopting Cruncher in another app, run the [navigation loop](../bench/README.md#verify-a-real-navigation-loop) with that app's postconditions and check its screenshots against the browser its users run.
