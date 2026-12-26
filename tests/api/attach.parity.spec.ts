// Joining a browser that is already open. Every browser here is one the test started itself, and
// its tabs are opened over the browser's own HTTP port, the way a person would have opened them.
import { createServer as reserve } from 'node:net'
import { createServer, type Server } from 'node:http'
import { chromium, expect, test, type Browser } from '@playwright/test'

test.skip(({ browserName }) => browserName !== 'chromium', 'only Chromium can be joined')

let site: Server | undefined
let base = ''
let owner: Browser
let port = 0
const freePort = () => new Promise<number>((resolve) => { const server = reserve().listen(0, '127.0.0.1', () => { const { port } = server.address() as { port: number }; server.close(() => resolve(port)) }) })
const door = () => `http://127.0.0.1:${port}`
/** A tab in the browser's own context, as its owner opens one. */
const tab = async (path: string) => (await (await fetch(`${door()}/json/new?${encodeURIComponent(base + path)}`, { method: 'PUT' })).json()) as { id: string }
const tabs = async () => ((await (await fetch(`${door()}/json/list`)).json()) as { type: string; url: string }[]).filter(({ type }) => type === 'page').map(({ url }) => url.replace(base, '')).sort()

test.beforeAll(async () => {
  site = createServer((request, response) => {
    const headers: Record<string, string> = { 'content-type': 'text/html' }
    if (request.url === '/login') headers['set-cookie'] = 'who=alex; Path=/'
    response.writeHead(200, headers)
    response.end(`<title>${request.url}</title><h1>${request.headers.cookie ?? 'nobody'}</h1><button onclick="this.textContent = 'Pressed'">Press</button><a href="/next" target="_blank">Next</a>`)
  })
  await new Promise<void>((resolve) => site!.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(site!.address() as { port: number }).port}`
})
test.beforeEach(async () => { port = await freePort(); owner = await chromium.launch({ args: [`--remote-debugging-port=${port}`] })
  // The browser answers its pipe a moment before it opens the port.
  await expect.poll(() => fetch(`${door()}/json/version`).then(({ ok }) => ok, () => false)).toBe(true)
})
test.afterEach(async () => { await owner.close() })
test.afterAll(() => { site?.closeAllConnections(); site?.close() })

test('the tabs that are open can be read and used, and stay open after', async () => {
  await tab('/login')
  await tab('/mail')
  const browser = await chromium.connectOverCDP(door())
  const [context] = browser.contexts()
  await expect.poll(() => context.pages().map((page) => new URL(page.url()).pathname).sort()).toEqual(expect.arrayContaining(['/login', '/mail']))
  const mail = context.pages().find((page) => page.url().endsWith('/mail'))!
  await expect(mail).toHaveTitle('/mail')
  await mail.getByRole('button', { name: 'Press' }).click()
  await expect(mail.getByRole('button')).toHaveText('Pressed')
  const before = await tabs()
  await browser.close()
  expect(browser.isConnected()).toBe(false)
  expect(await tabs()).toEqual(before)
  expect(owner.isConnected()).toBe(true)
  // The tab kept what we did to it, and can be joined again.
  const again = await chromium.connectOverCDP(door())
  await expect(again.contexts()[0].pages().find((page) => page.url().endsWith('/mail'))!.getByRole('button')).toHaveText('Pressed')
  await again.close()
})

test('a new tab in there is signed in, and a new context is not', async () => {
  await tab('/login')
  const browser = await chromium.connectOverCDP(door())
  const [context] = browser.contexts()
  await expect.poll(async () => (await context.cookies()).map(({ value }) => value)).toEqual(['alex'])
  const page = await context.newPage()
  await page.goto(`${base}/account`)
  await expect(page.locator('h1')).toHaveText('who=alex')
  expect(context.pages()).toContain(page)
  const clean = await browser.newContext()
  const other = await clean.newPage()
  await other.goto(`${base}/account`)
  await expect(other.locator('h1')).toHaveText('nobody')
  expect(browser.contexts()).toHaveLength(2)
  await page.close()
  await browser.close()
  await expect.poll(tabs).not.toContain('/account')
  expect(await tabs()).toContain('/login')
})

test('tabs the owner opens later are announced, popups included', async () => {
  await tab('/first')
  const browser = await chromium.connectOverCDP(door())
  const [context] = browser.contexts()
  const [opened] = await Promise.all([context.waitForEvent('page'), tab('/second')])
  await expect(opened).toHaveURL(`${base}/second`)
  const [popup] = await Promise.all([opened.waitForEvent('popup'), opened.getByRole('link', { name: 'Next' }).click()])
  await expect(popup).toHaveTitle('/next')
  await browser.close()
  expect(await tabs()).toEqual(expect.arrayContaining(['/first', '/next', '/second']))
})

test('routes and scripts work in a joined browser and leave with us', async () => {
  await tab('/plain')
  const browser = await chromium.connectOverCDP(door())
  const [context] = browser.contexts()
  await context.route('**/mocked', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>From the test</h1>' }))
  await context.addInitScript(() => { (window as any).added = 'yes' })
  const page = await context.newPage()
  await page.goto(`${base}/mocked`)
  await expect(page.locator('h1')).toHaveText('From the test')
  expect(await page.evaluate(() => (window as any).added)).toBe('yes')
  await browser.close()
  const again = await chromium.connectOverCDP(door())
  const same = again.contexts()[0].pages().find((page) => page.url().endsWith('/mocked'))!
  await same.reload()
  await expect(same.locator('h1')).toHaveText('nobody')
  expect(await same.evaluate(() => (window as any).added)).toBeUndefined()
  await again.close()
})

test('the ws address works too, and a wrong one says so', async () => {
  const { webSocketDebuggerUrl } = (await (await fetch(`${door()}/json/version`)).json()) as { webSocketDebuggerUrl: string }
  const browser = await chromium.connectOverCDP(webSocketDebuggerUrl, { timeout: 10_000 })
  expect(browser.version()).toBe(owner.version())
  await browser.close()
  await expect(chromium.connectOverCDP(`http://127.0.0.1:${await freePort()}`)).rejects.toThrow(/browserType\.connectOverCDP: .*ECONNREFUSED/s)
})

test('the owner closing the browser is heard', async () => {
  const browser = await chromium.connectOverCDP(door())
  const gone = new Promise((resolve) => browser.once('disconnected', resolve))
  await owner.close()
  await gone
  expect(browser.isConnected()).toBe(false)
})
