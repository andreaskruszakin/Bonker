// A click on something that slides in takes the movement to its end and presses there. The first tests check that the
// press lands where the element stays. The rest are pages where the end of a movement is not the end of the matter.
import { expect, test, type Page } from 'bonker-browser/test'

const length = 950
/** A panel that comes in from the right, and what was true at the moment its button was pressed. */
async function slide(page: Page, start: string, style = '') {
  await page.setContent(`<!doctype html><style>
      body { margin: 0; overflow: hidden } #panel { position: fixed; top: 0; right: 0; width: 300px; height: 200px }
      .moves { transition: transform ${length}ms ease-out } .away { transform: translateX(300px) }
      @keyframes in { from { transform: translateX(300px) } to { transform: none } }
      @keyframes toast { 0% { transform: translateX(300px) } 40% { transform: none } 60% { transform: none } 100% { transform: translateX(300px) } }
      ${style}
    </style><div id="panel" class="moves away"><button id="save">Save</button></div><p id="pressed"></p><script>
      var ready = false
      save.addEventListener('mousedown', () => { pressed.textContent = JSON.stringify({ left: Math.round(panel.getBoundingClientRect().left), ready }) })
    </script>`)
  const from = performance.now()
  await page.evaluate(start)
  await page.locator('#save').click()
  return { took: performance.now() - from, ...JSON.parse((await page.locator('#pressed').textContent())!) as { left: number; ready: boolean } }
}
const enters = {
  'a transition': `panel.classList.remove('away')`,
  'an animation in the style sheet': `panel.classList.remove('moves', 'away'); panel.style.animation = 'in ${length}ms'`,
  'an animation the page started': `panel.classList.remove('moves', 'away'); panel.animate([{ transform: 'translateX(300px)' }, { transform: 'none' }], { duration: ${length} })`,
  'a slide that makes the box around it scroll': `const box = document.createElement('div'); box.style.cssText = 'position: fixed; inset: 0; overflow: hidden'
    document.body.append(box); box.append(panel); panel.style.position = 'absolute'; box.scrollLeft = 300; panel.classList.remove('away')`,
}
for (const [how, start] of Object.entries(enters)) test(`a click doesn't sit out ${how}, and lands where it ends`, async ({ page }) => {
  // The quickest of three, because a busy machine can take this long by itself.
  const times: number[] = []
  while (times.length < 3 && !times.some((took) => took < length)) { await page.goto('about:blank'); const { took, left } = await slide(page, start); expect(left).toBe(980); times.push(took) }
  expect(Math.min(...times)).toBeLessThan(length)
})
test('the page hears that the movement is over before the press', async ({ page }) => {
  expect(await slide(page, `panel.ontransitionend = () => { ready = true }; panel.classList.remove('away')`)).toMatchObject({ left: 980, ready: true })
  expect(await slide(page, `panel.onanimationend = () => { requestAnimationFrame(() => { ready = true }) }; ${enters['an animation in the style sheet']}`)).toMatchObject({ left: 980, ready: true })
  expect(await slide(page, `panel.classList.remove('moves', 'away'); panel.animate([{ transform: 'translateX(300px)' }, { transform: 'none' }], ${length}).finished.then(() => { ready = true })`)).toMatchObject({ left: 980, ready: true })
})
test('a page that times the end by itself keeps its time', async ({ page }) => {
  expect(await slide(page, `setTimeout(() => { ready = true }, ${length}); panel.classList.remove('away')`)).toMatchObject({ left: 980, ready: true })
  expect(await slide(page, `const until = performance.now() + ${length}; const step = () => { if (performance.now() < until) requestAnimationFrame(step); else ready = true }; step(); panel.classList.remove('away')`)).toMatchObject({ left: 980, ready: true })
})
test('a message that comes, waits and leaves is pressed while it is there', async ({ page }) => {
  const { left } = await slide(page, `panel.classList.remove('moves'); panel.style.animation = 'toast ${length * 3}ms'`)
  expect(left).toBe(980)
})
test('only what carries the element is taken to its end', async ({ page }) => {
  await slide(page, `document.body.insertAdjacentHTML('beforeend', '<div id="other" style="width:10px;height:10px;transition:margin-left 20s linear"></div>'); other.offsetLeft; other.style.marginLeft = '400px'; panel.classList.remove('away')`)
  expect(await page.evaluate(() => document.getElementById('other')!.offsetLeft)).toBeLessThan(200)
})
test('something that never stops is still no target', async ({ page }) => {
  await page.setContent('<!doctype html><style>@keyframes go { from { margin-left: 0 } to { margin-left: 300px } }</style><button style="animation: go 1s infinite alternate linear">Go</button>')
  await expect(page.getByRole('button').click({ timeout: 700 })).rejects.toThrow(/not stable/)
})
test('--patient, and a test that asks for it, watch the movement', async ({ browser }) => {
  const context = await browser.newContext({ waitForAnimations: true })
  const { took, left } = await slide(await context.newPage(), enters['a transition'])
  expect(left).toBe(980)
  expect(took).toBeGreaterThan(length - 20)
  await context.close()
})
