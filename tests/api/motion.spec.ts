import { execFileSync } from 'node:child_process'
import { test, expect, type Page } from 'bonker-browser'

// Each box moves 300px. What moves it differs, and the exact answer is known for every one.
const page = (style: string, script = '') => `<style>*{margin:0}#box{width:50px;height:50px;background:#36c;${style}}</style><button>Go</button><div id="box"></div><script>const box = document.getElementById('box'); const go = document.querySelector('button'); ${script}</script>`
const open = async (page_: Page, html: string) => { await page_.goto('about:blank'); await page_.setContent(html) }
function bezier(x1: number, y1: number, x2: number, y2: number) {
  const at = (a: number, b: number, s: number) => 3 * (1 - s) ** 2 * s * a + 3 * (1 - s) * s * s * b + s ** 3
  return (x: number) => { let low = 0; let high = 1; for (let i = 0; i < 50; i++) { const s = (low + high) / 2; if (at(x1, x2, s) < x) low = s; else high = s } return at(y1, y2, low) }
}
const worst = (samples: { t: number; x: number }[], truth: (t: number) => number) => Math.max(...samples.map(({ t, x }) => Math.abs(x - truth(t))))

test('a CSS transition is measured to a hundredth of a pixel, and its curve comes back', async ({ page: p }) => {
  await open(p, page('transition: transform 400ms cubic-bezier(0.22, 1, 0.36, 1)', "go.onclick = () => { box.style.transform = 'translateX(300px)' }"))
  const { samples, moves, declared } = await p.track(p.locator('#box'), { during: () => p.getByRole('button').click(), duration: 600 })
  const curve = bezier(0.22, 1, 0.36, 1)
  expect(worst(samples, (t) => 300 * (t >= 400 ? 1 : curve(t / 400)))).toBeLessThan(0.01)
  expect(moves).toHaveLength(1)
  expect(moves[0]).toMatchObject({ property: 'x', from: 0, start: 0 })
  expect(moves[0]!.duration).toBe(400)
  expect(moves[0]!.curve.css).toBe('cubic-bezier(0.22, 1, 0.36, 1)')
  expect(declared).toEqual([{ name: 'transform', delay: 0, duration: 400, iterations: 1, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }])
})
test('a script that animates on frames is measured at the frame it drew', async ({ page: p }) => {
  await open(p, page('', "go.onclick = () => { const start = performance.now(); const step = (now) => { const x = Math.min(1, (now - start) / 500); box.style.transform = `translateX(${300 * x * x}px)`; if (x < 1) requestAnimationFrame(step) }; requestAnimationFrame(step) }"))
  const { samples } = await p.track(p.locator('#box'), { during: () => p.getByRole('button').click(), duration: 700 })
  expect(worst(samples, (t) => 300 * Math.min(1, t / 500) ** 2)).toBeLessThan(0.02)
})
test('a spring written in JavaScript comes back as a spring', async ({ page: p }) => {
  await open(p, page('', "go.onclick = () => { const start = performance.now(); const w = Math.sqrt(300); const z = 20 / (2 * w); const d = w * Math.sqrt(1 - z * z); const step = (now) => { const t = (now - start) / 1000; const p = 1 - Math.exp(-z * w * t) * ((z * w / d) * Math.sin(d * t) + Math.cos(d * t)); box.style.transform = `translateX(${300 * p}px)`; if (t < 1.2) requestAnimationFrame(step); else box.style.transform = 'translateX(300px)' }; requestAnimationFrame(step) }"))
  const { moves } = await p.track(p.locator('#box'), { during: () => p.getByRole('button').click(), duration: 1500 })
  expect(moves[0]!.curve.kind).toBe('spring')
  expect(moves[0]!.curve.spring!.stiffness).toBeGreaterThan(290)
  expect(moves[0]!.curve.spring!.stiffness).toBeLessThan(310)
  expect(moves[0]!.curve.spring!.damping).toBeCloseTo(20, 0)
})
test('a CSS keyframe animation with a delay starts when it says', async ({ page: p }) => {
  await open(p, page('', "go.onclick = () => box.animate([{ transform: 'none' }, { transform: 'translateX(300px)' }], { duration: 300, delay: 100, fill: 'both' })"))
  const { samples } = await p.track(p.locator('#box'), { during: () => p.getByRole('button').click(), duration: 500 })
  expect(worst(samples, (t) => 300 * Math.min(1, Math.max(0, (t - 100) / 300)))).toBeLessThan(0.01)
})
test('timers and frames go back to the browser afterwards', async ({ page: p }) => {
  await open(p, page('', 'window.ticks = 0; setInterval(() => { ticks++ }, 20)'))
  await p.track(p.locator('#box'), { duration: 200 })
  const before = await p.evaluate(() => (window as any).ticks)
  await expect.poll(() => p.evaluate(() => (window as any).ticks)).toBeGreaterThan(before + 3)
})
test('a film keeps white white', async ({ page: p }, info) => {
  await p.setContent('<style>html{background:linear-gradient(90deg, #fff 50%, #d4d4d4 50%)}</style>')
  const path = info.outputPath('white.mp4')
  await p.film({ path, duration: 100 })
  const { width, height } = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'json', path], { encoding: 'utf8' })).streams[0]
  const size = width * height
  const frame = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-frames:v', '1', '-pix_fmt', 'yuv444p', '-f', 'rawvideo', '-'], { maxBuffer: 1e8 })
  /** Brightness and the two colour channels at a place in the middle row. Without a colour cast, both of those are 128. */
  const at = (x: number) => [0, 1, 2].map((channel) => frame[channel * size + (height >> 1) * width + x])
  expect(at(width >> 2)).toEqual([235, 128, 128])
  expect(at(width * 3 >> 2)).toEqual([198, 128, 128])
})

test('a film holds one frame for each moment, however long a frame takes to draw', async ({ page: p }, info) => {
  await open(p, page('transition: transform 400ms linear', "go.onclick = () => { box.style.transform = 'translateX(300px)' }"))
  const path = info.outputPath('film.mp4')
  const { frames } = await p.film({ path, duration: 500, fps: 30, actions: [{ at: 100, run: () => p.getByRole('button').click() }] })
  expect(frames).toBe(15)
  const { streams } = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=nb_read_frames,r_frame_rate', '-of', 'json', path], { encoding: 'utf8' }))
  expect(streams[0]).toMatchObject({ nb_read_frames: '15', r_frame_rate: '30/1' })
})
