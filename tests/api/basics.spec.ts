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
test('a picture shows the change made on the line before it', async ({ page }) => {
  await page.setViewportSize({ width: 40, height: 40 })
  await page.setContent('<style>body{margin:0}</style>')
  const read = await page.context().newPage()
  for (const color of ['rgb(200, 30, 40)', 'rgb(10, 180, 90)', 'rgb(40, 60, 220)', 'rgb(255, 255, 255)', 'rgb(0, 0, 0)']) {
    await page.evaluate((value) => { document.body.style.background = value }, color)
    const picture = (await page.screenshot()).toString('base64')
    expect(await read.evaluate(async (data) => { const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode(); const pen = document.createElement('canvas').getContext('2d')!; pen.drawImage(image, 0, 0); return `rgb(${[...pen.getImageData(5, 5, 1, 1).data].slice(0, 3).join(', ')})` }, picture)).toBe(color)
  }
})
test('a key press reaches a button that the page redraws while it starts', async ({ page }) => {
  await page.route('http://redraws.test/', (route) => route.fulfill({ contentType: 'text/html', body: `<main></main><output></output><script>
    const draw = () => { document.querySelector('main').innerHTML = '<button onclick="document.querySelector(\\'output\\').textContent = \\'opened\\'">Open</button>' }
    draw(); let left = 8; const again = () => { if (left--) { setTimeout(again, 30); draw() } }; setTimeout(again, 30)
  </script>` }))
  await page.goto('http://redraws.test/')
  await page.getByRole('button', { name: 'Open' }).press('Enter')
  await expect(page.locator('output')).toHaveText('opened')
})
