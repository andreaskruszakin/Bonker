// One command after another, the way an agent works in a shell: open a page, act, check, take a picture.
//   node bench/steps.mjs [rounds] [think]     `think` is how many milliseconds pass between two commands
//   AGENT_BROWSER=<its binary> node bench/steps.mjs [rounds]     adds Vercel's agent-browser
// The command lines take turns. Every command is a new process, as it is for an agent, and npx is left
// out everywhere. The size is what a command prints, since that is what the agent has to read.
import { execFile } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { loadavg, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const rounds = Number(process.argv[2] ?? 8)
const think = Number(process.argv[3] ?? 0)
const page = readFileSync(new URL('../examples/checkout.html', import.meta.url))
const server = createServer((_, response) => { response.setHeader('content-type', 'text/html'); response.end(page) })
await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
const url = `http://127.0.0.1:${server.address().port}/`

const tools = {
  bonker: {
    command: [fileURLToPath(new URL(`../dist/bonker-${process.platform}-${process.arch}`, import.meta.url))],
    steps: { open: ['open', url], fill: ['fill', 'Name', 'Alex'], click: ['click', 'Place order'], check: ['expect', 'Paid by Alex'], picture: ['shot', 'paid.png', '--scale', '1'], close: ['close'] },
  },
  // `open` and `click` print the name of a file with the page in it, so what is in that file counts as read.
  playwright: {
    command: [process.execPath, createRequire(import.meta.url).resolve('@playwright/test/cli'), 'cli', '-s=bench'],
    steps: { open: ['open', url], fill: ['fill', "getByLabel('Name')", 'Alex'], click: ['click', "getByRole('button', { name: 'Place order' })"], check: ['find', 'Paid by Alex'], picture: ['screenshot'], close: ['close'] },
  },
  // Its `open` doesn't show the page, so it needs one command more to learn what to act on.
  ...(process.env.AGENT_BROWSER && { 'agent-browser': {
    command: [process.env.AGENT_BROWSER, '--session', 'bench', '--args', '--no-sandbox'],
    steps: { open: ['open', url], look: ['snapshot', '-i'], fill: (page) => ['fill', refOf(page, 'textbox'), 'Alex'], click: (page) => ['click', refOf(page, 'Place order')], check: ['wait', '--text', 'Paid by Alex'], picture: ['screenshot', 'paid.png'], close: ['close'] },
  } }),
}
const refOf = (page, words) => /ref=(e\d+)/.exec(page.split('\n').find((line) => line.includes(words)) ?? '')[1]
const { chromium } = await import('@playwright/test')
const browser = chromium.executablePath().replace(/chromium-(\d+)\/chrome-linux64\/chrome$/, 'chromium_headless_shell-$1/chrome-headless-shell-linux64/chrome-headless-shell')
const run = ([file, ...args], cwd, env) => new Promise((resolve, reject) => {
  const start = performance.now()
  execFile(file, args, { cwd, env }, (error, stdout, stderr) => (error ? reject(new Error(`${args.join(' ')}: ${stderr || stdout}`)) : resolve({ ms: performance.now() - start, text: stdout })))
})
const names = Object.keys(tools)
for (let round = 0; round < rounds; round++) for (let turn = 0; turn < names.length; turn++) {
  const name = names[(turn + round) % names.length]
  const { command, steps } = tools[name]
  const cwd = mkdtempSync(join(tmpdir(), 'steps-'))
  const env = { ...process.env, XDG_RUNTIME_DIR: cwd, BONKER_SESSION: 'bench', AGENT_BROWSER_EXECUTABLE_PATH: browser }
  const row = { tool: name, load: Number(loadavg()[0].toFixed(1)), think, ms: {}, read: 0 }
  let seen = ''
  for (const [step, args] of Object.entries(steps)) {
    if (think) await new Promise((next) => setTimeout(next, think))
    const { ms, text } = await run([...command, ...(typeof args === 'function' ? args(seen) : args)], cwd, env)
    if (step === 'look') seen = text
    row.ms[step] = Math.round(ms)
    const file = /\[Snapshot\]\((.+?\.yml)\)/.exec(text)?.[1]
    row.read += text.length + (file ? readFileSync(join(cwd, file), 'utf8').length : 0)
    if (step === 'check' && !text.includes('Paid by Alex')) throw new Error(`${name} did not find the receipt: ${text}`)
  }
  row.total = Object.values(row.ms).reduce((sum, ms) => sum + ms, 0)
  appendFileSync(new URL('./steps.jsonl', import.meta.url), `${JSON.stringify(row)}\n`)
  console.log(name.padEnd(13), String(row.total).padStart(6), 'ms', JSON.stringify(row.ms), row.read, 'characters')
  rmSync(cwd, { recursive: true, force: true })
}
server.close()
