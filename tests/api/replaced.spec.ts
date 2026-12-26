// A frame or a page can be replaced while somebody waits for an element in it.
import { expect, test } from 'bonker-browser/test'

const later = (html: string) => `<iframe class="view"></iframe><script>
  const view = document.querySelector('iframe'); let times = 0
  const next = () => { const last = ++times === 6; view.src = URL.createObjectURL(new Blob([last ? ${JSON.stringify(html)} : '<p>Not yet</p>'], { type: 'text/html' })); if (!last) setTimeout(next, 40) }
  next()
</script>`

test('a function waits for its element while the frame is replaced again and again, and runs once', async ({ page }) => {
  await page.setContent(later('<b>Drawn</b>'))
  const drawn = page.frameLocator('.view').locator('b')
  const seen = await drawn.evaluate((element) => { const view = element.ownerDocument.defaultView as any; view.times = (view.times ?? 0) + 1; return [element.textContent, view.times] })
  expect(seen).toEqual(['Drawn', 1])
})
test('a handle waits for its element while the frame is replaced', async ({ page }) => {
  await page.setContent(later('<b>Drawn</b>'))
  const handle = await page.frameLocator('.view').locator('b').elementHandle()
  expect(await handle!.textContent()).toBe('Drawn')
})
test('a function that takes longer than the limit for finding the element still answers', async ({ page }) => {
  await page.setContent('<b>Slow</b>')
  expect(await page.locator('b').evaluate((element) => new Promise((done) => setTimeout(() => done(element.textContent), 1500)), undefined, { timeout: 200 })).toBe('Slow')
})
test('a function for an element that never comes says so', async ({ page }) => {
  await page.setContent('<b>Here</b>')
  const error = await page.locator('i').evaluate((element) => element.textContent, undefined, { timeout: 200 }).catch((error: Error) => error)
  expect((error as Error).message).toContain('locator.evaluate: Timeout 200ms exceeded')
  await expect(page.locator('b, i').evaluate((element) => element.textContent)).resolves.toBe('Here')
})
