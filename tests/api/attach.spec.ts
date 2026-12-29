// What Bonker promises about a browser it joins or keeps, beyond what Playwright does.
import { execFile } from 'node:child_process'
import { stat, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { chromium, expect, test, webkit } from 'bonker-browser'
import { broadPattern, urlMatches } from '../../src/api/util.ts'

const cli = fileURLToPath(new URL('../../dist/cli.js', import.meta.url))
const run = (cwd: string, args: string[], env: Record<string, string> = {}) => new Promise<{ code: number; text: string }>((resolve) => { execFile(process.execPath, [cli, ...args], { cwd, env: { ...process.env, ...env } }, (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, text: stdout + stderr })) })

let site: Server
let base = ''
test.beforeAll(async () => {
  site = createServer((request, response) => {
    if (request.url === '/file') { response.writeHead(200, { 'content-disposition': 'attachment; filename=list.txt' }); return void response.end('one, two') }
    response.writeHead(200, { 'content-type': 'text/html', ...(request.url === '/login' && { 'set-cookie': 'who=alex; Path=/; Max-Age=3600' }) })
    response.end(`<title>${request.url}</title><h1>${request.headers.cookie ?? 'nobody'}</h1><button onclick="this.textContent = confirm('Sure?')">Ask</button>`)
  })
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(site.address() as AddressInfo).port}`
})
test.afterAll(() => { site.closeAllConnections(); site.close() })
test.beforeEach(({ browserName }) => { test.skip(browserName !== 'chromium', 'each test starts the browser it needs') })

const open = async () => {
  const server = await chromium.launchServer()
  const door = `http://${new URL(server.wsEndpoint()).host}`
  const list = async () => ((await (await fetch(`${door}/json/list`)).json()) as { type: string; url: string }[]).filter(({ type }) => type === 'page').map(({ url }) => url.replace(base, ''))
  const tab = (path: string) => fetch(`${door}/json/new?${encodeURIComponent(base + path)}`, { method: 'PUT' })
  return { server, door, list, tab }
}

test('an agent works in its own tab of an open browser and closes only that', async ({}, info) => {
  const { server, door, list, tab } = await open()
  await writeFile(info.outputPath('.keep'), '')
  const bonker = (...args: string[]) => run(info.outputDir, args, { BONKER_SESSION: `attach-${process.pid}` })
  try {
    await tab('/login')
    await expect.poll(list).toContain('/login')
    const before = await list()
    const opened = await bonker('open', `${base}/account`, '--attach', door)
    expect(opened.text).toContain('heading "who=alex"')
    expect((await bonker('tabs')).text.trim().split('\n')).toHaveLength(1)
    // Somebody opens a tab of their own meanwhile. It is none of the agent's business.
    await tab('/private')
    expect((await bonker('look')).text).not.toContain('private')
    expect((await bonker('scroll', 'down')).code).toBe(0)
    expect(await list()).toContain('/account')
    await bonker('close')
    await expect.poll(async () => (await list()).sort()).toEqual([...before, '/private'].sort())
    expect((await bonker('open', base, '--attach', door, '--dark')).text).toContain('--attach uses the browser as it is')
  } finally { await bonker('close'); await server.close() }
})

test('a tab nobody touched keeps its dialog and its look', async () => {
  const { server, door, tab } = await open()
  try {
    await tab('/mine')
    const browser = await chromium.connectOverCDP(door)
    const page = browser.contexts()[0]!.pages().find((one) => one.url().endsWith('/mine'))!
    expect(page.viewportSize()).toBeNull()
    // The owner presses the button. Nobody answers for them.
    const pressed = page.evaluate(() => { setTimeout(() => document.querySelector('button')!.click()) })
    await pressed
    await new Promise((done) => setTimeout(done, 300))
    const answer = await Promise.race([page.locator('button').innerText().then((text) => text), new Promise((done) => setTimeout(done, 300, 'still asking'))])
    expect(answer).toBe('still asking')
    await browser.close()
  } finally { await server.close() }
})

test('a frame from another site works in a tab that was open before we came', async () => {
  const other = createServer((request, response) => { response.writeHead(200, { 'content-type': 'text/html' }); response.end(request.url === '/pay' ? '<h1>Pay</h1><button onclick="this.textContent = \'Paid\'">Pay</button>' : `<iframe src="http://localhost:${(other.address() as AddressInfo).port}/pay"></iframe>`) })
  await new Promise<void>((resolve) => other.listen(0, resolve))
  const server = await chromium.launchServer({ args: ['--site-per-process'] })
  const door = `http://${new URL(server.wsEndpoint()).host}`
  await fetch(`${door}/json/new?http://127.0.0.1:${(other.address() as AddressInfo).port}/shop`, { method: 'PUT' })
  // The frame gets a process of its own, and starting one took GitHub's Windows machine more than five seconds.
  await expect.poll(async () => ((await (await fetch(`${door}/json/list`)).json()) as { type: string; url: string }[]).filter(({ type, url }) => type === 'iframe' && url.endsWith('/pay')).length, { timeout: 20_000 }).toBe(1)
  const browser = await chromium.connectOverCDP(door)
  const page = browser.contexts()[0]!.pages().find((entry) => entry.url().endsWith('/shop'))!
  expect(page.frames().map((frame) => new URL(frame.url()).pathname)).toEqual(['/shop', '/pay'])
  await page.frameLocator('iframe').getByRole('button').click()
  await expect(page.frameLocator('iframe').getByRole('button')).toHaveText('Paid')
  await browser.close()
  await server.close()
  other.closeAllConnections()
  other.close()
})

test('two visitors share a browser, and one leaving ends nothing for the other', async () => {
  const { server } = await open()
  let ended = false
  server.on('close', () => { ended = true })
  const first = await chromium.connect(server.wsEndpoint())
  const second = await chromium.connect({ wsEndpoint: server.wsEndpoint() })
  const page = await (await second.newContext()).newPage()
  await first.newPage()
  await first.close()
  await page.goto(base)
  await expect(page.locator('h1')).toHaveText('nobody')
  expect(ended).toBe(false)
  await server.close()
  await expect.poll(() => [ended, second.isConnected()]).toEqual([true, false])
  await expect(chromium.connect('ws://127.0.0.1:1/some-server')).rejects.toThrow("Bonker can't speak to a Playwright server")
  await expect(webkit.connectOverCDP('http://127.0.0.1:1')).rejects.toThrow('only supported in Chromium')
})

test('a download in a joined browser is heard, and left to its owner', async () => {
  const { server, door, tab } = await open()
  try {
    await tab('/shop')
    const browser = await chromium.connectOverCDP(door)
    const page = await browser.contexts()[0]!.newPage()
    await page.goto(base)
    const [download] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => { location.href = '/file' })])
    expect(download.suggestedFilename()).toBe('list.txt')
    await browser.close()
  } finally { await server.close() }
})

test('a profile folder keeps a login, and an empty name keeps nothing', async ({}, info) => {
  const folder = info.outputPath('profile')
  const first = await chromium.launchPersistentContext(folder, { viewport: { width: 700, height: 500 }, locale: 'de-DE' })
  expect(first.pages()).toHaveLength(1)
  const [page] = first.pages()
  await page!.goto(`${base}/login`)
  await page!.evaluate(() => localStorage.setItem('plan', 'free'))
  expect(await page!.evaluate(() => [innerWidth, navigator.language])).toEqual([700, 'de-DE'])
  await first.close()
  expect(first.browser()!.isConnected()).toBe(false)
  const second = await chromium.launchPersistentContext(folder)
  const again = await second.newPage()
  await again.goto(base)
  await expect(again.locator('h1')).toHaveText('who=alex')
  expect(await again.evaluate(() => localStorage.getItem('plan'))).toBe('free')
  await second.close()
  const third = await chromium.launchPersistentContext('')
  await third.pages()[0]!.goto(base)
  await expect(third.pages()[0]!.locator('h1')).toHaveText('nobody')
  await third.close()
  expect((await stat(folder)).isDirectory()).toBe(true)
})

test('a suite runs in a browser its config names', async ({}, info) => {
  const { server, list } = await open()
  try {
    await writeFile(info.outputPath('playwright.config.ts'), `import { defineConfig } from '@playwright/test'\nexport default defineConfig({ workers: 1, reporter: 'line', use: { connectOptions: { wsEndpoint: ${JSON.stringify(server.wsEndpoint())} } } })\n`)
    await writeFile(info.outputPath('one.spec.ts'), `import { expect, test } from '@playwright/test'\ntest('joins', async ({ page, browser }) => { await page.goto('${base}'); await expect(page.locator('h1')).toHaveText('nobody'); expect(browser.isConnected()).toBe(true) })\n`)
    const { text, code } = await run(info.outputDir, ['test'])
    expect(text).toContain('1 passed')
    expect(code).toBe(0)
    expect(server.process().exitCode).toBeNull()
    await list()
  } finally { await server.close() }
})

test('the pattern a browser gets never covers less than the route does', () => {
  const urls = ['http://a.test/', 'http://a.test/api/items?q=1', 'http://a.test/api/items/2.json', 'https://b.test/img/x.png?v=2', 'http://a.test/a%20b', 'http://a.test/x?y=1&z={2}', 'http://a.test/[id]/(1)', 'http://a.test/api/']
  const globs = ['**/*', '**/api/**', '/api/*', '**/*.{png,json}', '**/*.png?v=2', 'http://a.test/?q', '/api/items?q=1', '**/items\\?q=1', '**/x?y=*', '/[id]/**', '**/{api,img}/**', 'http://a.test/', '*', '**/a%20b', '/x?y=1&z=\\{2\\}', '**/api/items#part', './api/**']
  let covered = 0
  for (const glob of globs) for (const url of urls) if (urlMatches('http://a.test/', url, glob)) {
    covered++
    const pattern = new RegExp(`^${broadPattern('http://a.test/', glob).replace(/[.+^${}()|[\]\\?]/g, '\\$&').replaceAll('*', '.*')}$`)
    expect(pattern.test(url), `${glob} on ${url}`).toBe(true)
  }
  expect(covered).toBeGreaterThan(25)
  expect(broadPattern('http://a.test/', '**/api/**')).toBe('*/api/*')
  for (const any of [/x/, () => true, undefined, '']) expect(broadPattern(undefined, any)).toBe('*')
})
