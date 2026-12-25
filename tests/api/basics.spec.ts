import { test, expect } from '@playwright/test'

test('fills a field and clicks a button', async ({ page }) => {
  await page.setContent(`<label>Name <input></label><button onclick="document.querySelector('p').textContent = 'Hello ' + document.querySelector('input').value">Greet</button><p></p>`)
  await page.getByLabel('Name').fill('Ada')
  await page.getByRole('button', { name: 'Greet' }).click()
  await expect(page.locator('p')).toHaveText('Hello Ada')
})
test('keeps contexts apart', async ({ page, context, browser }) => {
  expect(context.pages()).toContain(page)
  const other = await browser.newContext()
  expect(await other.newPage()).not.toBe(page)
  await other.close()
})
test.describe('hooks', () => {
  test.describe.configure({ mode: 'default' })
  const order: string[] = []
  test.beforeAll(() => { order.push('all') })
  test.beforeEach(() => { order.push('each') })
  test.afterEach(() => { order.push('after') })
  test('first', () => { expect(order).toEqual(['all', 'each']) })
  test('second', () => { expect(order).toEqual(['all', 'each', 'after', 'each']) })
})
