// Packs Bonker, installs it in an empty project and runs the README's steps there, so a file that
// never made it into the package fails here and not on someone's machine. Each step is a command of
// its own in the system's shell, which on Windows goes through the `.cmd` files npm makes.
import { execSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const folder = mkdtempSync(join(tmpdir(), 'try bonker-'))
const run = (command, cwd = folder) => { console.log(`> ${command}`); execSync(command, { cwd, stdio: 'inherit', env: { ...process.env, BONKER_SESSION: `try-${process.pid}` } }) }
try {
  run(`npm pack --silent --ignore-scripts --pack-destination "${folder}"`, root)
  writeFileSync(join(folder, 'package.json'), '{ "private": true, "type": "module" }')
  run(`npm install --silent --no-audit --no-fund "./${readdirSync(folder).find((name) => name.endsWith('.tgz'))}"`)
  copyFileSync(join(root, 'examples/checkout.html'), join(folder, 'checkout.html'))
  for (const browser of ['chromium', 'webkit', 'firefox']) {
    run(`npx bonker open checkout.html --browser ${browser}`)
    try {
      run('npx bonker look')
      run('npx bonker fill Name Alex')
      run('npx bonker click "Place order"')
      run('npx bonker expect "Paid by Alex"')
      run(`npx bonker save tests/${browser}.spec.ts`)
      run(`npx bonker shot ${browser}.png`)
    } finally { run('npx bonker close') }
    if (!statSync(join(folder, `${browser}.png`)).size) throw new Error('The picture is empty')
  }
  // A test file written for Playwright, in a project that has no Playwright.
  mkdirSync(join(folder, 'tests'), { recursive: true })
  writeFileSync(join(folder, 'tests/page.spec.tsx'), `import { test, expect } from '@playwright/test'
enum Size { Small = 390 } // Node can't strip an enum, so this goes through esbuild
test('runs', async ({ page }) => { await page.setContent('<h1>Hi</h1>'); await expect(page.getByRole('heading')).toHaveText('Hi'); expect(Size.Small).toBe(390) })
`)
  run('npx bonker test')
  run('npx bonker test tests/page.spec.tsx --browser webkit')
} finally { rmSync(folder, { recursive: true, force: true, maxRetries: 10 }) }
