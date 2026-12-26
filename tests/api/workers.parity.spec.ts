// Code that runs beside the page: web workers in every engine, service workers in Chromium.
import { createServer, type Server } from 'node:http'
import { expect, test } from '@playwright/test'

let server: Server
let base = ''
test.beforeAll(async () => {
  server = createServer((request, response) => {
    const { pathname } = new URL(request.url!, 'http://x')
    const send = (type: string, body: string) => { response.writeHead(200, { 'content-type': type }); response.end(body) }
    if (pathname === '/counter.js') return send('text/javascript', 'self.count = 3; self.add = (n) => (self.count += n); console.log("counter up", { by: 1 }); onmessage = async ({ data }) => { if (data === "throw") setTimeout(() => { throw new Error("worker broke") }); if (data === "load") postMessage(await (await fetch("/data.json")).text()) }')
    if (pathname === '/sw.js') return send('text/javascript', 'self.kept = "in the worker"; oninstall = () => skipWaiting(); onactivate = (e) => e.waitUntil(clients.claim()); onfetch = (e) => { if (e.request.url.endsWith("/made-up")) e.respondWith(new Response("from the service worker")) }')
    if (pathname === '/data.json') return send('application/json', '{"from":"server"}')
    send('text/html', '<title>Workers</title>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => { server?.closeAllConnections(); server?.close() })
const start = () => { (window as any).worker = new Worker('/counter.js') }

test('a worker is announced, listed and read', async ({ page }) => {
  await page.goto(base)
  expect(page.workers()).toEqual([])
  const [worker] = await Promise.all([page.waitForEvent('worker'), page.evaluate(start)])
  // Firefox gives the address the way the page wrote it.
  expect(new URL(worker.url(), base).href).toBe(`${base}/counter.js`)
  expect(page.workers()).toEqual([worker])
  await expect.poll(() => worker.evaluate(() => (self as any).count)).toBe(3)
  expect(await worker.evaluate((n) => (self as any).add(n), 4)).toBe(7)
  expect(await worker.evaluate('self.count + 1')).toBe(8)
  expect(await worker.evaluate(async ({ when, list }) => ({ year: when.getUTCFullYear(), list: list.map((n) => n * 2), none: undefined, big: 2n, map: typeof window }), { when: new Date('2026-01-02'), list: [1, NaN] })).toEqual({ year: 2026, list: [2, NaN], none: undefined, big: 2n, map: 'undefined' })
  await expect(worker.evaluate(() => { throw new TypeError('not in here') })).rejects.toThrow('not in here')
})

test('a value can stay in the worker', async ({ page }) => {
  await page.goto(base)
  const [worker] = await Promise.all([page.waitForEvent('worker'), page.evaluate(start)])
  const box = await worker.evaluateHandle(() => ({ inside: { deep: [1, 2] } }))
  expect(await box.evaluate(({ inside }) => inside.deep.length)).toBe(2)
  expect(await (await box.getProperty('inside')).jsonValue()).toEqual({ deep: [1, 2] })
  expect(await worker.evaluate((held) => held.inside.deep[1], box)).toBe(2)
  expect(box.asElement()).toBeNull()
  await box.dispose()
})

test('a worker that ends says so', async ({ page }) => {
  await page.goto(base)
  const [first] = await Promise.all([page.waitForEvent('worker'), page.evaluate(start)])
  const closed = first.waitForEvent('close')
  await page.evaluate(() => (window as any).worker.terminate())
  expect(await closed).toBe(first)
  expect(page.workers()).toEqual([])
  await expect(first.evaluate(() => 1)).rejects.toThrow()
})

test('a navigation ends every worker', async ({ page }) => {
  await page.goto(base)
  const [second] = await Promise.all([page.waitForEvent('worker'), page.evaluate(start)])
  // Playwright's WebKit crashes about once in 50 times when the page leaves a worker that is still starting.
  await second.evaluate(() => 1)
  const gone = new Promise((resolve) => { second.once('close', resolve) })
  await page.goto(`${base}/next`)
  await gone
  expect(page.workers()).toEqual([])
})

test('what a worker logs and throws reaches the page', async ({ page, browserName }) => {
  await page.goto(base)
  const [message] = await Promise.all([page.waitForEvent('console'), page.evaluate(start)])
  expect(message.text()).toContain('counter up')
  expect(message.worker()?.url()).toContain('/counter.js')
  expect(await message.args()[1]!.jsonValue()).toEqual({ by: 1 })
  const [worker] = page.workers()
  const [own] = await Promise.all([worker!.waitForEvent('console', (entry) => entry.text() === 'second'), worker!.evaluate(() => { console.warn('first'); console.warn('second') })])
  expect(own.type()).toBe('warning')
  // WebKit keeps an error in a worker to itself.
  if (browserName === 'webkit') return
  const [error] = await Promise.all([page.waitForEvent('pageerror', { timeout: 5000 }), page.evaluate(() => (window as any).worker.postMessage('throw'))])
  expect(error.message).toContain('worker broke')
})

test('a route answers what a worker asks for', async ({ page }) => {
  const heard: string[] = []
  page.on('request', (request) => heard.push(new URL(request.url()).pathname))
  await page.goto(base)
  const [worker] = await Promise.all([page.waitForEvent('worker'), page.evaluate(start)])
  await expect.poll(() => worker.evaluate(() => (self as any).count)).toBe(3)
  const load = () => page.evaluate(() => new Promise((resolve) => { const { worker } = window as any; worker.onmessage = ({ data }: any) => resolve(data); worker.postMessage('load') }))
  expect(await load()).toBe('{"from":"server"}')
  await page.route('**/data.json', (route) => route.fulfill({ json: { from: 'route' } }))
  expect(await load()).toBe('{"from":"route"}')
  expect(heard.filter((path) => path !== '/favicon.ico')).toEqual(['/', '/counter.js', '/data.json', '/data.json'])
  const [response] = await Promise.all([page.waitForResponse('**/data.json'), load()])
  expect(await response.json()).toEqual({ from: 'route' })
  await page.unroute('**/data.json')
  const [real] = await Promise.all([page.waitForResponse('**/data.json'), load()])
  expect(await real.json()).toEqual({ from: 'server' })
})

test('a worker that was held up by a route starts once it is answered', async ({ page }) => {
  await page.route('**/counter.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'self.count = 99' }))
  await page.goto(base)
  const [worker] = await Promise.all([page.waitForEvent('worker'), page.evaluate(start)])
  await expect.poll(() => worker.evaluate(() => (self as any).count)).toBe(99)
})

test('a service worker is announced, listed and read', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium shows its service workers')
  await page.goto(base)
  expect(context.serviceWorkers()).toEqual([])
  const [worker] = await Promise.all([context.waitForEvent('serviceworker'), page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise((resolve) => { navigator.serviceWorker.oncontrollerchange = resolve }) })])
  expect(worker.url()).toBe(`${base}/sw.js`)
  expect(context.serviceWorkers()).toEqual([worker])
  expect(await worker.evaluate(() => (self as any).kept)).toBe('in the worker')
  const [response] = await Promise.all([page.waitForResponse('**/made-up'), page.evaluate(async () => (await fetch('/made-up')).text())])
  expect(response.fromServiceWorker()).toBe(true)
  expect(await response.text()).toBe('from the service worker')
})

test('blocked service workers never start', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium shows its service workers')
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const page = await context.newPage()
  await page.goto(base)
  await page.evaluate(() => { void navigator.serviceWorker.register('/sw.js') })
  await page.goto(`${base}/next`)
  expect(context.serviceWorkers()).toEqual([])
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0)
  await context.close()
})
