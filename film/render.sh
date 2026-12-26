#!/usr/bin/env bash
# Run from the repository root after `pnpm build`.
set -euo pipefail
master=exports/bonker-15s.mp4
node bench/report.mjs
node film/render.mjs "$master"
ffmpeg -v error -y -i "$master" -filter_complex \
  'fps=15,scale=800:450:flags=lanczos+accurate_rnd+full_chroma_int+full_chroma_inp,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle' \
  -loop 0 assets/demo.gif
