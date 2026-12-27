// A page that swaps an element for a new one can have both for a moment. Bonker looks in every frame, so it sees
// that moment, and a test that means one element must not fail because of it. When both stay, it must.
import { expect, test } from 'bonker-browser/test'
import type { Page } from 'bonker-browser'

/** Two buttons of the same name, and what happens to the first. */
const both = (then = '') => `<!doctype html><button>Save</button><button>Save</button><script>const first = document.querySelector('button'); document.body.onclick = (event) => { document.title = 'pressed ' + [...document.querySelectorAll('button')].indexOf(event.target) }; ${then}</script>`
const save = (page: Page) => page.getByRole('button', { name: 'Save' })

const uses: Record<string, (page: Page) => Promise<unknown>> = {
  'a click': async (page) => { await save(page).click(); await expect(page).toHaveTitle('pressed 0') },
  'a check': (page) => expect(save(page)).toHaveText('Save'),
  'a check that is turned round': (page) => expect(save(page)).not.toBeDisabled(),
  'a check of what is in view': (page) => expect(save(page)).toBeInViewport(),
  'a wait': (page) => save(page).waitFor(),
  'a read': async (page) => expect(await save(page).textContent()).toBe('Save'),
  'a function on the element': async (page) => expect(await save(page).evaluate((element) => element.textContent)).toBe('Save'),
  'a handle': async (page) => expect(await (await save(page).elementHandle()).textContent()).toBe('Save'),
}
const leaves = {
  'a timer': `setTimeout(() => first.remove(), 200)`,
  'a fade': `first.animate([{ opacity: 1 }, { opacity: 0 }], 200).onfinish = () => first.remove()`,
  'a few frames': `let left = 12; const step = () => { if (--left) requestAnimationFrame(step); else first.remove() }; requestAnimationFrame(step)`,
}
for (const [what, use] of Object.entries(uses)) for (const [how, script] of Object.entries(leaves)) {
  test(`${what} waits for the old element to go after ${how}`, async ({ page }) => {
    await page.setContent(both(script))
    await use(page)
  })
}

for (const [what, use] of Object.entries(uses)) {
  test(`${what} says at once that there are two on a page with nothing left to do`, async ({ page }) => {
    await page.setContent(both())
    const start = Date.now()
    await expect(use(page)).rejects.toThrow(/strict mode violation: getByRole\('button', { name: 'Save' }\) resolved to 2 elements/)
    expect(Date.now() - start).toBeLessThan(900)
  })
}
test('on a page that never rests it says so after a second', async ({ page }) => {
  await page.setContent(both('setInterval(() => { document.title = Date.now() }, 20)'))
  const start = Date.now()
  await expect(save(page).click()).rejects.toThrow(/strict mode violation/)
  expect(Date.now() - start).toBeGreaterThan(900)
  expect(Date.now() - start).toBeLessThan(5000)
})
test('a limit shorter than that ends with the same words', async ({ page }) => {
  await page.setContent(both('setInterval(() => { document.title = Date.now() }, 20)'))
  await expect(save(page).click({ timeout: 200 })).rejects.toThrow(/strict mode violation/)
  await expect(expect(save(page)).toHaveText('Save', { timeout: 200 })).rejects.toThrow(/strict mode violation/)
})
