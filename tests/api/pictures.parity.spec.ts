// Comparing a picture with a saved one. What counts as different has to be the same in both tools, or a project's
// saved pictures pass in one and fail in the other.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { expect, test } from '@playwright/test'
import { encodePng } from '../../src/media/png.ts'

/** A disc with a smooth edge, `shift` pixels to the right, and `spots` single pixels in another colour. */
function disc(shift: number, spots = 0) {
  const size = 48
  const data = new Uint8Array(size * size * 4).fill(255)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let inside = 0
    for (let i = 0; i < 64; i++) if ((x + ((i % 8) + 0.5) / 8 - 24 - shift) ** 2 + (y + ((i >> 3) + 0.5) / 8 - 24) ** 2 < 225) inside++
    data.fill(Math.round(255 - (225 * inside) / 64), (y * size + x) * 4, (y * size + x) * 4 + 3)
  }
  for (let i = 0; i < spots; i++) data.set([255, 0, 0, 255], (2 * size + 3 + i * 4) * 4)
  return encodePng({ width: size, height: size, data })
}
const kept = (name: string) => { const path = test.info().snapshotPath(name); mkdirSync(dirname(path), { recursive: true }); return path }
// Tests next to each other share the folder, so each process keeps to names of its own.
const [discs, pages] = [`disc-${process.pid}`, `page-${process.pid}`]
test.afterEach(() => { for (const name of [`${discs}.png`, `${pages}.png`]) rmSync(test.info().snapshotPath(name), { force: true }) })
const compare = (saved: Buffer, now: Buffer, options = {}) => {
  writeFileSync(kept(`${discs}.png`), saved)
  try { expect(now).toMatchSnapshot(`${discs}.png`, options); return 0 } catch (error) { return Number(/(\d+) pixels/.exec((error as Error).message)?.[1] ?? NaN) }
}
test('an edge drawn a hair to the side is the same picture, and a moved shape is not', () => {
  expect(compare(disc(0), disc(0))).toBe(0)
  expect(compare(disc(0), disc(0.35))).toBe(0)
  expect(compare(disc(0), disc(0.35), { threshold: 0 })).toBe(0)
  expect(test.info().attachments).toEqual([])
  expect(compare(disc(0), disc(3))).toBe(88)
  expect(test.info().attachments.map((entry) => entry.name).sort()).toEqual(['actual', 'diff', 'expected'].map((kind) => `${discs}-3-${kind}.png`))
})
test('single pixels count, up to what the test allows', () => {
  expect(compare(disc(0), disc(0, 5))).toBe(5)
  expect(compare(disc(0), disc(0, 5), { maxDiffPixels: 4 })).toBe(5)
  expect(compare(disc(0), disc(0, 5), { maxDiffPixels: 5 })).toBe(0)
  expect(compare(disc(0), disc(0, 5), { maxDiffPixelRatio: 0.01 })).toBe(0)
  expect(compare(disc(0), disc(0.35, 5))).toBe(5)
})
test('a page is compared with its saved picture, and what a failure leaves shows both', async ({ page }) => {
  await page.setContent('<h1>Hello</h1><p>One line of text</p>')
  writeFileSync(kept(`${pages}.png`), await page.screenshot({ animations: 'disabled', scale: 'css' }))
  await page.locator('h1').evaluate((h1) => { h1.textContent = 'Bye' })
  const error = await expect(page).toHaveScreenshot(`${pages}.png`, { timeout: 2000 }).then(() => undefined, (error: Error) => error)
  expect(error?.message).toMatch(/\d+ pixels/)
  expect(test.info().attachments.map((entry) => entry.name).sort()).toEqual(['actual', 'diff', 'expected'].map((kind) => `${pages}-${kind}.png`))
  await page.locator('h1').evaluate((h1) => { h1.textContent = 'Hello' })
  await expect(page).toHaveScreenshot(`${pages}.png`)
})
test('a page can draw with WebGL, with or without a graphics card, and the picture shows it', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Firefox has none in headless mode on a machine without a graphics card, in both tools')
  await page.setContent('<style>body{margin:0}canvas{display:block}</style><canvas width="40" height="40"></canvas>')
  const drawn = await page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true })
    gl?.clearColor(0, 0.6, 0, 1)
    gl?.clear(gl.COLOR_BUFFER_BIT)
    return Boolean(gl)
  })
  expect(drawn).toBe(true)
  const saved = Buffer.from(encodePng({ width: 40, height: 40, data: new Uint8Array(6400).map((_, i) => [0, 153, 0, 255][i % 4]!) }))
  expect(compare(saved, await page.locator('canvas').screenshot({ scale: 'css' }))).toBe(0)
})
test('a picture leaves a page without fields as it was', async ({ page }) => {
  await page.setContent('<main style="width:200px;height:80px">Still</main>')
  await page.evaluate(() => {
    const seen = (window as any).seen = [] as string[]
    new MutationObserver((changes) => { for (const { type, target } of changes) seen.push(`${type} ${target.nodeName}`) }).observe(document, { attributes: true, childList: true, subtree: true })
  })
  for (const animations of ['allow', 'disabled'] as const) await page.locator('main').screenshot({ animations })
  // Playwright wakes WebKit's animations with an empty style in the head, which draws nothing.
  expect(await page.evaluate(() => (window as any).seen.filter((line: string) => !line.endsWith(' HEAD')))).toEqual([])
})
test('a picture hides the caret in a field and gives the field its own back', async ({ page }) => {
  await page.setContent('<input id="own" style="caret-color:red" autofocus><input id="bare"><div id="host"></div>')
  await page.evaluate(() => {
    document.querySelector('#host')!.attachShadow({ mode: 'open' }).innerHTML = '<style>input{caret-color:lime}</style><input>'
    const seen = (window as any).seen = new Set<string>()
    const look = () => { for (const field of [...document.querySelectorAll('input'), document.querySelector('#host')!.shadowRoot!.querySelector('input')!]) seen.add(`${field.id || 'inside'} ${getComputedStyle(field).caretColor}`) }
    for (const root of [document, document.querySelector('#host')!.shadowRoot!]) new MutationObserver(look).observe(root, { attributes: true, childList: true, subtree: true })
  })
  await page.screenshot()
  expect(await page.evaluate(() => [...(window as any).seen].filter((line: string) => line.endsWith('rgba(0, 0, 0, 0)')).sort())).toEqual(['bare rgba(0, 0, 0, 0)', 'inside rgba(0, 0, 0, 0)', 'own rgba(0, 0, 0, 0)'])
  await expect(page.locator('#own')).toHaveCSS('caret-color', 'rgb(255, 0, 0)')
  await expect(page.locator('#host input')).toHaveCSS('caret-color', 'rgb(0, 255, 0)')
  expect(await page.locator('#bare').evaluate((field) => (field as HTMLElement).style.length)).toBe(0)
})
test('the style of a picture reaches into a shadow root', async ({ page }) => {
  await page.setContent('<div id="host"></div>')
  await page.evaluate(() => { document.querySelector('#host')!.attachShadow({ mode: 'open' }).innerHTML = '<style>p{margin:0;width:60px;height:40px;background:red}</style><p></p>' })
  const plain = await page.locator('#host').screenshot()
  const styled = await page.locator('#host').screenshot({ style: 'p{background:blue}' })
  expect(styled.equals(plain)).toBe(false)
  expect((await page.locator('#host').screenshot()).equals(plain)).toBe(true)
})
