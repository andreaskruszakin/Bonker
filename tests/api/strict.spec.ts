// `isolation: 'strict'` is for a suite that would rather have a new context every time than a cleared one.
import { expect, test } from 'bonker-browser/test'

test.describe.configure({ mode: 'default' })
test.use({ isolation: 'strict' })
const seen: string[] = []
for (const nth of [1, 2, 3, 4, 5, 6]) test(`a test gets a context of its own, ${nth}`, async ({ context, page }) => {
  await page.setContent('<p>x</p>')
  seen.push((context as any)._driver.id ?? nth)
  if (nth === 6) expect(new Set(seen).size).toBe(6)
})
