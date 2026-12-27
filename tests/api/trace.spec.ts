import { execFile } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { expect, test } from 'bonker-browser'
import { readZip } from '../../src/trace/zip.ts'

// Each test runs a small project of its own through the built command, the way someone else would,
// and reads what it left on the disk. The last word has Playwright's own viewer.
const cli = fileURLToPath(new URL('../../dist/cli.js', import.meta.url))
// Found through the folders, because `@playwright/test` is Bonker in here.
const packageOf = (from: string, name: string) => createRequire(from).resolve(`${name}/package.json`)
const viewer = join(dirname(packageOf(packageOf(realpathSync(fileURLToPath(new URL('../../node_modules/@playwright/test/package.json', import.meta.url))), 'playwright'), 'playwright-core')), 'lib/vite/traceViewer')

const shop = `<!doctype html><title>Shop</title><link rel="stylesheet" href="/shop.css"><h1>Orders</h1>
<label>Name <input></label><button>Save</button><output></output>
<script>document.querySelector('button').onclick = async () => {
  const answer = await fetch('/orders', { method: 'POST', body: document.querySelector('input').value })
  await fetch('/missing')
  console.error('The receipt is missing')
  document.querySelector('output').textContent = 'Saved as ' + (await answer.json()).id
}</script>`
let server: Server
let home = ''
/** What the server answers under /files/: the viewer of the installed Playwright and one trace. */
let served = ''
test.beforeAll(async () => {
  const types: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.zip': 'application/zip', '.webmanifest': 'application/json', '.ttf': 'font/ttf' }
  server = createServer((request, response) => {
    const path = new URL(request.url!, 'http://localhost').pathname
    const send = (type: string, body: string | Buffer, status = 200) => { response.writeHead(status, { 'content-type': type }); response.end(body) }
    if (path === '/') return send('text/html', shop)
    if (path === '/shop.css') return send('text/css', 'h1 { color: rgb(0, 128, 0) }')
    if (path === '/orders') return send('application/json', '{"id":"A-17"}')
    if (path.startsWith('/viewer/')) return void readFile(path === '/viewer/trace.zip' ? served : join(viewer, path.slice(8))).then((body) => send(types[extname(path)] ?? 'application/octet-stream', body), () => send('text/plain', '', 404))
    send('text/plain', 'nothing here', 404)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  home = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
})
test.afterAll(() => { server.close() })

// A busy Windows can take 10 seconds to start Firefox.
if (process.platform === 'win32') test.describe.configure({ timeout: 90_000 })
type Info = { outputPath(...parts: string[]): string }
/** Writes a project into the test's own folder and runs `bonker test` in it. Paths in what it printed read the same on Windows. */
async function run(info: Info, config: string, spec: string, ...args: string[]): Promise<{ code: number; text: string; folder: string }> {
  const folder = info.outputPath('project')
  await mkdir(folder, { recursive: true })
  await writeFile(join(folder, 'playwright.config.ts'), `export default { testDir: '.', workers: 2, timeout: ${process.platform === 'win32' ? 30_000 : 10_000}, reporter: 'list', ${config} }`)
  await writeFile(join(folder, 'shop.spec.ts'), `import { expect, test } from '@playwright/test'\n${spec}`)
  return new Promise((resolve) => execFile(process.execPath, [cli, 'test', ...args], { cwd: folder }, (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, text: (stdout + stderr).replaceAll('\\', '/'), folder })))
}
const traces = async (folder: string) => (existsSync(join(folder, 'test-results')) ? (await readdir(join(folder, 'test-results'))).filter((name) => existsSync(join(folder, 'test-results', name, 'trace.zip'))).sort() : [])
type Line = Record<string, any>
async function open(path: string) {
  const files = readZip(await readFile(path))
  const lines = (name: string): Line[] => files.get(name)!().toString().trim().split('\n').map((line) => JSON.parse(line) as Line)
  return { files, lines }
}
const order = (browserName: string, receipt: string) => `
test.use({ browserName: '${browserName}' })
test('saves an order', async ({ page }) => {
  await page.goto('${home}')
  await test.step('fill the form', async () => { await page.getByLabel('Name').fill('Ada') })
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('output')).toHaveText('Saved as A-17')
  expect(await page.title()).toBe('Shop')
  await expect(page.locator('output')).toHaveText('${receipt}', { timeout: 300 })
})`

test('each mode keeps the traces Playwright keeps', async ({ browserName }, info) => {
  test.skip(browserName !== 'chromium', 'no page is opened, so one engine is enough')
  const modes = ['off', 'on', 'retain-on-failure', 'on-first-retry', 'on-all-retries', 'retain-on-first-failure', 'retain-on-failure-and-retries']
  const { folder } = await run(info, `retries: 2, projects: [${modes.map((mode) => `{ name: '${mode}', use: { trace: '${mode}' } }`)}]`, `
test('good', () => {})
test('bad', () => { expect(1).toBe(2) })
test('later', ({}, info) => { expect(info.retry).toBe(1) })`)
  const kept = await traces(folder)
  // The retry of each attempt that has a trace, for every test.
  const of = (mode: string) => Object.fromEntries(['good', 'bad', 'later'].map((name) => [name, [0, 1, 2].filter((retry) => kept.includes(`shop-${name}-${mode}${retry ? `-retry${retry}` : ''}`))]))
  expect(Object.fromEntries(modes.map((mode) => [mode, of(mode)]))).toEqual({
    off: { good: [], bad: [], later: [] },
    on: { good: [0], bad: [0, 1, 2], later: [0, 1] },
    'retain-on-failure': { good: [], bad: [0, 1, 2], later: [0] },
    'on-first-retry': { good: [], bad: [1], later: [1] },
    'on-all-retries': { good: [], bad: [1, 2], later: [1] },
    'retain-on-first-failure': { good: [], bad: [0], later: [0] },
    'retain-on-failure-and-retries': { good: [], bad: [0, 1, 2], later: [0, 1] },
  })
})

test('--trace wins over the config, and a mode that does not exist stops the run', async ({ browserName }, info) => {
  test.skip(browserName !== 'chromium', 'no page is opened, so one engine is enough')
  const spec = `test('good', ({}, info) => {})\ntest('knows', () => {})`
  expect(await traces((await run(info, `use: { trace: 'on' }`, spec, '--trace', 'off')).folder)).toEqual([])
  expect(await traces((await run(info, '', spec, '--trace', 'on')).folder)).toEqual(['shop-good', 'shop-knows'])
  const wrong = await run(info, '', spec, '--trace', 'sometimes')
  expect(wrong.code).toBe(1)
  expect(wrong.text).toContain('retain-on-failure')
})

test('a trace holds the actions, the pages, the requests and the error, and reads as text', async ({ browserName }, info) => {
  const { folder, code, text } = await run(info, `use: { trace: 'retain-on-failure' }`, order(browserName, 'Saved as B-1'))
  expect(code, text).toBe(1)
  expect(text).toContain('trace: test-results/shop-saves-an-order/trace.zip')
  const path = join(folder, 'test-results/shop-saves-an-order/trace.zip')
  const { files, lines } = await open(path)
  const [ours, theirs] = [lines('test.trace'), lines('0-trace.trace')]
  expect([ours[0]!.version, ours[0]!.origin, theirs[0]!.version, theirs[0]!.origin, theirs[0]!.browserName]).toEqual([8, 'testRunner', 8, 'library', browserName])
  const calls = theirs.filter(({ type }) => type === 'before')
  expect(calls.map(({ class: kind, method }) => `${kind}.${method}`)).toEqual(expect.arrayContaining(['Frame.goto', 'Frame.fill', 'Frame.click', 'Frame.expect', 'Frame.title']))
  const click = calls.find(({ method }) => method === 'click')!
  expect(click.stack[0]).toMatchObject({ file: expect.stringContaining('shop.spec.ts'), line: 7 })
  expect(files.has(`resources/src@${(await import('node:crypto')).createHash('sha1').update(click.stack[0].file).digest('hex')}.txt`)).toBe(true)
  const after = theirs.find(({ type, callId }) => type === 'after' && callId === click.callId)!
  const names = theirs.filter(({ type }) => type === 'frame-snapshot').map(({ snapshot }) => snapshot.snapshotName)
  expect(names).toEqual(expect.arrayContaining([click.beforeSnapshot, after.afterSnapshot]))
  expect(theirs.some(({ type, callId, message }) => type === 'log' && callId === click.callId && message)).toBe(true)
  const pictures = theirs.filter(({ type }) => type === 'screencast-frame')
  expect(pictures.length).toBeGreaterThan(0)
  expect(files.has(`resources/${pictures[0]!.sha1}`)).toBe(true)
  expect(theirs.some(({ type, messageType, text }) => type === 'console' && messageType === 'error' && text === 'The receipt is missing')).toBe(true)
  const saved = lines('0-trace.network').find(({ snapshot }) => snapshot.request.url.endsWith('/orders'))!.snapshot
  expect([saved.request.method, saved.response.status, files.get(`resources/${saved.response.content._sha1}`)?.().toString()]).toEqual(['POST', 200, '{"id":"A-17"}'])
  expect(ours.find(({ type }) => type === 'error')!.message).toContain('Saved as B-1')

  const read = await new Promise<string>((resolve) => execFile(process.execPath, [cli, 'trace', path], (_, stdout, stderr) => resolve(stdout + stderr)))
  expect(read.split('\n').length).toBeLessThan(60)
  for (const part of ['saves an order', 'fill the form', 'Failed at', 'shop.spec.ts:10', 'Saved as B-1', 'The receipt is missing', '404']) expect(read).toContain(part)
})

test('a long trace still reads in under 60 lines', async ({ browserName }, info) => {
  test.skip(browserName !== 'chromium', 'no page is opened, so one engine is enough')
  const { folder } = await run(info, `use: { trace: 'on' }`, `test('long', async () => { for (let at = 0; at < 200; at++) await test.step('step ' + at, () => {}); expect(1, 'the last one').toBe(2) })`)
  const read = await new Promise<string>((resolve) => execFile(process.execPath, [cli, 'trace', join(folder, 'test-results/shop-long/trace.zip')], (_, stdout) => resolve(stdout)))
  expect(read.split('\n').length).toBeLessThan(60)
  expect(read).toContain('the last one')
  expect(read).toMatch(/\d+ earlier actions left out/)
})

test('context.tracing records chunks and groups for a script', async ({ browser }, info) => {
  const context = await browser.newContext()
  try {
    await context.tracing.start({ screenshots: true, snapshots: true, title: 'orders' })
    await expect(context.tracing.start()).rejects.toThrow('Tracing has been already started')
    const page = await context.newPage()
    await context.tracing.group('open the shop')
    await page.goto(home)
    await context.tracing.groupEnd()
    await context.tracing.stopChunk({ path: info.outputPath('one.zip') })
    await context.tracing.startChunk({ title: 'second' })
    await page.getByRole('button').click()
    await context.tracing.stop({ path: info.outputPath('two.zip') })
    await expect(context.tracing.stop()).rejects.toThrow('Must start tracing before stopping')
  } finally { await context.close() }
  const [one, two] = await Promise.all(['one.zip', 'two.zip'].map(async (name) => (await open(info.outputPath(name))).lines('trace.trace')))
  const names = (lines: Line[]) => lines.filter(({ type }) => type === 'before').map(({ title, method }) => title ?? method)
  expect(one![0]).toMatchObject({ type: 'context-options', version: 8, title: 'orders' })
  expect(names(one!)).toEqual(['newPage', 'open the shop', 'goto'])
  const group = one!.find(({ title }) => title === 'open the shop')!
  expect(one!.find(({ method }) => method === 'goto')!.parentId).toBe(group.callId)
  expect(names(two!)).toEqual(['click'])
})

test('recording leaves the order of a click alone', async ({ browser }) => {
  const context = await browser.newContext()
  await context.tracing.start({ screenshots: true, snapshots: true })
  const page = await context.newPage()
  await page.setContent(`<button>Go</button><script>const seen = []; for (const type of ['mousemove', 'mousedown', 'mouseup', 'click']) document.addEventListener(type, () => seen.push(type))</script>`)
  await page.getByRole('button').click()
  expect(await page.evaluate('seen.join()')).toBe('mousemove,mousedown,mouseup,click')
  await context.close()
})
test('the HTML report puts the failure first with its picture and its trace', async ({ page, browserName }, info) => {
  const { folder, text } = await run(info, `reporter: [['html', { outputFolder: 'report' }]], use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' }`, `test('good', () => {})${order(browserName, '<Saved> as B-1')}`)
  expect(text).toContain('Report: report/index.html')
  await page.goto(pathToFileURL(join(folder, 'report/index.html')).href)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('1 failed, 1 passed')
  await expect(page.getByRole('heading', { level: 3 }).first()).toHaveText('saves an order')
  await expect(page.locator('.error')).toContainText('<Saved> as B-1')
  await expect(page.locator('.here')).toContainText('toHaveText')
  expect(await page.locator('img').first().evaluate((image: HTMLImageElement) => image.decode().then(() => image.naturalWidth))).toBeGreaterThan(0)
  expect(existsSync(join(folder, 'report', (await page.getByRole('link', { name: 'Trace', exact: true }).getAttribute('href'))!))).toBe(true)
})

test("Playwright's own viewer shows the actions and draws the page", async ({ page, browserName }, info) => {
  test.skip(browserName !== 'chromium', 'show-trace opens Chromium')
  const { folder, text } = await run(info, `use: { trace: 'on' }`, order('chromium', 'Saved as A-17'))
  served = join(folder, 'test-results/shop-saves-an-order/trace.zip')
  expect(existsSync(served), text).toBe(true)
  await page.goto(`${home}viewer/index.html?trace=${encodeURIComponent(`${home}viewer/trace.zip`)}`)
  const actions = page.getByTestId('actions-tree')
  for (const name of ['Navigate', 'fill the form', 'Click', 'Expect "toHaveText"']) await expect(actions).toContainText(name)
  await actions.getByText('Click', { exact: false }).first().click()
  await page.getByText('After', { exact: true }).click()
  const drawn = page.frameLocator('iframe.snapshot-visible[name=snapshot]')
  await expect(drawn.getByRole('heading', { name: 'Orders' })).toHaveCSS('color', 'rgb(0, 128, 0)')
  await expect(drawn.locator('input')).toHaveValue('Ada')
  await page.getByRole('tab', { name: 'Network' }).click()
  await expect(page.getByRole('tabpanel', { name: 'Network' })).toContainText('orders')
})

test('an assertion outside a test still throws, with nothing to report its step to', async ({ browserName }, info) => {
  test.skip(browserName !== 'chromium', 'no page is opened, so one engine is enough')
  await writeFile(info.outputPath('script.mjs'), `import { expect } from ${JSON.stringify(new URL('../../dist/index.js', import.meta.url).href)}
const tried = [() => expect(1).toBe(2), () => expect(Promise.resolve(1)).resolves.toBe(2)]
for (const run of tried) await (async () => run())().then(() => console.log('let it pass'), () => console.log('threw'))`)
  const said = await new Promise<string>((resolve) => execFile(process.execPath, [info.outputPath('script.mjs')], (_, stdout, stderr) => resolve(stdout + stderr)))
  expect(said).toBe('threw\nthrew\n')
})
