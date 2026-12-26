// How many tokens each command line makes an agent read for the same job, on the same pages.
//   node bench/agents/tokens.mjs [rounds] [part of a job's name]
// Only what an agent has to read counts: what a command prints, plus the snapshot file playwright-cli
// points to. Tokens are OpenAI's o200k, since Claude's tokenizer isn't public; the ratio is what matters.
// `npm install` in this folder brings agent-browser and playwright-cli. README.md has the rest.
import { execFile } from 'node:child_process'
import { appendFileSync, globSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encode } from 'gpt-tokenizer/encoding/o200k_base'

const here = import.meta.dirname
mkdirSync(join(here, 'out'), { recursive: true })
// Every tool is a program on its own, so none pays for a wrapper. BONKER and FLASHBROWSE name theirs.
const program = {
  bonker: process.env.BONKER ?? 'bonker',
  flashbrowse: process.env.FLASHBROWSE ?? 'flashbrowse',
}
const server = createServer((_, response) => {
  response.setHeader('content-type', 'text/html')
  response.end(readFileSync(join(here, 'rows.html')))
})
await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
const rows = `http://127.0.0.1:${server.address().port}/rows`

const bin = join(here, 'node_modules/.bin')
const shell = globSync(`${process.env.HOME}/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell`).sort().at(-1)
const cwd = mkdtempSync(join(tmpdir(), 'tok-'))
const env = {
  ...process.env,
  XDG_RUNTIME_DIR: cwd,
  BONKER_SESSION: 'tok',
  AGENT_BROWSER_EXECUTABLE_PATH: shell,
  CHROME_PATH: shell,
  FLASHBROWSE_NO_SANDBOX: '1',
}
const run = ([file, ...args]) =>
  new Promise((resolve) =>
    execFile(file, args, { cwd, env, maxBuffer: 1e8, timeout: 60000 }, (error, out, err) => {
      let text = out
      // After a click it prints what changed, so nobody has to read the file. After `open` they do.
      if (!out.includes('### Snapshot changes')) for (const found of out.matchAll(/\[Snapshot\]\((.+?\.yml)\)/g)) text += readFileSync(join(cwd, found[1]), 'utf8')
      resolve({ text: text + (error ? err : ''), bad: Boolean(error) })
    }),
  )

const bk = (...args) => [program.bonker, ...args]
const ab = (...args) => [join(bin, 'agent-browser'), '--session', 'tok', '--args', '--no-sandbox', ...args]
const pw = (...args) => [join(bin, 'playwright-cli'), '-s=tok', ...args]
const fb = (...args) => [program.flashbrowse, ...args]
const line = (text, words) => text.split('\n').find((each) => each.includes(words)) ?? ''

const pages = {
  'Hacker News': 'https://news.ycombinator.com/',
  'GitHub repo': 'https://github.com/microsoft/playwright',
  Wikipedia: 'https://en.wikipedia.org/wiki/Shiba_Inu',
  MDN: 'https://developer.mozilla.org/en-US/docs/Web/API/Element/animate',
}
const jobs = {}
for (const [name, url] of Object.entries(pages))
  jobs[`read ${name}`] = {
    // `open` shows the first 200 lines, so the whole page takes one command more.
    bonker: [bk('open', url), 'keep', bk('close')],
    'bonker --all': [bk('open', url), bk('look', '--all'), 'keep', bk('close')],
    'agent-browser': [ab('open', url), 'keep', ab('snapshot'), 'keep', ab('close')],
    'agent-browser -i': [ab('open', url), 'keep', ab('snapshot', '-i'), 'keep', ab('close')],
    'playwright-cli': [pw('open', url), 'keep', pw('close')],
    flashbrowse: [fb('open', url), 'keep'],
  }
const click = (snapshot) => [
  ab('open', rows),
  ab('snapshot', ...snapshot),
  (seen) => ab('click', `@${/ref=(e\d+)/.exec(line(seen, 'New order'))?.[1]}`),
  'keep',
  ab('snapshot', ...snapshot),
  'keep',
  ab('close'),
]
jobs['click among 400 rows'] = {
  bonker: [bk('open', rows), bk('click', 'New order'), 'keep', bk('close')],
  'agent-browser': click([]),
  'agent-browser -i': click(['-i']),
  'playwright-cli': [pw('open', rows), pw('click', "getByRole('button', { name: 'New order' })"), 'keep', pw('close')],
  flashbrowse: [
    fb('open', rows, '--session-id', 'tok'),
    (seen) => fb('act', /\d+/.exec(line(seen, 'New order'))?.[0] ?? '1', '--session-id', 'tok', '--action', 'click'),
    'keep',
    fb('close', '--session-id', 'tok'),
  ],
}

const rounds = Number(process.argv[2] ?? 1)
for (let round = 0; round < rounds; round++)
  for (const [job, tools] of Object.entries(jobs)) {
    if (process.argv[3] && !job.includes(process.argv[3])) continue
    for (const [tool, steps] of Object.entries(tools)) {
      let last = { text: '' }
      let kept = ''
      let bad = false
      for (const step of steps) {
        if (step === 'keep') {
          kept += last.text
          continue
        }
        last = await run(typeof step === 'function' ? step(last.text) : step)
        bad ||= last.bad
      }
      writeFileSync(join(here, 'out', `${job} ${tool}.txt`), kept)
      const row = { job, tool, tokens: encode(kept).length, characters: kept.length, bad }
      appendFileSync(join(here, 'tokens.jsonl'), `${JSON.stringify(row)}\n`)
      console.log(job.padEnd(22), tool.padEnd(18), String(row.tokens).padStart(7), 'tokens', bad ? 'FAILED' : '')
    }
  }
server.close()
