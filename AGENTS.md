# Bonker

Linux CLI, Python client and MCP stdio server for testing trusted web apps. A Python
worker drives a headless WPE WebKit view. Each session owns its worker and storage.

## Run

- Follow [README.md](README.md) to install WebKit, Python dependencies and FFmpeg.
- Develop with `python -m pip install -e .` and check the runtime with `bonker doctor`.
- Test with `python -m unittest discover -s tests -v`. Build with `uv build`.
- Validate the [behaviour spec](openspec/specs/linux-capture/spec.md) with
  `npx --yes @fission-ai/openspec@1.14.3 validate --specs --strict`.

## Decisions that hold

- Never bundle browsers, fonts, private design assets or FFmpeg. Keep the dashboard license.
- Test ABI changes against the pinned runtime. Keep the Pillow path working without a compiler.
- An instant capture skips readiness checks. Label benchmark modes and compare decoded pixels.
- Keep the master in `exports/` through Git LFS. The original film scene lives in `film/`.
- The repo is public under the MIT license since 25-12-2026. Uploading a package to PyPI still
  needs Andreas's decision.
- Quote a speed only next to what it was measured against. `bench/job.py` is the like-for-like
  comparison: a whole job, launch to exit, against Playwright as its docs show it.
