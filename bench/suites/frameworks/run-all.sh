#!/bin/sh
# Every published row: both layouts, with 1 and 4 workers.
# Usage: bench/suites/frameworks/run-all.sh [rounds]
set -e
cd "$(dirname "$0")"
for layout in grouped files; do for workers in 1 4; do LAYOUT=$layout node run.mjs $workers "${1:-15}"; done; done
