// Settings in a project's config, read by running Bonker on a small project of its own.
import { execFile } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'bonker'

const cli = join(process.cwd(), 'dist/cli.js')
const bonker = (folder: string, ...args: string[]) => new Promise<{ code: number; out: string }>((resolve) => {
  execFile(process.execPath, [cli, 'test', '--reporter', 'list', ...args], { cwd: folder }, (error, out, err) => resolve({ code: Number(error?.code ?? 0), out: out + err }))
})
const project = (folder: string, config: object) => {
  const files: Record<string, string> = {
    'playwright.config.ts': `export default ${JSON.stringify(config)}`,
    'shared/price.ts': 'export const price: number = 30\n',
    'other/price.ts': 'export const price: number = 45\n',
    'e2e/tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '@shop/*': ['./nowhere/*'] } } }),
    'tsconfig.test.json': JSON.stringify({ compilerOptions: { paths: { '@shop/*': ['./shared/*'] } } }),
    'tsconfig.other.json': JSON.stringify({ compilerOptions: { paths: { '@shop/*': ['./other/*'] } } }),
    'e2e/price.spec.ts': `import { test } from '@playwright/test'\nimport { price } from '@shop/price'\ntest('costs ' + price, () => {})\n`,
  }
  for (const [name, text] of Object.entries(files)) { mkdirSync(join(folder, name, '..'), { recursive: true }); writeFileSync(join(folder, name), text) }
}

test('tsconfig in the config is the one file import paths are read from', async ({}, info) => {
  const folder = info.outputPath('shop')
  project(folder, { testDir: 'e2e', tsconfig: './tsconfig.test.json' })
  const plain = await bonker(folder)
  expect(plain.out).toContain('costs 30')
  expect(plain.code).toBe(0)
  const flag = await bonker(folder, '--tsconfig', 'tsconfig.other.json')
  expect(flag.out).toContain('costs 45')
  const gone = await bonker(folder, '--tsconfig', 'tsconfig.gone.json')
  expect(gone.code).not.toBe(0)
  expect(gone.out).toContain('tsconfig.gone.json does not exist')
})
test('a setting nothing reads is named once, and the tests still run', async ({}, info) => {
  const folder = info.outputPath('shop')
  project(folder, { testDir: 'e2e', tsconfig: './tsconfig.test.json', captureGitInfo: { diff: true } })
  const { code, out } = await bonker(folder)
  expect(out.match(/The config sets captureGitInfo, which Bonker does not have yet/g)).toHaveLength(1)
  expect(code).toBe(0)
})
