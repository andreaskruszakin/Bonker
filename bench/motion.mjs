// How close each way of recording gets to a movement whose exact position is known at every moment.
//   node bench/motion.mjs [rounds]     needs `npm i --prefix bench` and FFmpeg
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import playwright from '@playwright/test'
import * as bonker from '../dist/index.js'
import { edges, html, score, size } from './moving.mjs'

const rounds = Number(process.argv[2] ?? 5)
const file = fileURLToPath(new URL('motion.jsonl', import.meta.url))
async function open(lib, engine, context = {}) {
  const browser = await lib[engine].launch()
  const owner = await browser.newContext({ viewport: size, ...context })
  const page = await owner.newPage()
  await page.setContent(html)
  return { browser, owner, page, go: page.getByRole('button') }
}
async function video(engine, folder, fps) {
  const { browser, owner, page, go } = await open(playwright, engine, { recordVideo: { dir: folder, size, fps } })
  await page.waitForTimeout(300)
  await go.click()
  await page.waitForTimeout(900)
  await owner.close()
  const samples = edges(await page.video().path())
  await browser.close()
  return score(samples)
}
const ways = {
  async 'playwright boundingBox'(engine) {
    const { browser, page, go } = await open(playwright, engine)
    const box = page.locator('#box')
    const samples = [{ t: performance.now(), x: (await box.boundingBox()).x }]
    await go.click()
    const until = performance.now() + 600
    while (performance.now() < until) { const { x } = await box.boundingBox(); samples.push({ t: performance.now(), x }) }
    await browser.close()
    return score(samples)
  },
  async 'playwright script'(engine) {
    const { browser, page, go } = await open(playwright, engine)
    await page.evaluate(() => { window.samples = []; const step = (t) => { samples.push({ t, x: box.getBoundingClientRect().x }); requestAnimationFrame(step) }; requestAnimationFrame(step) })
    await go.click()
    await page.waitForTimeout(600)
    const samples = await page.evaluate(() => window.samples)
    await browser.close()
    return score(samples)
  },
  'playwright video': (engine, folder) => video(engine, folder),
  'playwright video 60 fps': (engine, folder) => video(engine, folder, 60),
  async 'bonker track'(engine) {
    const { browser, page, go } = await open(bonker, engine)
    const { samples } = await page.track(page.locator('#box'), { during: () => go.click(), duration: 600 })
    await browser.close()
    return score(samples.map(({ t, x }) => ({ t, x: x < 100 ? x + 100 : x })), true)
  },
  async 'bonker film'(engine, folder) {
    const { browser, page, go } = await open(bonker, engine)
    await page.film({ path: `${folder}/film.mp4`, duration: 1200, fps: 60, actions: [{ at: 300, run: () => go.click() }] })
    const samples = edges(`${folder}/film.mp4`)
    await browser.close()
    return score(samples.map(({ t, x }) => ({ t: t - 300, x })), true)
  },
}
rmSync(file, { force: true })
for (let round = 0; round < rounds; round++) {
  for (const engine of ['chromium', 'webkit']) {
    for (const [way, run] of Object.entries(ways)) {
      const folder = mkdtempSync(`${tmpdir()}/bonker-bench-`)
      const result = await run(engine, folder)
      rmSync(folder, { recursive: true })
      appendFileSync(file, `${JSON.stringify({ way, engine, round, ...result, load: Math.round(loadavg()[0]) })}\n`)
    }
  }
}
