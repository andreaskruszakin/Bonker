// Frames of another origin: what a page may know of their window, and whose time they take. Our board of screens keeps
// each screen in a frame like this, and its own checks found both.
import { createServer, type Server } from 'node:http'
import { expect, test } from '@playwright/test'

let site: Server | undefined
const port = () => (site!.address() as { port: number }).port
test.beforeAll(async () => {
  site = createServer((request, response) => {
    // The page and its frame both ask for a process of their own.
    response.writeHead(200, { 'content-type': 'text/html', 'origin-agent-cluster': '?1' })
    if (request.url === '/busy') return response.end('<h1>Busy</h1><script>setInterval(() => { const end = performance.now() + 400; while (performance.now() < end); }, 500)</script>')
    if (request.url === '/inside') return response.end('<h1>Inside</h1>')
    response.end(`<h1>Outside</h1><iframe name="near" src="/inside"></iframe><iframe name="far" src="http://127.0.0.1:${port()}${request.url === '/with-busy' ? '/busy' : '/inside'}"></iframe>`)
  })
  await new Promise<void>((resolve) => site!.listen(0, resolve))
})
test.afterAll(() => { site?.closeAllConnections(); site?.close() })

test('a window that the page may not look into comes back empty', async ({ page }) => {
  await page.goto(`http://localhost:${port()}/`)
  const far = () => (document.querySelector('[name=far]') as HTMLIFrameElement).contentWindow as unknown
  expect(await page.evaluate(far)).toEqual({})
  expect(await page.evaluate(() => { const { contentWindow } = document.querySelector('[name=far]') as HTMLIFrameElement; return { name: 'far', windows: [contentWindow], at: contentWindow!.location } })).toEqual({ name: 'far', windows: [{}], at: {} })
  expect(await (await page.evaluateHandle(far)).jsonValue()).toEqual({})
})
test('an object that lets nobody list what it has comes back as undefined', async ({ page }) => {
  expect(await page.evaluate(() => new Proxy({}, { ownKeys() { throw new Error('No') } }))).toBeUndefined()
})
test('a busy frame with a process of its own leaves the page around it alone', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'The other two keep it in the process of the page')
  await page.goto(`http://localhost:${port()}/with-busy`)
  // The frame blocks its own process four times in these two seconds.
  const held = await page.evaluate(() => new Promise<number>((resolve) => {
    let last = performance.now(), held = 0
    const beat = setInterval(() => { const now = performance.now(); if (now - last > 300) held++; last = now }, 10)
    setTimeout(() => { clearInterval(beat); resolve(held) }, 2000)
  }))
  expect(held).toBeLessThan(2)
  await expect(page.frameLocator('[name=far]').locator('h1')).toHaveText('Busy')
})
