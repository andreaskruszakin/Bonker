import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'bonker-browser'

// What an agent types. Each test has its own session, so they can run side by side.
const cli = fileURLToPath(new URL('../../dist/cli.js', import.meta.url))
const shell = (cwd: string, session: string) => (...args: string[]) => new Promise<{ code: number; text: string }>((resolve) => {
  execFile(process.execPath, [cli, ...args], { cwd, env: { ...process.env, BONKER_SESSION: session } }, (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, text: stdout + stderr }))
})

// An app that builds itself in the browser: blank when it loads, and full 400 ms later.
let colour = '#fff'
const app = `<div id="root"></div><script>setTimeout(() => {
  root.innerHTML = '<h1>Orders</h1><label>Name <input></label><button>Save</button><output></output>'
  document.querySelector('button').onclick = () => { document.querySelector('output').textContent = 'Saved for ' + document.querySelector('input').value }
}, 400)</script>`
let server: Server
let home = ''
test.beforeAll(async () => {
  server = createServer((request, response) => { response.setHeader('content-type', 'text/html'); response.end(request.url === '/blank' ? '<div></div>' : `<body style="background:${colour}">${app}`) })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  home = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
})
test.afterAll(() => { server.close() })
test.beforeEach(({ browserName }) => { test.skip(browserName !== 'chromium', 'the commands pick their own browser') })

test('open waits for an app that builds itself, and the session becomes a test', async ({}, info) => {
  const bonker = shell(info.outputDir, `open-${process.pid}`)
  await writeFile(info.outputPath('.keep'), '')
  try {
    const opened = await bonker('open', home)
    expect(opened.text).toContain('heading "Orders"')
    expect((await bonker('fill', 'Name', 'Ada')).code).toBe(0)
    expect((await bonker('click', 'Save')).text).toContain('Saved for Ada')
    expect((await bonker('expect', 'Saved for Ada')).code).toBe(0)
    expect((await bonker('expect', 'Deleted', '--timeout', '300')).code).toBe(1)
    await bonker('save', 'orders.spec.ts')
    expect(await readFile(info.outputPath('orders.spec.ts'), 'utf8')).toContain("getByRole('button', { name: 'Save'")
  } finally { await bonker('close') }
})

test('proof compares finished pages, and never calls two blank ones proof', async ({}, info) => {
  const bonker = shell(info.outputDir, `proof-${process.pid}`)
  await writeFile(info.outputPath('.keep'), '')
  colour = '#fff'
  await bonker('proof', 'before', home, '--widths', '390')
  expect((await bonker('proof', 'after')).text).toContain('no pixel changed')
  colour = '#cfe'
  expect((await bonker('proof', 'after')).text).toMatch(/\d% of the pixels changed/)
  const blank = `${home}blank`
  await bonker('proof', 'before', blank, '--widths', '390', '--out', 'empty', '--timeout', '1000')
  const { text } = await bonker('proof', 'after', '--out', 'empty')
  expect(text).toContain('both pictures are blank')
  expect(text).toContain('the page is still blank 1 s after it loaded')
})
