// What a trace costs: `tests/api/parity.spec.ts` with traces off and on, in Bonker and in Playwright.
// node bench/traces.mjs <chromium|webkit> [turns] adds one row per run to bench/traces.jsonl.
// BEFORE=<folder> adds the same runs of another build of Bonker, to see what a change did to runs without a trace.
import { spawnSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const [, , engine = 'chromium', turns = '5'] = process.argv
const here = fileURLToPath(new URL('..', import.meta.url))
const common = ['--project', engine, '--workers', '1', '--reporter', 'dot', '--trace']
const bonker = (folder, trace) => [folder, ['dist/cli.js', 'test', 'parity.spec', ...common, trace]]
const playwright = (trace) => [here, ['node_modules/@playwright/test/cli.js', 'test', '-c', 'tests/playwright.config.ts', ...common, trace]]
const sets = {
  ...(process.env.BEFORE && { 'bonker-main-off': bonker(process.env.BEFORE, 'off') }),
  'bonker-off': bonker(here, 'off'), 'bonker-on': bonker(here, 'on'), 'playwright-off': playwright('off'), 'playwright-on': playwright('on'),
}
const names = Object.keys(sets)
// Each turn starts with the next one, so a busy minute on the machine is shared out.
for (let turn = 0; turn < Number(turns); turn++) for (let at = 0; at < names.length; at++) {
  const name = names[(at + turn) % names.length]
  const [cwd, args] = sets[name]
  const began = performance.now()
  const { status, stdout } = spawnSync(process.execPath, args, { cwd, encoding: 'utf8' })
  const row = JSON.stringify({ engine, name, turn, ms: Math.round(performance.now() - began), status, last: stdout.trim().split('\n').at(-1).trim() })
  process.stdout.write(`${row}\n`)
  appendFileSync(new URL('traces.jsonl', import.meta.url), `${row}\n`)
}
