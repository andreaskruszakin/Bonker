// Films film/index.html with Bonker itself: node film/render.mjs <file.mp4>
import { pathToFileURL } from 'node:url'
import { chromium } from '../dist/index.js'

const path = process.argv[2] ?? 'exports/bonker-15s.mp4'
const browser = await chromium.launch()
const open = async () => {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 })
  await page.goto(pathToFileURL('film/index.html').href)
  // The page answers once its pictures and fonts are in.
  await page.evaluate(() => window.render(0))
  return page
}
const began = performance.now()
const { frames } = await (await open()).film({
  path, duration: 15_000, fps: 60,
  actions: [{ at: 0, run: (page) => page.evaluate(() => window.play()) }],
  // Three more copies of the page share the drawing. The scene does the same thing in each.
  lanes: [open, open, open],
  onFrame: (done, total) => { if (done % 150 === 0) console.log(`${done} of ${total}`) },
})
await browser.close()
console.log(`${path}: ${frames} frames in ${Math.round((performance.now() - began) / 1000)} s`)
