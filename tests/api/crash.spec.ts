import { expect, test } from 'bonker-browser'

// Only Chromium has an address that crashes the page on purpose.
test.beforeEach(({ browserName }) => { test.skip(browserName !== 'chromium') })

test('everything that waits for a page that crashes hears of it at once', async ({ page, context }) => {
  await page.setContent('<h1>Here</h1>')
  const waiting = [page.evaluate(() => new Promise(() => {})), page.locator('b').click(), page.locator('b').textContent(), page.waitForFunction(() => false), page.waitForSelector('b'), expect(page.locator('b')).toBeVisible({ timeout: 20_000 })]
  const ends = Promise.allSettled(waiting)
  await page.evaluate(() => 1)
  const crash = page.waitForEvent('crash')
  const from = performance.now()
  await page.goto('chrome://crash').catch(() => {})
  await crash
  for (const end of await ends) expect((end as PromiseRejectedResult).reason?.message).toContain('Page crashed')
  await expect(page.evaluate(() => 1)).rejects.toThrow('Page crashed')
  await expect(page.locator('h1').count()).rejects.toThrow('Page crashed')
  expect(performance.now() - from).toBeLessThan(5000)
  await page.close()
  const next = await context.newPage()
  await next.setContent('<h1>Again</h1>')
  await expect(next.locator('h1')).toHaveText('Again')
})

// Chromium 161 crashes when a frame like the inner one looks at the page around it, which Bonker did for a while.
test('a frame made from a blob in a page without an address is left alone', async ({ page }) => {
  await page.setContent(`<iframe></iframe><script>document.querySelector('iframe').src = URL.createObjectURL(new Blob(['<p>In</p>'], { type: 'text/html' }))</script>`)
  const frame = page.frameLocator('iframe')
  await expect(frame.locator('p')).toHaveText('In')
  await expect(frame.locator('b').click({ timeout: 400 })).rejects.toThrow('Timeout 400ms')
  await expect(frame.locator('p')).toHaveText('In')
})
