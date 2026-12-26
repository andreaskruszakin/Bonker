// A test that asks for its context and no page. Bonker opens the page of a test before the test starts, and that
// must not show: not in the list, not as an event that came too early, and not in what an init script finds.
import { expect, test as base } from '@playwright/test'

const test = base.extend<{ heard: string[] }>({
  heard: async ({}, use) => { await use([]) },
  context: async ({ context, heard }, use) => { context.on('page', (page) => { heard.push(page.url()) }); await use(context) },
})
test.describe.configure({ mode: 'default' })

for (const nth of [1, 2, 3, 4]) {
  test(`a context starts without a page, ${nth}`, async ({ context, heard }) => {
    expect(context.pages()).toEqual([])
    await context.addInitScript(() => { (window as any).early = 'ran' })
    await context.exposeFunction('double', (n: number) => n * 2)
    const page = await context.newPage()
    expect(context.pages()).toEqual([page])
    expect(heard).toEqual(['about:blank'])
    expect(await page.evaluate(() => (window as any).early)).toBe('ran')
    expect(await page.evaluate(() => (window as any).double(4))).toBe(8)
    const second = await context.newPage()
    expect(context.pages()).toEqual([page, second])
    expect(heard).toHaveLength(2)
  })
  test(`the page of a test is announced to a context that listens, ${nth}`, async ({ page, context, heard }) => {
    expect(heard).toEqual(['about:blank'])
    expect(context.pages()).toEqual([page])
  })
  test(`a test without a page leaves nothing in the way of the next one, ${nth}`, async ({ context }) => {
    expect(context.pages()).toEqual([])
    await context.addCookies([{ name: 'left', value: '1', url: 'https://example.com' }])
  })
}
