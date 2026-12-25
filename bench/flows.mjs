// The jobs both tools run. The code is the same for each, written the way Playwright's docs show it.
import { pathToFileURL } from 'node:url'

const local = (name) => pathToFileURL(new URL(`../examples/${name}`, import.meta.url).pathname.replaceAll('%20', ' ')).href

export const flows = {
  async checkout(page, expect, shot) {
    await page.goto(local('checkout.html'))
    await page.getByLabel('Name').fill('Alex')
    await page.getByRole('button', { name: 'Place order' }).click()
    await expect(page.getByText('Paid by Alex')).toBeVisible()
    await shot('receipt')
  },
  async counter(page, expect, shot) {
    await page.goto(local('counter.html'))
    for (let step = 1; step <= 10; step++) {
      await page.getByRole('button', { name: 'Next step' }).click()
      await expect(page.locator('#value')).toHaveText(String(step))
      await shot(step)
    }
  },
}
