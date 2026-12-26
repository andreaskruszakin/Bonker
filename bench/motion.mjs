// How close each tool gets to a movement whose exact position is known at every moment:
// a box that travels 600px in 400ms on cubic-bezier(0.22, 1, 0.36, 1).
//   node bench/motion.mjs [rounds]     needs `npm i --prefix bench` and FFmpeg
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import playwright from '@playwright/test'
import * as bonker from '../dist/index.js'

const rounds = Number(process.argv[2] ?? 5)
const file = fileURLToPath(new URL('motion.jsonl', import.meta.url))
const size = { width: 1280, height: 720 }
const html = `<!doctype html><style>*{margin:0}body{background:#fff}#box{position:absolute;top:200px;left:100px;width:200px;height:200px;background:#000;transition:transform 400ms cubic-bezier(0.22, 1, 0.36, 1)}button{position:absolute;top:600px}</style><button onclick="box.style.transform='translateX(600px)'">Go</button><div id="box"></div>`
const bezier = (share) => {
  const at = (a, b, s) => 3 * (1 - s) ** 2 * s * a + 3 * (1 - s) * s * s * b + s ** 3
  let low = 0; let high = 1
  for (let i = 0; i < 50; i++) { const s = (low + high) / 2; if (at(0.22, 0.36, s) < share) low = s; else high = s }
  return at(1, 1, low)
}
const truth = (ms) => 100 + 600 * (ms <= 0 ? 0 : ms >= 400 ? 1 : bezier(ms / 400))

/** Worst miss in px. Tools that don't know when the movement began get the start that flatters them most. */
function score(samples, knowsStart) {
  const miss = (offset) => Math.max(...samples.map(({ t, x }) => Math.abs(x - truth(t - offset))))
  let best = knowsStart ? miss(0) : Infinity
  if (!knowsStart) {
    const first = samples.findIndex(({ x }) => x > 100.5)
    const around = samples[Math.max(0, first - 1)].t
    let start = around
    for (const [reach, step] of [[120, 0.25], [0.5, 0.005]]) {
      const middle = start
      for (let offset = middle - reach; offset <= middle + reach; offset += step) if (miss(offset) < best) { best = miss(offset); start = offset }
    }
  }
  const moving = new Set(samples.filter(({ x }) => x > 100.5 && x < 699.5).map(({ x }) => x.toFixed(2)))
  return { px: +best.toFixed(3), positions: moving.size }
}
/** The box's left edge in every frame of a video, to a fraction of a pixel. */
function edges(path) {
  const probe = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=pts_time', '-of', 'json', path], { encoding: 'utf8', maxBuffer: 2 ** 28 }).stdout)
  const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-vf', 'crop=1280:2:0:300', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 2 ** 30 }).stdout
  return probe.frames.flatMap(({ pts_time }, i) => {
    const row = raw.subarray(i * 2560, i * 2560 + 1280)
    const right = row.findIndex((value) => value < 128)
    if (right < 1) return []
    return [{ t: Number(pts_time) * 1000, x: right - (128 - row[right]) / (row[right - 1] - row[right]) + 0.5 }]
  })
}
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
