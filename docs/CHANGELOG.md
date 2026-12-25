# Changelog

## 25-12-2026

- `Browser.settled` and `page.js` follow a moving parent so a screenshot cannot keep the crop's starting position. `tests/test_browser.py` checks a 300-pixel slide.
- `Session.changes`, `png.py`, `_pixels.c` and the MCP tools return changed pixels. `bench/changes.py` checks each reconstructed frame against a full image.
- `media.record` pipes BGRA frames to FFmpeg. `film/render.sh` makes the 4K master and README demo without intermediate PNG files.
- `Session`, `View`, `cli.py` and `mcp.py` let agents inspect and test a trusted app on headless Linux. The examples, tests and benchmark logs cover the first alpha.
