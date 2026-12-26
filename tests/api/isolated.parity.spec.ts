// A frame from another site runs in its own process when the browser isolates sites, as the one a
// person uses does. Such a frame has to work like any other. Firefox keeps it in the page's process here.
import { createServer, type Server } from 'node:http'
import { chromium, expect, firefox, test, type Browser, type Page } from '@playwright/test'

test.skip(({ browserName }) => browserName === 'webkit', 'WebKit has no switch for it')

let site: Server | undefined
let port = 0
let browser: Browser
let page: Page
const near = (path: string) => `http://127.0.0.1:${port}${path}`
const far = (path: string) => `http://localhost:${port}${path}`
test.beforeAll(async ({ browserName }) => {
  site = createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url!, 'http://x')
    if (pathname === '/data.json') { response.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }); return response.end('{"from":"server"}') }
    response.writeHead(200, { 'content-type': 'text/html' })
    const inner = searchParams.get('holds')
    response.end(`<!doctype html><title>${pathname}</title><style>body { margin: 20px } iframe { border: 0; width: 500px; height: 300px } @media (prefers-color-scheme: dark) { h1 { color: rgb(1, 2, 3) } }</style>
<h1>${pathname}</h1><script>window.early = window.fromTest ?? 'nothing'</script>
<button id="press" onclick="this.textContent = 'Pressed'">Press</button><input aria-label="Name"><input type="file" aria-label="File"><a href="${near('/home')}">Home</a>
${inner ? `<iframe src="${inner}"></iframe>` : ''}`)
  })
  await new Promise<void>((resolve) => site!.listen(0, resolve))
  port = (site!.address() as { port: number }).port
  browser = await (browserName === 'firefox' ? firefox.launch() : chromium.launch({ args: ['--site-per-process'] }))
})
test.beforeEach(async () => { page = await browser.newPage() })
test.afterEach(async () => { await page?.close() })
test.afterAll(async () => { await browser?.close(); site?.closeAllConnections(); site?.close() })
const outer = () => near(`/outer?holds=${encodeURIComponent(far('/pay'))}`)

test('a frame from another site is listed, read and used', async () => {
  await page.goto(outer())
  const pay = page.frames()[1]!
  expect(pay.url()).toBe(far('/pay'))
  expect(pay.parentFrame()).toBe(page.mainFrame())
  expect(await pay.title()).toBe('/pay')
  const inside = page.frameLocator('iframe')
  await expect(inside.locator('h1')).toHaveText('/pay')
  await inside.getByRole('button', { name: 'Press' }).click()
  await expect(inside.locator('#press')).toHaveText('Pressed')
  await inside.getByLabel('Name').fill('Ada')
  await inside.getByLabel('Name').press('End')
  await page.keyboard.type(' L')
  await expect(inside.getByLabel('Name')).toHaveValue('Ada L')
  await inside.getByLabel('File').setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') })
  expect(await inside.getByLabel('File').evaluate((node: HTMLInputElement) => node.files![0]!.name)).toBe('note.txt')
  const box = (await inside.locator('#press').boundingBox())!
  const frame = (await page.locator('iframe').boundingBox())!
  expect(box.x).toBeCloseTo(frame.x + 20, 0)
})

test('handles go in and out of it', async () => {
  await page.goto(outer())
  const element = (await page.$('iframe'))!
  const pay = (await element.contentFrame())!
  expect(pay.url()).toBe(far('/pay'))
  const button = (await pay.$('button'))!
  expect(await pay.evaluate((node) => node.textContent, button)).toBe('Press')
  await button.click()
  expect(await button.textContent()).toBe('Pressed')
  expect(await (await pay.evaluateHandle(() => ({ here: location.hostname }))).jsonValue()).toEqual({ here: 'localhost' })
})

test('scripts, functions, logs and media reach it', async () => {
  const calls: string[] = []
  const logs: string[] = []
  await page.addInitScript(() => { (window as any).fromTest = 'the test' })
  await page.exposeFunction('tell', (what: string) => { calls.push(what); return what.length })
  page.on('console', (message) => logs.push(message.text()))
  await page.goto(outer())
  const pay = page.frames()[1]!
  expect(await pay.evaluate(() => (window as any).early)).toBe('the test')
  expect(await pay.evaluate(() => (window as any).tell('hello'))).toBe(5)
  expect(calls).toEqual(['hello'])
  await pay.evaluate(() => console.log('from inside'))
  await expect.poll(() => logs).toEqual(['from inside'])
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.frameLocator('iframe').locator('h1')).toHaveCSS('color', 'rgb(1, 2, 3)')
})

test('a route answers what it asks for', async () => {
  await page.goto(outer())
  const pay = page.frames()[1]!
  const load = () => pay.evaluate(async () => (await fetch('/data.json')).json())
  const [response] = await Promise.all([page.waitForResponse('**/data.json'), load()])
  expect(await response.json()).toEqual({ from: 'server' })
  expect(response.frame()).toBe(pay)
  await page.route('**/data.json', (route) => route.fulfill({ json: { from: 'route' } }))
  expect(await load()).toEqual({ from: 'route' })
  await page.route('**/pay', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Made up</h1>' }))
  await page.reload()
  await expect(page.frameLocator('iframe').locator('h1')).toHaveText('Made up')
})

test('it can hold a frame of its own, move home and be removed', async () => {
  await page.goto(near(`/outer?holds=${encodeURIComponent(far(`/middle?holds=${encodeURIComponent(near('/deep'))}`))}`))
  expect(page.frames().map((frame) => new URL(frame.url()).pathname)).toEqual(['/outer', '/middle', '/deep'])
  const deep = page.frameLocator('iframe').frameLocator('iframe')
  await deep.locator('#press').click()
  await expect(deep.locator('#press')).toHaveText('Pressed')
  const middle = page.frames()[1]!
  await page.frameLocator('iframe').first().getByRole('link', { name: 'Home' }).click()
  await expect(page.frameLocator('iframe').locator('h1')).toHaveText('/home')
  expect(page.frames()).toHaveLength(2)
  expect(page.frames()[1]).toBe(middle)
  await middle.goto(far('/pay'))
  await expect(page.frameLocator('iframe').locator('h1')).toHaveText('/pay')
  expect(page.frames()[1]).toBe(middle)
  const gone = page.waitForEvent('framedetached')
  await page.evaluate(() => document.querySelector('iframe')!.remove())
  expect(await gone).toBe(middle)
  expect(page.frames()).toHaveLength(1)
})

test('it can be far down the page, and can open a dialog', async () => {
  await page.goto(outer())
  await page.evaluate(() => { document.querySelector('iframe')!.style.marginTop = '3000px' })
  const inside = page.frameLocator('iframe')
  await inside.locator('#press').click()
  await expect(inside.locator('#press')).toHaveText('Pressed')
  const heard: string[] = []
  page.on('dialog', async (dialog) => { heard.push(dialog.message()); await dialog.accept() })
  expect(await page.frames()[1]!.evaluate(() => confirm('Pay now?'))).toBe(true)
  expect(heard).toEqual(['Pay now?'])
})
