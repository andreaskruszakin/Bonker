#!/usr/bin/env bash
# Run from the repository root with Inter installed.
set -euo pipefail
master=exports/bonker-12s.mp4
python bench/launch.py
bonker record film/index.html --width 1920 --height 1080 --scale 2 --fps 60 --frames 720 -o "$master"
ffmpeg -v error -y -i "$master" -filter_complex \
  'fps=15,scale=800:450:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle' \
  -loop 0 assets/demo.gif
