#!/bin/sh
# Installs everything the benchmarks compare, inside this folder. No package may run an install script of its own.
#   sh bench/suites/setup.sh            all ten tools, about 2 GB
#   sh bench/suites/setup.sh engines    only what matrix.mjs needs: Playwright and Flashwright
set -e
cd "$(dirname "$0")"
quiet="--ignore-scripts --no-audit --no-fund --no-package-lock --loglevel=error"
for tool in playwright flashwright; do npm install --prefix "engines/$tool" $quiet; done
# Playwright's Chromium, whole and without a window. Bonker and Flashwright use the same files.
node engines/playwright/node_modules/@playwright/test/cli.js install chromium
# WebKit and Firefox for `sh bench/suites/setup.sh browsers`, where each tool that can drive them gets the build it was made for.
if [ "$1" = browsers ]; then
  for tool in playwright flashwright; do node engines/$tool/node_modules/@playwright/test/cli.js install --with-deps webkit firefox; done
  exit 0
fi
[ "$1" = engines ] && exit 0
for tool in frameworks/*/package.json; do npm install --prefix "$(dirname "$tool")" $quiet; done
CYPRESS_CACHE_FOLDER="$PWD/frameworks/cypress/node_modules/.cypress-cache" node frameworks/cypress/node_modules/cypress/bin/cypress install
# ChromeDriver has to be the same version as the browser.
version=$(node -e "import('./browsers.mjs').then(async (b) => console.log((await import('node:child_process')).execFileSync(b.wholeChrome(), ['--version'], { encoding: 'utf8' }).match(/[\d.]{9,}/)[0]))")
node frameworks/puppeteer/node_modules/@puppeteer/browsers/lib/main-cli.js install "chromedriver@$version" --path .browsers
