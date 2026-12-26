// Four commands every one of these tools has: open a page, fill a field, press a button, close.
// The tools take turns, so a busy moment on the machine hits all of them.
//   node bench/agents/time.mjs [rounds]
import { execFile } from 'node:child_process'
import { appendFileSync, globSync, mkdtempSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { loadavg, tmpdir } from 'node:os'
import { join } from 'node:path'
import { encode } from 'gpt-tokenizer/encoding/o200k_base'

const here = import.meta.dirname
const server = createServer((_, response) => {
  response.setHeader('content-type', 'text/html')
  response.end(readFileSync(join(here, '../../examples/checkout.html')))
})
await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
// Every tool is a program on its own, so none pays for a wrapper. BONKER and FLASHBROWSE name theirs.
const program = {
  bonker: process.env.BONKER ?? 'bonker',
  flashbrowse: process.env.FLASHBROWSE ?? 'flashbrowse',
}
const url = `http://127.0.0.1:${server.address().port}/`
const shell = globSync(`${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell`).sort().at(-1)
const bin = join(here, 'node_modules/.bin')
const ab = (...args) => [globSync(join(here, 'node_modules/agent-browser/bin/agent-browser-linux-x64'))[0], '--session', 'race', '--args', '--no-sandbox', ...args]
const pw = (...args) => [join(bin, 'playwright-cli'), '-s=race', ...args]
const fb = (...args) => [program.flashbrowse, ...args]
const bk = (...args) => [program.bonker, ...args]
const refOf = (text, words) => /ref=(e\d+)/.exec(text.split('\n').find((line) => line.includes(words)) ?? '')?.[1]
const idOf = (text, words) => /\[(\d+)\]/.exec(text.split('\n').find((line) => line.includes(words)) ?? '')?.[1]
const tools = {
  bonker: [bk('open', url), bk('fill', 'Name', 'Alex'), bk('click', 'Place order'), bk('close')],
  // Its `open` doesn't show the page, so it needs `snapshot` to learn what to act on.
  'agent-browser': [ab('open', url), ab('snapshot', '-i'), (seen) => ab('fill', `@${refOf(seen, 'textbox')}`, 'Alex'), (_, all) => ab('click', `@${refOf(all[1], 'Place order')}`), ab('snapshot'), ab('close')],
  flashbrowse: [fb('open', url, '--session-id', 'race'), (seen) => fb('act', idOf(seen, 'Textbox'), '--session-id', 'race', '--action', 'fill', '--value', 'Alex'), (seen) => fb('act', idOf(seen, 'Place order'), '--session-id', 'race'), fb('close', '--session-id', 'race')],
  'playwright-cli': [pw('open', url), pw('fill', "getByLabel('Name')", 'Alex'), pw('click', "getByRole('button', { name: 'Place order' })"), pw('close')],
}
const names = Object.keys(tools)
const rounds = Number(process.argv[2] ?? 8)
for (let round = 0; round < rounds; round++)
  for (let turn = 0; turn < names.length; turn++) {
    const tool = names[(turn + round) % names.length]
    const cwd = mkdtempSync(join(tmpdir(), 'race-'))
    const env = { ...process.env, XDG_RUNTIME_DIR: cwd, BONKER_SESSION: 'race', AGENT_BROWSER_EXECUTABLE_PATH: shell, CHROME_PATH: shell, FLASHBROWSE_NO_SANDBOX: '1' }
    const said = []
    let ms = 0
    for (const step of tools[tool]) {
      const [file, ...args] = typeof step === 'function' ? step(said.at(-1), said) : step
      const start = performance.now()
      let text = await new Promise((resolve, reject) => execFile(file, args, { cwd, env, timeout: 30000 }, (error, out, err) => (error ? reject(new Error(`${tool} ${args.join(' ')}: ${err || out}`)) : resolve(out))))
      ms += performance.now() - start
      if (!text.includes('### Snapshot changes')) for (const found of text.matchAll(/\[Snapshot\]\((.+?\.yml)\)/g)) text += readFileSync(join(cwd, found[1]), 'utf8')
      said.push(text)
    }
    if (!said.join('').includes('Paid by Alex')) throw new Error(`${tool} never showed the receipt:\n${said.join('\n')}`)
    const row = { tool, ms: Math.round(ms), tokens: encode(said.join('')).length, load: Math.round(loadavg()[0]) }
    appendFileSync(join(here, 'time.jsonl'), `${JSON.stringify(row)}\n`)
  }
server.close()
const rows = readFileSync(join(here, 'time.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line))
const middle = (list) => list.sort((a, b) => a - b)[Math.floor(list.length / 2)]
for (const tool of names) {
  const own = rows.filter((row) => row.tool === tool)
  console.log(tool.padEnd(16), String(middle(own.map((row) => row.ms))).padStart(6), 'ms', String(middle(own.map((row) => row.tokens))).padStart(6), 'tokens', own.length, 'rounds, all ms:', own.map((row) => row.ms).sort((a, b) => a - b).join(' '))
}
