// One command after another, the way an agent works in a shell: open a page, act, check, take a picture.
//   node bench/steps.mjs [rounds]
// The two command lines take turns. Every command is a new process, as it is for an agent, and npx is left
// out on both sides. The size is what a command prints, since that is what the agent has to read.
import { execFile } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { loadavg, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const rounds = Number(process.argv[2] ?? 8)
const page = readFileSync(new URL('../examples/checkout.html', import.meta.url))
const server = createServer((_, response) => { response.setHeader('content-type', 'text/html'); response.end(page) })
await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
const url = `http://127.0.0.1:${server.address().port}/`

const tools = {
  bonker: {
    command: [fileURLToPath(new URL('../dist/cli.js', import.meta.url))],
    steps: { open: ['open', url], fill: ['fill', 'Name', 'Alex'], click: ['click', 'Place order'], check: ['expect', 'Paid by Alex'], picture: ['shot', 'paid.png', '--scale', '1'], close: ['close'] },
  },
  // `open` and `click` print the name of a file with the page in it, so what is in that file counts as read.
  playwright: {
    command: [createRequire(import.meta.url).resolve('@playwright/test/cli'), 'cli', '-s=bench'],
    steps: { open: ['open', url], fill: ['fill', "getByLabel('Name')", 'Alex'], click: ['click', "getByRole('button', { name: 'Place order' })"], check: ['find', 'Paid by Alex'], picture: ['screenshot'], close: ['close'] },
  },
}
const run = (args, cwd, env) => new Promise((resolve, reject) => {
  const start = performance.now()
  execFile(process.execPath, args, { cwd, env }, (error, stdout, stderr) => (error ? reject(new Error(`${args.slice(1).join(' ')}: ${stderr || stdout}`)) : resolve({ ms: performance.now() - start, text: stdout })))
})
for (let round = 0; round < rounds; round++) for (const name of round % 2 ? ['playwright', 'bonker'] : ['bonker', 'playwright']) {
  const { command, steps } = tools[name]
  const cwd = mkdtempSync(join(tmpdir(), 'steps-'))
  const env = { ...process.env, XDG_RUNTIME_DIR: cwd, BONKER_SESSION: 'bench' }
  const row = { tool: name, load: Number(loadavg()[0].toFixed(1)), ms: {}, read: 0 }
  for (const [step, args] of Object.entries(steps)) {
    const { ms, text } = await run([...command, ...args], cwd, env)
    row.ms[step] = Math.round(ms)
    const file = /\[Snapshot\]\((.+?\.yml)\)/.exec(text)?.[1]
    row.read += text.length + (file ? readFileSync(join(cwd, file), 'utf8').length : 0)
    if (step === 'check' && !text.includes('Paid by Alex')) throw new Error(`${name} did not find the receipt: ${text}`)
  }
  row.total = Object.values(row.ms).reduce((sum, ms) => sum + ms, 0)
  appendFileSync(new URL('./steps.jsonl', import.meta.url), `${JSON.stringify(row)}\n`)
  console.log(name.padEnd(11), String(row.total).padStart(6), 'ms', JSON.stringify(row.ms), row.read, 'characters')
  rmSync(cwd, { recursive: true, force: true })
}
server.close()
