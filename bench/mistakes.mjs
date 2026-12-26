// How long twelve broken tests hold you up: `bench/mistakes/mistakes.spec.ts` in Bonker and in Playwright.
// node bench/mistakes.mjs [rounds] adds one row per run to bench/mistakes.jsonl.
import { spawnSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { fileURLToPath } from 'node:url'

const rounds = Number(process.argv[2] ?? 3)
const cwd = fileURLToPath(new URL('..', import.meta.url))
const common = ['test', '-c', 'bench/mistakes/playwright.config.ts', '--reporter', 'json']
const tools = [['bonker', 'dist/cli.js'], ['playwright', 'node_modules/@playwright/test/cli.js']]
for (let round = 0; round < rounds; round++) for (const [tool, cli] of round % 2 ? [...tools].reverse() : tools) {
  const began = performance.now()
  const { stdout } = spawnSync(process.execPath, [cli, ...common], { cwd, encoding: 'utf8', maxBuffer: 1 << 28 })
  const ms = Math.round(performance.now() - began)
  // A test that passes here would make its tool look fast for the wrong reason.
  const { unexpected, expected } = JSON.parse(stdout).stats
  const row = JSON.stringify({ tool, round, ms, failed: unexpected, passed: expected, load: Number(loadavg()[0].toFixed(1)) })
  process.stdout.write(`${row}\n`)
  appendFileSync(new URL('mistakes.jsonl', import.meta.url), `${row}\n`)
}
