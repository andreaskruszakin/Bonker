// Recordings, on Playwright and on Bonker: each one writes what the other's test would expect to read.
import { createServer, type Server } from 'node:http'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { expect, test } from '@playwright/test'

let server: Server
let base = ''
let hits: string[] = []
test.beforeAll(async () => {
  server = createServer((request, response) => {
    const { pathname } = new URL(request.url!, 'http://x')
    // Firefox asks for the site's icon by itself, whenever it gets to it, and no page and no route sees that.
    if (pathname !== '/favicon.ico') hits.push(`${request.method} ${pathname}`)
    const send = (type: string, body: string | Buffer, more: Record<string, string | string[]> = {}, status = 200) => { response.writeHead(status, { 'content-type': type, 'content-length': Buffer.byteLength(body), ...more }); response.end(body) }
    if (pathname === '/') return send('text/html', '<title>Shop</title><link rel="stylesheet" href="/style.css"><p>Loading</p><script>fetch("/api/price").then((r) => r.json()).then(({ price }) => { document.querySelector("p").textContent = price })</script>')
    if (pathname === '/style.css') return send('text/css', 'p { color: rgb(255, 0, 0) }')
    if (pathname === '/api/price') return send('application/json', '{"price":"£42"}', { 'set-cookie': ['seen=yes; Path=/', 'plan=free; Path=/; HttpOnly'] })
    if (pathname === '/pixel') return send('image/png', Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'))
    if (pathname === '/moved') { response.writeHead(302, { location: '/landed' }); return void response.end() }
    if (pathname === '/landed') return send('text/html', '<title>Landed</title><h1>Here</h1>')
    if (pathname === '/echo') { let body = ''; request.on('data', (part) => { body += part }); return void request.on('end', () => send('text/plain', `said ${body}`)) }
    send('text/html', '<title>Missing</title>', {}, 404)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.beforeEach(() => { hits = [] })
test.afterAll(() => { server.closeAllConnections(); server.close() })
const read = async (path: string) => JSON.parse(await readFile(path, 'utf8')).log

test('a context records every request with its answer', async ({ browser }, info) => {
  const path = info.outputPath('shop.har')
  const context = await browser.newContext({ recordHar: { path } })
  const page = await context.newPage()
  await page.goto(base)
  await expect(page.locator('p')).toHaveText('£42')
  await page.evaluate(async () => { await (await fetch('/pixel')).arrayBuffer(); await (await fetch('/echo?q=1', { method: 'POST', body: 'hello' })).text() })
  await context.close()
  const log = await read(path)
  expect(log.version).toBe('1.2')
  expect(log.pages).toHaveLength(1)
  expect(log.pages[0].title).toBe('Shop')
  const find = (end: string) => log.entries.find((entry: any) => entry.request.url === base + end)
  expect(find('/').response.content.text).toContain('<title>Shop</title>')
  expect(find('/').response.status).toBe(200)
  expect(find('/').pageref).toBe(log.pages[0].id)
  expect(JSON.parse(find('/api/price').response.content.text)).toEqual({ price: '£42' })
  expect(find('/pixel').response.content).toMatchObject({ encoding: 'base64', mimeType: 'image/png' })
  expect(find('/echo?q=1').request).toMatchObject({ method: 'POST', queryString: [{ name: 'q', value: '1' }], postData: { text: 'hello' } })
  expect(find('/echo?q=1').response.content.text).toBe('said hello')
  expect(find('/').timings.wait).toBeGreaterThanOrEqual(0)
})

test('content, mode and a filter decide what a recording holds', async ({ browser }, info) => {
  const path = info.outputPath('small', 'price.har')
  const context = await browser.newContext({ recordHar: { path, content: 'attach', mode: 'minimal', urlFilter: '**/api/**' } })
  const page = await context.newPage()
  await page.goto(base)
  await expect(page.locator('p')).toHaveText('£42')
  await context.close()
  const log = await read(path)
  expect(log.entries).toHaveLength(1)
  expect(log.pages).toBeUndefined()
  expect(log.entries[0].timings.wait).toBe(-1)
  const file = log.entries[0].response.content._file
  expect(file).toMatch(/^[0-9a-f]{40}\.json$/)
  expect(await readFile(info.outputPath('small', file), 'utf8')).toBe('{"price":"£42"}')
  expect((await readdir(info.outputPath('small'))).sort()).toEqual([file, 'price.har'].sort())
})

for (const name of ['shop.har', 'shop.zip']) {
  test(`${name} is recorded with update and played back without the server`, async ({ browser }, info) => {
    const path = info.outputPath(name)
    const first = await browser.newContext()
    await first.routeFromHAR(path, { update: true })
    const live = await first.newPage()
    await live.goto(base)
    await expect(live.locator('p')).toHaveText('£42')
    await first.close()
    hits = []

    const second = await browser.newContext()
    await second.routeFromHAR(path)
    const page = await second.newPage()
    const response = await page.goto(base)
    expect(response!.status()).toBe(200)
    await expect(page).toHaveTitle('Shop')
    await expect(page.locator('p')).toHaveText('£42')
    await expect(page.locator('p')).toHaveCSS('color', 'rgb(255, 0, 0)')
    expect(hits).toEqual([])
    await second.close()
  })
}

/** A recording written by hand, so the test says exactly what is in it. */
async function save(path: string, entries: { method?: string; url: string; status?: number; type?: string; text?: string; headers?: { name: string; value: string }[]; asked?: { name: string; value: string }[]; post?: { mimeType: string; text: string }; file?: string }[]) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, JSON.stringify({ log: { version: '1.2', creator: { name: 'hand', version: '1' }, entries: entries.map(({ method = 'GET', url, status = 200, type = 'text/html', text, headers = [], asked = [], post, file }) => ({
    startedDateTime: new Date(0).toISOString(), time: 1, cache: {}, timings: { send: 0, wait: 0, receive: 0 },
    request: { method, url, httpVersion: 'HTTP/1.1', cookies: [], headers: asked, queryString: [], headersSize: -1, bodySize: -1, ...(post && { postData: post }) },
    response: { status, statusText: '', httpVersion: 'HTTP/1.1', cookies: [], headers: [{ name: 'content-type', value: type }, ...headers], content: { size: -1, mimeType: type, text, _file: file }, redirectURL: '', headersSize: -1, bodySize: -1 },
  })) } }))
}

test('what a recording lacks is refused, or goes on to the server', async ({ page }, info) => {
  const path = info.outputPath('one.har')
  await save(path, [{ url: `${base}/`, text: '<title>Saved</title>' }])
  await page.routeFromHAR(path)
  await page.goto(base)
  await expect(page).toHaveTitle('Saved')
  expect(await page.evaluate(() => fetch('/api/price').then(() => 'answered', () => 'refused'))).toBe('refused')
  await page.unrouteAll()
  await page.routeFromHAR(path, { notFound: 'fallback' })
  expect(await page.evaluate(() => fetch('/api/price').then((r) => r.text()))).toBe('{"price":"£42"}')
  expect(hits).toEqual(['GET /api/price'])
})

test('url keeps a recording to some addresses', async ({ page }, info) => {
  const path = info.outputPath('api.har')
  await save(path, [{ url: `${base}/api/price`, type: 'application/json', text: '{"price":"£7"}' }, { url: `${base}/`, text: 'never used' }])
  await page.routeFromHAR(path, { url: /\/api\// })
  await page.goto(base)
  await expect(page.locator('p')).toHaveText('£7')
  expect(hits).toContain('GET /')
  expect(hits).not.toContain('GET /api/price')
})

test('the entry most like the request answers it', async ({ page }, info) => {
  const path = info.outputPath('many.har')
  await save(path, [
    { url: `${base}/`, text: '<title>Start</title>' },
    { method: 'POST', url: `${base}/echo`, type: 'text/plain', post: { mimeType: 'text/plain', text: 'one' }, text: 'answer one' },
    { method: 'POST', url: `${base}/echo`, type: 'text/plain', post: { mimeType: 'text/plain', text: 'two' }, text: 'answer two' },
    { url: `${base}/who`, type: 'text/plain', asked: [{ name: 'x-user', value: 'ann' }], text: 'Ann' },
    { url: `${base}/who`, type: 'text/plain', asked: [{ name: 'x-user', value: 'bob' }], text: 'Bob' },
  ])
  await page.routeFromHAR(path)
  await page.goto(base)
  const post = (body: string) => page.evaluate((body) => fetch('/echo', { method: 'POST', body }).then((r) => r.text()), body)
  expect(await post('two')).toBe('answer two')
  expect(await post('one')).toBe('answer one')
  expect(await page.evaluate(() => fetch('/who', { headers: { 'x-user': 'bob' } }).then((r) => r.text()))).toBe('Bob')
})

test('a recorded redirect takes the page to where it led', async ({ page }, info) => {
  const path = info.outputPath('moved.har')
  await save(path, [
    { url: `${base}/moved`, status: 302, headers: [{ name: 'location', value: '/landed' }], text: '' },
    { url: `${base}/landed`, text: '<title>Landed</title>' },
  ])
  await page.routeFromHAR(path)
  const response = await page.goto(`${base}/moved`)
  await expect(page).toHaveURL(`${base}/landed`)
  await expect(page).toHaveTitle('Landed')
  expect(response!.url()).toBe(`${base}/landed`)
  expect(await page.evaluate(() => fetch('/moved').then((r) => r.text()))).toContain('Landed')
})

test('a recording that is not there says so at once', async ({ page }, info) => {
  await expect(page.routeFromHAR(info.outputPath('none.har'))).rejects.toThrow(/ENOENT|no such file/)
})

test('headers show what went over the wire', async ({ page, context }) => {
  await context.addCookies([{ name: 'who', value: 'ann', url: base }])
  const response = (await page.goto(`${base}/api/price`))!
  expect(await response.headerValues('set-cookie')).toEqual(['seen=yes; Path=/', 'plan=free; Path=/; HttpOnly'])
  expect((await response.request().allHeaders()).cookie).toContain('who=ann')
  const sizes = await response.request().sizes()
  expect(sizes.responseBodySize).toBe(Buffer.byteLength('{"price":"£42"}'))
  expect(sizes.requestHeadersSize).toBeGreaterThan(50)
  expect(await response.httpVersion()).toBe('HTTP/1.1')
  expect(await response.serverAddr()).toMatchObject({ ipAddress: '127.0.0.1' })
})
