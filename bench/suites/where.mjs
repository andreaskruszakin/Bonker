/**
 * Where the time goes in one test: the 24 TodoMVC tests of `frameworks/`, in the whole Chrome with one worker.
 *
 *   node bench/suites/where.mjs [rounds]
 *
 * Prints the middle run of each tool, in milliseconds per test, and writes where.json. The tools take turns.
 */
import { spawn } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { cpus, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { applicationCorpusDirectory, loadApplicationCorpus, startApplicationServer } from './application-corpus.mjs'
import { wholeChrome } from './browsers.mjs'

process.env.LAYOUT = 'grouped'
const { generate } = await import('./frameworks/generate.mjs')

const rounds = Number(process.argv[2] ?? 11)
const here = import.meta.dirname
const root = resolve(here, '../..')
const checkout = process.env.BONKER_DIR ? resolve(process.env.BONKER_DIR) : root
const installed = (name) => ['index.mjs', 'cli.js'].map((file) => join(here, 'frameworks', name, 'node_modules/@playwright/test', file))
const tools = { playwright: installed('playwright'), flashwright: installed('flashwright'), bonker: [join(checkout, 'dist/index.js'), join(checkout, 'dist/cli.js')] }

// Outside the repository, because Playwright loads a helper twice when it lies in a package with modules of its own.
const work = mkdtempSync(join(tmpdir(), 'bonker-where-'))
writeFileSync(join(work, 'package.json'), '{ "type": "module" }')
cpSync(join(here, 'stopwatch.mjs'), join(work, 'stopwatch.mjs'))
for (const tool of Object.keys(tools)) {
  await generate(tool)
  const from = join(here, 'frameworks', tool)
  mkdirSync(join(work, tool, 'tests'), { recursive: true })
  const copy = (file, up) => writeFileSync(join(work, tool, file), readFileSync(join(from, file), 'utf8').replace(`'@playwright/test'`, `'${up}/stopwatch.mjs'`))
  copy('playwright.config.ts', '..')
  for (const file of readdirSync(join(from, 'tests')).filter((name) => name.endsWith('.ts'))) copy(`tests/${file}`, '../..')
}

const server = await startApplicationServer(await loadApplicationCorpus(applicationCorpusDirectory('todomvc')))
const notes = join(work, 'notes.jsonl')
for (let round = 0; round < rounds; round++) {
  const order = Object.keys(tools)
  for (const tool of [...order.slice(round % 3), ...order.slice(0, round % 3)]) {
    const [pack, cli] = tools[tool]
    const env = { ...process.env, APP_URL: server.url, CHROME_PATH: wholeChrome(), WORKERS: '1', CI: '1', TOOL: tool, TOOL_PACKAGE: pack, STOPWATCH: notes, FLASHWRIGHT_SESSION: '0' }
    const run = spawn(process.execPath, [cli, 'test', '--workers=1'], { cwd: join(work, tool), env, stdio: ['ignore', 'pipe', 'pipe'] })
    let said = ''
    for (const stream of [run.stdout, run.stderr]) stream.on('data', (text) => { said += text })
    if (await new Promise((done) => run.on('close', done))) throw new Error(`${tool} failed:\n${said}`)
  }
}
const middle = (list) => list.sort((a, b) => a - b)[list.length >> 1]
const all = readFileSync(notes, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
const table = Object.fromEntries(Object.keys(tools).map((tool) => {
  const runs = all.filter((run) => run.tool === tool)
  return [tool, Object.fromEntries(['page', 'open', 'act', 'check'].map((kind) => [kind, Math.round(middle(runs.map((run) => run[kind])) * 10) / 10]))]
}))
console.table(table)
rmSync(work, { recursive: true })
writeFileSync(join(here, 'where.json'), `${JSON.stringify({ date: new Date().toISOString(), rounds, tests: all[0].tests, machine: `${cpus()[0].model.trim()}, ${cpus().length} cores`, ms: table }, null, 1)}\n`)
process.exit(0)
