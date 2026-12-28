import { expect, test } from '@playwright/test'

// A browser starts an animation a frame or more after the element appeared, later still when the page is busy. Until
// then the element stands at the animation's first position, and two looks at it agree.
const growing = (round: number, busy = [0, 5, 20][round % 3], wait = [3, 11, 30, 70][round % 4]) => `<!doctype html><style>
  @keyframes grow { from { opacity: 0; transform: translateY(4px) scale(.96) } }
  aside { width: 200px; height: 100px; background: #2563eb; animation: grow 220ms cubic-bezier(.22, 1, .36, 1) }
</style><main></main><script>
  setTimeout(() => {
    document.querySelector('main').append(document.createElement('aside'))
    for (const start = performance.now(); performance.now() - start < ${busy};);
  }, ${wait})
</script>`

test('what grows in has its full size after scrollIntoViewIfNeeded, on a busy page too', async ({ page }) => {
  const heights: number[] = []
  for (let round = 0; round < 24; round++) {
    await page.goto('about:blank')
    await page.setContent(growing(round), { waitUntil: 'commit' })
    const panel = page.locator('aside')
    await panel.scrollIntoViewIfNeeded()
    heights.push(await panel.evaluate((element) => Math.round(element.getBoundingClientRect().height * 10) / 10))
  }
  expect(heights).toEqual(heights.map(() => 100))
})

test('a picture of something that grows in shows it at its full size', async ({ page }) => {
  const sizes: string[] = []
  for (let round = 0; round < 12; round++) {
    await page.goto('about:blank')
    await page.setContent(growing(round), { waitUntil: 'commit' })
    const picture = await page.locator('aside').screenshot({ scale: 'css' })
    sizes.push(`${picture.readUInt32BE(16)}x${picture.readUInt32BE(20)}`)
  }
  expect(sizes).toEqual(sizes.map(() => '200x100'))
})
