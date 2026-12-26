import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { createServer as createSocket, type AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'bonker-browser'
import { said, socketOf } from '../../src/agent/remote.ts'
import { decodePng } from '../../src/media/png.ts'

// What an agent types, through the program it starts on this system. Each test has its own session, so they
// can run side by side.
const cli = fileURLToPath(new URL('../../dist/cli.js', import.meta.url))
const starter = fileURLToPath(new URL(`../../dist/bonker-${process.platform}-${process.arch}`, import.meta.url))
const ways = { node: [process.execPath, cli], ...(existsSync(starter) && { starter: [starter] }) }
type Env = Record<string, string | undefined>
const type = ([program, ...before]: string[], cwd: string, args: string[], env: Env) => new Promise<{ code: number; text: string }>((resolve) => {
  execFile(program!, [...before, ...args], { cwd, env: { ...process.env, ...env } as NodeJS.ProcessEnv }, (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, text: stdout + stderr }))
})
const shell = (cwd: string, session: string) => (...args: string[]) => type(ways.starter ?? ways.node, cwd, args, { BONKER_SESSION: session })

// An app that builds itself in the browser: blank when it loads, and full 400 ms later.
let colour = '#fff'
const app = `<div id="root"></div><script>setTimeout(() => {
  root.innerHTML = '<h1>Orders</h1><label>Name <input></label><button>Save</button><output></output>'
  document.querySelector('button').onclick = () => { document.querySelector('output').textContent = 'Saved for ' + document.querySelector('input').value }
}, 400)</script>`
// A page that scrolls inside a box of its own, as many apps do.
const long = `<body style="margin:0"><div style="height:100vh;overflow:auto;scroll-behavior:smooth"><h1>Top</h1><a href="#end">Go to prices</a><div style="height:6000px"></div><section id="end" style="height:100vh;background:#0a0"><h2>Prices</h2></section></div>`
// A script moves the box for 600 ms, so the browser knows of no animation. The page has been still for a while before.
const slide = `<body style="margin:0"><button style="margin-top:200px">Slide</button><div id="box" style="position:absolute;left:0;top:0;width:100px;height:100px;background:#0a0"></div><script>
  document.querySelector('button').onclick = () => { const from = performance.now(); const step = (now) => { const t = Math.min(1, (now - from) / 600); box.style.left = 300 * t + 'px'; if (t < 1) requestAnimationFrame(step) }; requestAnimationFrame(step) }</script>`
// Its theme shifts a colour on the root for as long as the page is open, which brings nothing.
const late = `<script>setInterval(() => { document.documentElement.style.setProperty('--mix', Math.random()) }, 300)</script><button onclick="fetch('/slow').then((answer) => answer.text()).then((text) => { document.querySelector('#more').innerHTML = '<button>' + text + '</button>' })">Load</button><button disabled>Pay</button><div id="more"></div>`
// An app inside a web component, which arrives a moment after the page: it counts down, and then there is a button.
const component = `<h1>Files</h1><script>setTimeout(() => customElements.define('file-list', class extends HTMLElement {
  connectedCallback() {
    const inside = this.attachShadow({ mode: 'open' })
    let left = 12
    const count = setInterval(() => { inside.innerHTML = left ? '<p>' + left + ' left</p>' : '<button>Download</button>'; if (!left--) clearInterval(count) }, 400)
  }
}), 1000)</script><file-list></file-list>`
let server: Server
let home = ''
test.beforeAll(async () => {
  server = createServer((request, response) => { if (request.url === '/slow') { setTimeout(() => response.end('Next'), 3000); return } response.setHeader('content-type', 'text/html'); response.end(request.url === '/blank' ? '<div></div>' : request.url === '/long' ? long : request.url === '/slide' ? slide : request.url === '/late' ? late : request.url === '/component' ? component : `<body style="background:${colour}">${app}`) })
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

test('a click that scrolls says where to, and the picture waits for it', async ({}, info) => {
  const bonker = shell(info.outputDir, `scroll-${process.pid}`)
  await writeFile(info.outputPath('.keep'), '')
  try {
    expect((await bonker('open', `${home}long`)).text).toContain('no console errors, no failed requests')
    expect((await bonker('click', 'Go to prices')).text).toMatch(/the page scrolled \d{4} px down, to "Prices"/)
    await bonker('shot', 'end.png', '--live')
    const { data, width } = decodePng(await readFile(info.outputPath('end.png')))
    expect(width).toBe(2880)
    const at = (400 * width + 400) * 4
    expect([...data.slice(at, at + 3)]).toEqual([0, 170, 0])
  } finally { await bonker('close') }
})

test('a picture of a still page is taken at once, and one of a moving page waits', async ({}, info) => {
  const bonker = shell(info.outputDir, `slide-${process.pid}`)
  await writeFile(info.outputPath('.keep'), '')
  const greenAt = async (file: string, x: number) => { const { width, data } = decodePng(await readFile(info.outputPath(file))); const at = (50 * width + x) * 4; return data[at] === 0 && data[at + 1] === 0xaa }
  try {
    await bonker('open', `${home}slide`)
    await bonker('shot', 'before.png', '--scale', '1')
    expect(await greenAt('before.png', 50)).toBe(true)
    await bonker('click', 'Slide')
    await bonker('shot', 'after.png', '--scale', '1')
    expect(await greenAt('after.png', 305)).toBe(true)
    expect(await greenAt('after.png', 395)).toBe(true)
  } finally { await bonker('close') }
})

test('a wrong name or a disabled button fails at once on a page that has been still, and never on one that is busy', async ({}, info) => {
  const bonker = shell(info.outputDir, `still-${process.pid}`)
  await writeFile(info.outputPath('.keep'), '')
  const timed = async (...args: string[]) => { const from = performance.now(); const { code, text } = await bonker(...args); return { code, text, ms: performance.now() - from } }
  try {
    await bonker('open', `${home}late`)
    await new Promise((resolve) => setTimeout(resolve, 2500))
    const wrong = await timed('click', 'Checkout')
    expect(wrong.text).toContain('Nothing on the page is called "Checkout"')
    expect(wrong.text).toContain('button "Pay" [disabled]')
    expect(wrong.ms).toBeLessThan(1500)
    const disabled = await timed('click', 'Pay')
    expect(disabled.text).toContain('element is not enabled')
    expect(disabled.ms).toBeLessThan(1500)
    // The answer to this one takes three seconds, and the open request says that something is still coming.
    await bonker('click', 'Load')
    expect((await timed('click', 'Next')).text).toContain('clicked button "Next"')
    // A limit that was asked for counts in full.
    expect((await timed('click', 'Checkout', '--timeout', '2500')).ms).toBeGreaterThan(2500)
  } finally { await bonker('close') }
})

test('a name that fits two things lists both, with refs to go on with', async ({}, info) => {
  const bonker = shell(info.outputDir, `twice-${process.pid}`)
  await writeFile(info.outputPath('.keep'), '')
  try {
    await bonker('open', `data:text/html,<button onclick="hit.textContent='first'">Save</button><button onclick="hit.textContent='second'">Save</button><p id="hit">none</p>`)
    const { code, text } = await bonker('click', 'Save')
    expect(code).toBe(1)
    expect(text).toContain('"Save" fits 2 things on the page')
    const refs = text.match(/\be\d+(?= button "Save")/g)
    expect(refs).toHaveLength(2)
    expect((await bonker('click', refs![1]!)).text).toContain('second')
    await bonker('open', `data:text/html,<button>Next</button><iframe srcdoc="<button>Send</button><button>Send</button>"></iframe>`)
    const inside = (await bonker('click', 'Send')).text.match(/f1e\d+(?= button "Send")/g)
    expect(inside).toHaveLength(2)
    expect((await bonker('click', inside![1]!)).text).toContain(`button "Send" [focused] [ref=${inside![1]}]`)
  } finally { await bonker('close') }
})

test('an option that is not there is answered with the ones that are', async ({}, info) => {
  const bonker = shell(info.outputDir, `options-${process.pid}`)
  await writeFile(info.outputPath('.keep'), '')
  try {
    await bonker('open', `data:text/html,<select aria-label="Size"><option>Small</option><option>Large</option></select>`)
    expect((await bonker('select', 'Size', 'Huge', '--timeout', '300')).text).toContain('did not find some options, only "Small", "Large"')
  } finally { await bonker('close') }
})

test('a page is not still while a web component in it changes', async ({}, info) => {
  const bonker = shell(info.outputDir, `component-${process.pid}`)
  await writeFile(info.outputPath('.keep'), '')
  try {
    await bonker('open', `${home}component`)
    await new Promise((resolve) => setTimeout(resolve, 2200))
    expect((await bonker('click', 'Download')).text).toContain('clicked button "Download"')
    await new Promise((resolve) => setTimeout(resolve, 2200))
    const from = performance.now()
    expect((await bonker('click', 'Upload')).text).toContain('Nothing on the page is called "Upload"')
    expect(performance.now() - from).toBeLessThan(1500)
  } finally { await bonker('close') }
})

test('a page whose script never ends holds up no command for long', async ({}, info) => {
  test.setTimeout(60_000)
  const bonker = shell(info.outputDir, `stuck-${process.pid}`)
  await writeFile(info.outputPath('page.html'), `<button onclick="setTimeout(() => { for (;;); })">Go</button>`)
  try {
    await bonker('open', 'page.html')
    expect(await bonker('click', 'Go')).toMatchObject({ code: 1, text: expect.stringContaining('The page has stopped answering') })
    const from = performance.now()
    expect((await bonker('look')).text).toContain('The page has stopped answering')
    expect((await bonker('open', 'page.html')).text).toContain('button "Go"')
    expect((await bonker('click', 'Go')).code).toBe(1)
    expect((await bonker('close')).text).toBe('closed\n')
    expect(performance.now() - from).toBeLessThan(30_000)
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

// The two find a session by the same name and say the same to it, or an agent's commands would end up in two browsers.
test('a command ends with its answer, also when nobody hangs up', async ({}, info) => {
  const name = `open-line-${process.pid}`
  await writeFile(info.outputPath('.keep'), '')
  // It answers the way a session does and then leaves the line open, which is what a Mac makes of it now and then.
  const session = createSocket((line) => { line.on('error', () => {}); line.once('data', () => line.write(said({ failed: false, text: 'two\nlines' }))) })
  await new Promise<void>((resolve) => session.listen(socketOf(name), resolve))
  try {
    for (const way of Object.values(ways)) expect(await type(way, info.outputDir, ['look'], { BONKER_SESSION: name })).toEqual({ code: 0, text: 'two\nlines\n' })
  } finally { session.close() }
})

test('a browser that starts and says nothing is given up on with a reason', async ({ playwright }, info) => {
  test.skip(process.platform === 'win32', 'the stand-in is a shell script')
  await writeFile(info.outputPath('silent'), '#!/bin/sh\nexec sleep 30\n', { mode: 0o755 })
  await expect(playwright.chromium.launch({ executablePath: info.outputPath('silent'), timeout: 500 })).rejects.toThrow(/^browserType\.launch: Timeout 500ms exceeded\.\nThe browser is installed and does not answer\.$/)
})

test('the compiled starter and Node reach the same page and answer alike', async ({}, info) => {
  test.skip(!ways.starter, 'Windows starts through Node')
  const none = { BONKER_SESSION: undefined, CLAUDE_CODE_SESSION_ID: undefined, CODEX_SESSION_ID: undefined, T3CODE_THREAD_ID: undefined }
  const folder = info.outputPath('Zażółć gęślą')
  await mkdir(folder, { recursive: true })
  const both = async (env: Env, ...args: string[]) => {
    const [node, starter] = [await type(ways.node, folder, args, { ...none, ...env }), await type(ways.starter!, folder, args, { ...none, ...env })]
    expect(starter, args.join(' ')).toEqual(node)
    return node
  }
  // By the folder, by the conversation, and by a name in the environment or in the command.
  for (const env of [{}, { CLAUDE_CODE_SESSION_ID: `one ${process.pid}` }, { BONKER_SESSION: `named-${process.pid}` }] as Env[]) try {
    expect(await both(env, 'look')).toEqual({ code: 1, text: 'No page is open. Start with: bonker open <url>\n' })
    expect((await type(ways.starter!, folder, ['open', home], { ...none, ...env })).text).toContain('heading "Orders"')
    await type(ways.starter!, folder, ['fill', 'Name', 'Zoë "two"\nlines'], { ...none, ...env })
    await both(env, 'fill', 'Name', 'Zoë "two"\nlines')
    expect((await both(env, 'eval', "document.querySelector('input').value")).text).toBe('Zoë "two" lines\n')
    expect((await both(env, 'eval', "'ł'.repeat(200000)")).text).toHaveLength(200_001)
    expect((await both(env, 'click', 'Nowhere')).code).toBe(1)
    expect((await both(env, 'fill', '--session')).text).toContain('--session needs a value')
    expect((await both(env, 'eval', '')).code).toBe((await both(env, 'eval', '')).code)
    await both(env, 'do', 'expect Name', "eval '1 + 1'")
  } finally { await type(ways.starter!, folder, ['close'], { ...none, ...env }) }
  const named = `flag-${process.pid}`
  try {
    await type(ways.node, folder, ['open', home, '--session', named], none)
    await both({}, 'look', '--session', named)
    await both({}, 'look', `--session=${named}`)
    // The list has every session on the machine, those of the tests beside this one too.
    const listed = async (way: string[]) => (await type(way, folder, ['sessions'], none)).text.split('\n').filter((line) => line.startsWith(named))
    expect(await listed(ways.starter!)).toEqual(await listed(ways.node))
    expect(await listed(ways.node)).toHaveLength(1)
  } finally { await type(ways.starter!, folder, ['close', '--session', named], none) }
  await both({}, 'look', '--session', 'a/b')
  for (const args of [[], ['--version'], ['help', 'click'], ['click', '--help'], ['nonsense']]) await both({}, ...args)
})
