// A route sees every request it matches, whatever the browser remembers. The page below is built
// from files that may be kept for an hour, so a second visit would not ask for any of them.
import { createServer, type Server } from 'node:http'
import { expect, test, type Page } from '@playwright/test'

let server: Server
let base = ''
let hits: string[] = []
const keep = { 'cache-control': 'public, max-age=3600' }
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
test.beforeAll(async () => {
  server = createServer((request, response) => {
    const { pathname } = new URL(request.url!, 'http://x')
    hits.push(pathname)
    const send = (type: string, body: string | Buffer, more: Record<string, string> = keep, status = 200) => { response.writeHead(status, { 'content-type': type, 'content-length': Buffer.byteLength(body), ...more }); response.end(body) }
    if (pathname === '/app.js') return send('text/javascript', 'window.ran = "server"; document.documentElement.dataset.ran = "yes"')
    if (pathname === '/app.css') return send('text/css', 'h1 { color: rgb(255, 0, 0) }')
    if (pathname === '/pixel.png') return send('image/png', pixel)
    if (pathname === '/data.json') return send('application/json', '{"from":"server"}')
    if (pathname === '/old.js') return send('text/plain', '', { ...keep, location: '/moved/new.js' }, 301)
    if (pathname === '/moved/new.js') return send('text/javascript', 'window.moved = "server"')
    send('text/html', `<title>Shop</title><link rel="stylesheet" href="/app.css"><h1>Shop</h1><img src="/pixel.png"><script src="/app.js"></script>${pathname === '/moving' ? '<script src="/old.js"></script>' : ''}`, {})
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.beforeEach(() => { hits = [] })
test.afterAll(() => { server.closeAllConnections(); server.close() })
const files = ['/app.css', '/app.js', '/pixel.png']
const visit = async (page: Page, path = '/') => { await page.goto(base + path); await expect(page.locator('html[data-ran]')).toHaveCount(1) }

test('a route sees a file the page already has, on every visit', async ({ page }) => {
  await visit(page)
  const seen: string[] = []
  await page.route(/app\.|pixel/, async (route) => { seen.push(new URL(route.request().url()).pathname); await route.continue() })
  for (const round of [1, 2, 3]) {
    seen.length = 0
    if (round === 3) await page.reload(); else await visit(page, `/visit-${round}`)
    // Firefox asks for the stylesheet twice while routes are on, under Playwright as well.
    await expect.poll(() => [...new Set(seen)].sort(), { message: `visit ${round}` }).toEqual(files)
  }
})

test('a route can replace a file the page already has', async ({ page }) => {
  await visit(page)
  await page.route('**/app.js', (route) => route.fulfill({ contentType: 'text/javascript', headers: keep, body: 'window.ran = "route"; document.documentElement.dataset.ran = "yes"' }))
  await visit(page, '/again')
  expect(await page.evaluate(() => (window as any).ran)).toBe('route')
  await page.unroute('**/app.js')
  await page.route('**/app.js', (route) => route.fulfill({ contentType: 'text/javascript', headers: keep, body: 'window.ran = "second"; document.documentElement.dataset.ran = "yes"' }))
  await visit(page, '/third')
  expect(await page.evaluate(() => (window as any).ran)).toBe('second')
})

test('a file that moved is seen at its old address every time', async ({ page }) => {
  await visit(page, '/moving')
  let seen = 0
  await page.route('**/old.js', async (route) => { seen++; await route.continue() })
  for (const round of [1, 2, 3]) { await visit(page, '/moving'); await expect.poll(() => seen).toBe(round) }
})

test('a page sees its own routes after another page loaded the same files', async ({ page, context }) => {
  await visit(page)
  const seen: string[] = []
  await page.route('**/app.js', async (route) => { seen.push('app'); await route.continue() })
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.evaluate(() => { window.open('/popup') })])
  await expect(popup.locator('html[data-ran]')).toHaveCount(1)
  await visit(page, '/two')
  await expect.poll(() => seen).toEqual(['app'])
  await visit(popup, '/three')
  await visit(page, '/four')
  await expect.poll(() => seen).toEqual(['app', 'app'])
  expect(context.pages()).toHaveLength(2)
})

test('calls made by the page are seen each time, and it reads what the server said', async ({ page }) => {
  await visit(page)
  let seen = 0
  const ask = () => page.evaluate(async () => { const answer = await fetch('/data.json'); return [answer.headers.get('cache-control'), (await answer.json()).from] })
  await ask()
  await page.route('**/data.json', async (route) => { seen++; await route.continue() })
  expect(await ask()).toEqual(['public, max-age=3600', 'server'])
  expect(await ask()).toEqual(['public, max-age=3600', 'server'])
  expect(seen).toBe(2)
})

test('an answer shows the headers the server sent', async ({ page }) => {
  await page.route('**/*', (route) => route.continue())
  const [answer] = await Promise.all([page.waitForResponse('**/app.js'), visit(page)])
  expect(answer.headers()['cache-control']).toBe('public, max-age=3600')
  expect(await answer.headerValue('cache-control')).toBe('public, max-age=3600')
  expect(await answer.text()).toContain('window.ran')
})
