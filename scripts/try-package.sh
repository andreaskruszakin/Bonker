#!/usr/bin/env bash
# Packs Bonker, installs it in an empty project and runs the README's steps there, so a file that
# never made it into the package fails here and not on someone's machine.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
folder=$(mktemp -d)
trap 'rm -r "$folder"' EXIT
npm pack --silent --ignore-scripts --pack-destination "$folder" "$root" > /dev/null
cd "$folder"
echo '{ "private": true, "type": "module" }' > package.json
npm install --silent --no-audit --no-fund ./*.tgz
cp "$root/examples/checkout.html" .
export BONKER_SESSION="try-$$"
npx bonker open checkout.html
npx bonker fill Name Alex
npx bonker click "Place order"
npx bonker expect "Paid by Alex"
npx bonker save tests/checkout.spec.ts
npx bonker shot receipt.png
npx bonker close
test -s receipt.png
npx bonker test tests/checkout.spec.ts
# A test file written for Playwright, in a project that has no Playwright.
cat > tests/page.spec.tsx <<'TEST'
import { test, expect } from '@playwright/test'
enum Size { Small = 390 } // Node can't strip an enum, so this goes through esbuild
test('runs', async ({ page }) => { await page.setContent('<h1>Hi</h1>'); await expect(page.getByRole('heading')).toHaveText('Hi'); expect(Size.Small).toBe(390) })
TEST
npx bonker test tests/page.spec.tsx
