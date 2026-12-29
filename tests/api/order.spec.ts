import { createServer } from 'node:http'
import { expect, test, type Page } from '@playwright/test'

// A test may ask the page something without waiting for it, and go on. What it asked has begun by the time the next
// click, key or answer gets there. Playwright mostly keeps this order and doesn't promise it: a function and a key
// take two ways into Chromium, and on two processors the key now and then wins. So this is not a parity file.

test.describe('what the test asked for first comes first', () => {
  const next = (page: Page, type: string) => page.evaluate((type) => new Promise<string>((heard) => { addEventListener(type, () => heard(type), { once: true, capture: true }); setTimeout(() => heard('missed'), 10_000) }), type)
  test.beforeEach(async ({ page }) => {
    await page.setContent('<button>Go</button><input>')
    // Something in the page listens for sizes, so that it has a frame to wait for.
    await page.evaluate(() => new ResizeObserver(() => {}).observe(document.body))
    await page.getByRole('button').click()
  })
  test('a key', async ({ page }) => { const heard = next(page, 'keydown'); await page.keyboard.press('a'); expect(await heard).toBe('keydown') })
  test('a key that goes down', async ({ page }) => { const heard = next(page, 'keydown'); await page.keyboard.down('a'); expect(await heard).toBe('keydown') })
  test('text', async ({ page }) => { await page.locator('input').click(); const heard = next(page, 'input'); await page.keyboard.insertText('a'); expect(await heard).toBe('input') })
  test('a move', async ({ page }) => { const heard = next(page, 'mousemove'); await page.mouse.move(300, 300); expect(await heard).toBe('mousemove') })
  test('a press', async ({ page }) => { const heard = next(page, 'mousedown'); await page.mouse.down(); expect(await heard).toBe('mousedown'); await page.mouse.up() })
  test('a release', async ({ page }) => { await page.mouse.down(); const heard = next(page, 'mouseup'); await page.mouse.up(); expect(await heard).toBe('mouseup') })
  test('a click', async ({ page }) => { const heard = next(page, 'click'); await page.getByRole('button').click(); expect(await heard).toBe('click') })
  test('a wheel', async ({ page }) => { const heard = next(page, 'wheel'); await page.mouse.wheel(0, 10); expect(await heard).toBe('wheel') })
  test('a new size', async ({ page }) => { const heard = next(page, 'resize'); await page.setViewportSize({ width: 500, height: 500 }); expect(await heard).toBe('resize') })
  test('a new colour scheme', async ({ page }) => {
    const heard = page.evaluate(() => new Promise<string>((heard) => { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => heard('changed'), { once: true }); setTimeout(() => heard('missed'), 10_000) }))
    await page.emulateMedia({ colorScheme: 'dark' })
    expect(await heard).toBe('changed')
  })
  test('a clock', async ({ page }) => {
    await page.clock.install()
    await page.getByRole('button').click()
    const heard = page.evaluate(() => new Promise<string>((heard) => { const from = Date.now(); const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { if (Date.now() - from > 50_000) heard('jumped'); else if (performance.now() < 40_000) port2.postMessage(0) }; port2.postMessage(0) }))
    await page.clock.fastForward(60_000)
    expect(await Promise.race([heard, new Promise((late) => setTimeout(() => late('missed'), 10_000))])).toBe('jumped')
  })
})
test('an answer that the test holds back comes after what it asked the page before', async ({ page }) => {
  const server = createServer((request, response) => {
    if (request.url === '/words') return void setTimeout(() => response.end('arrived'), 10)
    response.writeHead(200, { 'content-type': 'text/html' })
    response.end('<button>Go</button><script>new ResizeObserver(() => {}).observe(document.body); document.querySelector("button").onclick = () => fetch("/words").then((answer) => answer.text()).then((words) => { document.body.append(words) })</script>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  let held: ((go: () => void) => void) | undefined
  await page.route('**/words', async (route) => { await new Promise<void>((go) => held!(go)); await route.continue() })
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/`)
  for (let round = 0; round < 10; round++) {
    const asked = new Promise<() => void>((resolve) => { held = resolve })
    await page.getByRole('button').click()
    const go = await asked
    const heard = page.evaluate(() => new Promise<string>((heard) => { new MutationObserver(() => heard('seen')).observe(document.body, { childList: true }); setTimeout(() => heard('missed'), 10_000) }))
    go()
    expect(await heard).toBe('seen')
  }
  server.closeAllConnections()
  server.close()
})

test('a wheel reaches a page that began to listen a moment ago', async ({ page }) => {
  for (let round = 0; round < 10; round++) {
    await page.setContent('<div style="height:100px;width:200px;overflow:auto"><p style="height:900px">Text</p></div>')
    await page.mouse.move(50, 60)
    const heard = await page.evaluateHandle(() => { const heard = { count: 0 }; addEventListener('wheel', () => { heard.count++ }, true); return heard })
    await page.mouse.wheel(0, 40)
    await expect.poll(() => heard.evaluate(({ count }) => count), { timeout: 1000 }).toBeGreaterThan(0)
    await expect.poll(() => page.locator('div').evaluate((box) => box.scrollTop), { timeout: 1000 }).toBeGreaterThan(0)
  }
})

// React draws what a pointer changed a few turns after it, and only then sets the timer that shows a label. The clock
// used to be moved before that, so the label never came. Playwright misses it too, after three turns.
for (const [name, move] of [['runFor', (page: Page) => page.clock.runFor(16)], ['fastForward', (page: Page) => page.clock.fastForward(16)]] as const)
  test(`${name} runs a timer that the page is a few turns away from setting`, async ({ page }) => {
    await page.clock.install()
    await page.setContent(`<button>Archive</button><output></output><script>
      const { port1, port2 } = new MessageChannel(); let left = 3, sum = 1
      port1.onmessage = () => {
        for (let i = 0; i < 4e6; i++) sum = Math.imul(sum, 31) + i
        if (--left) port2.postMessage(sum)
        else setTimeout(() => { document.querySelector('output').textContent = 'Archived' })
      }
      document.querySelector('button').onmouseenter = () => port2.postMessage(sum)
    </script>`)
    await page.clock.pauseAt(Date.now() + 10_000)
    const { x, y } = (await page.getByRole('button').boundingBox())!
    await page.mouse.move(x + 5, y + 5)
    await move(page)
    expect(await page.locator('output').textContent()).toBe('Archived')
  })
