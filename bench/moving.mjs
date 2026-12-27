// A box that travels 600px in 400ms on cubic-bezier(0.22, 1, 0.36, 1), so its exact position is known at every
// moment, and how far a recording of it is off. `motion.mjs` and `films/films.mjs` both measure with this.
import { spawnSync } from 'node:child_process'

export const size = { width: 1280, height: 720 }
export const html = `<!doctype html><style>*{margin:0}body{background:#fff}#box{position:absolute;top:200px;left:100px;width:200px;height:200px;background:#000;transition:transform 400ms cubic-bezier(0.22, 1, 0.36, 1)}button{position:absolute;top:600px}</style><button onclick="box.style.transform='translateX(600px)'">Go</button><div id="box"></div>`
const bezier = (share) => {
  const at = (a, b, s) => 3 * (1 - s) ** 2 * s * a + 3 * (1 - s) * s * s * b + s ** 3
  let low = 0; let high = 1
  for (let i = 0; i < 50; i++) { const s = (low + high) / 2; if (at(0.22, 0.36, s) < share) low = s; else high = s }
  return at(1, 1, low)
}
const truth = (ms) => 100 + 600 * (ms <= 0 ? 0 : ms >= 400 ? 1 : bezier(ms / 400))

/** Worst miss in px. Tools that don't know when the movement began get the start that flatters them most. */
export function score(samples, knowsStart) {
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
export function edges(path) {
  const probe = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=pts_time', '-of', 'json', path], { encoding: 'utf8', maxBuffer: 2 ** 28 }).stdout)
  const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-vf', 'crop=1280:2:0:300', '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { maxBuffer: 2 ** 30 }).stdout
  return probe.frames.flatMap(({ pts_time }, i) => {
    const row = raw.subarray(i * 2560, i * 2560 + 1280)
    const right = row.findIndex((value) => value < 128)
    if (right < 1) return []
    return [{ t: Number(pts_time) * 1000, x: right - (128 - row[right]) / (row[right - 1] - row[right]) + 0.5 }]
  })
}
