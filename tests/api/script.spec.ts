import { execFile } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { expect, test } from 'bonker-browser'

// A script written for Playwright, started with `bonker run`. Only a page of Bonker's has `track`.

const cli = fileURLToPath(new URL('../../dist/cli.js', import.meta.url))
const installed = createRequire(import.meta.url).resolve('@playwright/test/package.json').replace(/package\.json$/, '')
const bonker = (cwd: string, ...args: string[]) => new Promise<{ code: number; text: string }>((resolve) => {
  execFile(process.execPath, [cli, ...args], { cwd }, (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, text: (stdout + stderr).trim() }))
})
const visit = `const browser = await chromium.launch()
const page = await browser.newPage()
await page.setContent('<h1>Checkout</h1>')
console.log(await page.textContent('h1'), typeof page.track)
await browser.close()`

const ways: [string, string, string][] = [
  ['by its name', 'visit.mjs', `import { chromium } from 'playwright'\n${visit}`],
  ['by the file it is installed at', 'visit.mjs', `import { chromium } from ${JSON.stringify(`${installed}index.mjs`)}\n${visit}`],
  ['by the address of that file', 'visit.mjs', `const { chromium } = await import(${JSON.stringify(pathToFileURL(`${installed}index.mjs`).href)})\n${visit}`],
  ['by its folder, with require', 'visit.cjs', `const { chromium } = require(${JSON.stringify(installed.slice(0, -1))});\n(async () => {\n${visit}\n})()`],
  ['in TypeScript', 'visit.ts', `import { chromium, type Page } from 'playwright'\n${visit.replace('const page', 'const page: Page')}`],
]
for (const [name, file, code] of ways) test(`a script that imports Playwright ${name} runs on Bonker`, async ({ browserName }, info) => {
  test.skip(browserName !== 'chromium', 'the script picks its own browser')
  await writeFile(info.outputPath(file), code)
  expect(await bonker(info.outputPath(), 'run', file)).toEqual({ code: 0, text: 'Checkout function' })
})

test('the script gets its arguments and gives its exit code', async ({}, info) => {
  await writeFile(info.outputPath('say.mjs'), 'console.log(process.argv.slice(2).join(" ")); process.exitCode = 3')
  expect(await bonker(info.outputPath(), 'run', 'say.mjs', '--help', 'two words')).toEqual({ code: 3, text: '--help two words' })
})

test('a script that is not there, or none, is one sentence', async ({}, info) => {
  expect(await bonker(info.outputPath(), 'run', 'gone.mjs')).toEqual({ code: 1, text: `${info.outputPath('gone.mjs')} does not exist` })
  expect(await bonker(info.outputPath(), 'run')).toEqual({ code: 1, text: 'bonker run needs a script: bonker run record.mjs' })
})
