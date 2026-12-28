import { execFile } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { expect, test } from 'bonker-browser'

// How Bonker finds and reads a project's files, and how it points back at them. Paths are where
// systems differ most, so the folder has a space in it and the config is written with forward slashes.
const cli = resolve(import.meta.dirname, '../../dist/cli.js')
const files = {
  'playwright.config.ts': `import { defineConfig } from '@playwright/test'\nexport default defineConfig({ testDir: './specs', testMatch: '**/shop/*.check.ts', testIgnore: '**/shop/old*', outputDir: 'out', reporter: 'list' })`,
  'tsconfig.json': `{ "compilerOptions": { "paths": { "@lib/*": ["./lib/*"] } } }`,
  'lib/sum.ts': `export enum Start { Zero = 0 }\nexport const sum = (...all: number[]): number => all.reduce((a, b) => a + b, Start.Zero)`,
  'specs/shop/name.ts': `export const name: string = 'Ada'`,
  'specs/shop/old.check.ts': `throw new Error('ignored files are not read')`,
  'specs/shop/cart.check.ts': `import { test, expect } from '@playwright/test'
import { sum } from '@lib/sum'
import { name } from './name'

test('adds up', () => { expect(sum(1, 1)).toBe(2); expect(name).toBe('Ada') })
test('is wrong', () => {
  expect(sum(1, 1)).toBe(3)
})
`,
}
test('a project is read from its own paths, and a failure points at the line', async ({ browserName }, info) => {
  test.skip(browserName !== 'chromium', 'no browser takes part')
  const folder = info.outputPath('my project')
  for (const [path, text] of Object.entries(files)) { await mkdir(join(folder, path, '..'), { recursive: true }); await writeFile(join(folder, path), text) }
  const bonker = (...args: string[]) => new Promise<{ code: number; text: string }>((done) => { execFile(process.execPath, [cli, 'test', ...args], { cwd: folder, env: { ...process.env, NO_COLOR: '1' } }, (error, stdout, stderr) => done({ code: error ? Number(error.code) : 0, text: stdout + stderr })) })
  const { code, text } = await bonker('specs/shop')
  expect(text).toContain('1 passed')
  expect(text).toContain('1 failed')
  expect(text).toContain('> 7 |   expect(sum(1, 1)).toBe(3)')
  expect(text).toMatch(/at .*specs\/shop\/cart\.check\.ts:7:\d+/)
  expect(text).not.toContain('file:')
  expect(code).toBe(1)
  // The place it prints is written from where the command ran, so it can be opened, and given back to run that test alone.
  const place = `${join('specs', 'shop', 'cart.check.ts')}:5:1`
  expect(text).toContain(`${place} › adds up`)
  expect((await bonker(place)).text).toContain('1 passed')
})
