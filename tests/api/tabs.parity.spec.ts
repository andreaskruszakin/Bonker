import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test } from '@playwright/test'

// A new tab is announced once its first address has begun to load, so a test can read that address at once.
let server: Server
let base = ''
test.beforeAll(async () => {
  server = createServer((request, response) => {
    const answer = () => {
      if (request.url === '/file') response.setHeader('content-disposition', 'attachment; filename="a.txt"')
      response.setHeader('content-type', 'text/html').end(`<title>${request.url}</title><p>${request.url}</p>`)
    }
    if (request.url === '/late') setTimeout(answer, 400)
    else if (request.url === '/cut') request.socket.destroy()
    else answer()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => { server.closeAllConnections(); server.close() })

for (const [what, link] of [['keeps its opener', 'target="_blank" rel="opener"'], ['has no opener', 'target="_blank" rel="noopener"']]) {
  for (const path of ['/next', '/late']) {
    test(`a new tab that ${what} knows its address when it is announced, ${path}`, async ({ page, context }) => {
      await page.goto(base)
      await page.setContent(`<a href="${path}" ${link}>Go</a>`)
      const [tab] = await Promise.all([context.waitForEvent('page'), page.getByText('Go').click()])
      expect(tab.url()).toBe(base + path)
      await expect(tab.locator('p')).toHaveText(path)
    })
  }
}
test('a new tab that a route answers knows its address when it is announced', async ({ page, context }) => {
  await context.route('https://elsewhere.test/**', (route) => route.fulfill({ body: 'there', contentType: 'text/html' }))
  await page.goto(base)
  await page.setContent('<a href="https://elsewhere.test/a" target="_blank">Go</a>')
  const [tab] = await Promise.all([context.waitForEvent('page'), page.getByText('Go').click()])
  expect(tab.url()).toBe('https://elsewhere.test/a')
})
for (const [what, open] of [['nothing', 'window.open()'], ['about:blank', `window.open('about:blank')`]]) {
  test(`a window opened on ${what} is announced as it is`, async ({ page }) => {
    await page.goto(base)
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.evaluate((code) => { (0, eval)(code) }, open!)])
    expect(popup.url()).toBe('about:blank')
    await popup.evaluate(() => { document.body.innerHTML = '<p>written</p>' })
    await expect(popup.locator('p')).toHaveText('written')
  })
}
test('a new tab whose address fails is announced all the same', async ({ page, context }) => {
  await page.goto(base)
  await page.setContent('<a href="/cut" target="_blank">Go</a>')
  const [tab] = await Promise.all([context.waitForEvent('page', { timeout: 5000 }), page.getByText('Go').click()])
  expect(tab.url()).not.toContain('/cut')
})
test('a file that opens in a new tab is a download of the page with the link', async ({ page, context }) => {
  await page.goto(base)
  await page.setContent('<a href="/file" target="_blank">Go</a>')
  const inTab: string[] = []
  context.on('page', (tab) => { tab.on('download', (download) => inTab.push(download.url())) })
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.getByText('Go').click()])
  expect(download.url()).toBe(`${base}/file`)
  expect(download.suggestedFilename()).toBe('a.txt')
  expect(inTab).toEqual([])
})
