import { spawn } from 'node:child_process'
import { mkdir, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { once } from 'node:events'
import { Clock } from './clock.ts'
import { ffmpegPath } from './video.ts'
import { nameCurve, type Curve } from '../media/curve.ts'
import type { Declared, MotionSample } from '../page/motion.ts'
import type { Locator } from './locator.ts'
import type { Page } from './page.ts'

export type { MotionSample } from '../page/motion.ts'
export type TrackOptions = {
  /** What sets the motion off, such as `() => button.click()`. It runs with time stopped, so frame 0 is the start. */
  during?: () => unknown
  /** Milliseconds to measure. Default 1000. */
  duration?: number
  /** Default 60. */
  fps?: number
  /** Extra computed styles to read on each frame. */
  styles?: string[]
}
export type Move = { property: string; from: number; to: number; /** Milliseconds from the start. */ start: number; duration: number; curve: Curve }
export type Motion = { samples: MotionSample[]; moves: Move[]; /** What the page's own CSS or Web Animations say. */ declared: Declared[] }

/** Puts the clock in the page's hands before its own scripts run, on this page and on the next load. */
export async function armMotion(page: Page) {
  const source = `${Clock.source};window.__bonkerClock.listen()`
  if (!page._motionArmed) { page._motionArmed = true; await page.addInitScript(`${source};0`) }
  await Promise.all(page.frames().map((frame) => frame.evaluate(`${source};0`).catch(() => {})))
}
const control = (page: Page, call: 'begin' | 'end' | 'seek', t = 0) => Promise.all(page.frames().map((frame) => frame._film(call, t).catch((error) => { if (frame === page.mainFrame()) throw error })))
/** Takes over the clock of a page that has drawn at least once. An animation that starts before that has
 *  no start time yet in WebKit, and jumps to its end. */
async function begin(page: Page) {
  await armMotion(page)
  await page.mainFrame()._drawn(2000)
  await control(page, 'begin')
}

const properties = ['x', 'y', 'width', 'height', 'opacity', 'scaleX', 'scaleY', 'rotate'] as const
/** Turns samples into sentences: which property went where, when, and on what curve. */
export function readMoves(samples: MotionSample[]): Move[] {
  const seen = samples.filter((sample) => sample.width || sample.height || sample.opacity)
  if (seen.length < 3) return []
  return properties.flatMap((property): Move[] => {
    const values = seen.map((sample) => sample[property])
    const from = values[0]!
    const to = values.at(-1)!
    const small = property === 'opacity' || property.startsWith('scale') ? 0.002 : 0.05
    const reach = Math.max(...values.map((value) => Math.abs(value - from)))
    if (reach < small * 2) return []
    const travel = to - from
    if (Math.abs(travel) < small) return [{ property, from, to, start: seen[0]!.t, duration: seen.at(-1)!.t - seen[0]!.t, curve: { kind: 'linear', css: 'goes and comes back, or loops', error: 0, overshoot: 0 } }]
    const step = seen[1]!.t - seen[0]!.t
    const first = Math.max(0, values.findIndex((value) => Math.abs(value - from) > Math.abs(travel) * 1e-4) - 1)
    let last = values.length - 1
    while (last > 0 && Math.abs(values[last - 1]! - to) <= Math.abs(travel) * 1e-4) last--
    const start = seen[first]!.t
    const duration = Math.max(step, seen[last]!.t - start)
    const points = seen.slice(first).map((sample, index) => ({ t: sample.t - start, p: (values[first + index]! - from) / travel })).filter(({ t }) => t <= duration * 1.6)
    const { duration: length, ...curve } = nameCurve(points, duration)
    return [{ property, from, to, start, duration: length, curve }]
  })
}

export async function track(page: Page, targets: Locator[], { during, duration = 1000, fps = 60, styles }: TrackOptions = {}): Promise<Motion[]> {
  await begin(page)
  try {
    await during?.()
    const times = Array.from({ length: Math.round((duration * fps) / 1000) + 1 }, (_, i) => (i * 1000) / fps)
    // Several elements share one pass, so they are measured at the same instants.
    const all: { samples: MotionSample[]; declared: Declared[] }[] = targets.map(() => ({ samples: [], declared: [] }))
    if (targets.length === 1) all[0] = await targets[0]!._track({ times, styles })
    else for (const t of times) for (const [i, target] of targets.entries()) { const { samples, declared } = await target._track({ times: [t], styles }); all[i]!.samples.push(...samples); for (const one of declared) if (!all[i]!.declared.some((other) => JSON.stringify(other) === JSON.stringify(one))) all[i]!.declared.push(one) }
    return all.map(({ samples, declared }) => ({ samples, declared, moves: readMoves(samples) }))
  } finally { await control(page, 'end').catch(() => {}) }
}

export type FilmAction = { /** Milliseconds into the film. */ at: number; run: (page: Page) => unknown }
export type FilmOptions = {
  path: string
  /** Milliseconds, like every other time in Bonker. */
  duration: number
  /** Default 60. */
  fps?: number
  /** H.264 quality, lower is better. Default 14. */
  crf?: number
  actions?: FilmAction[]
  /** Copies of the page that take turns drawing, for a faster film. Each one plays the whole film, so the page has to do the same thing every time. */
  lanes?: (() => Promise<Page>)[]
  /** PNG frames instead of JPEG at full quality: slower, for flat colour that has to be exact. */
  lossless?: boolean
  onFrame?: (done: number, total: number) => void
}
/** A JPEG's colours in the ones a video is played with. `scale` does that too, but it rounds down, so white came out
 *  as a faint green, and it takes ten times the work. */
const fromJpeg = 'crop=trunc(iw/2)*2:trunc(ih/2)*2:0:0,colorspace=iall=bt470bg:irange=pc:all=bt709:range=tv:format=yuv420p:fast=1'
/** Every frame is drawn at its own exact time and none is dropped, however slow the machine is. */
export async function film(page: Page, { path, duration, fps = 60, crf = 14, actions = [], lanes = [], lossless, onFrame }: FilmOptions) {
  const total = Math.round((duration * fps) / 1000)
  await mkdir(dirname(path), { recursive: true })
  const partial = `${path}.part.mp4`
  const encoder = spawn(ffmpegPath(), ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-c:v', lossless ? 'png' : 'mjpeg', '-framerate', String(fps), '-i', 'pipe:0', '-an', '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'medium', '-crf', String(crf), '-vf', lossless ? 'scale=trunc(iw/2)*2:trunc(ih/2)*2:out_color_matrix=bt709:out_range=tv,format=yuv420p' : fromJpeg, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', partial], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true })
  let problem = ''
  encoder.stderr!.on('data', (data) => { problem += data })
  encoder.stdin!.on('error', () => {})
  const closed = new Promise<number | null>((resolve, reject) => { encoder.once('close', resolve); encoder.once('error', (error) => reject(new Error(`A film needs FFmpeg with libx264: ${error.message}`))) })
  closed.catch(() => {})
  const pages = [page, ...(await Promise.all(lanes.map((open) => open())))]
  // Pictures come from several pages but enter the film in order.
  const turns = Array.from({ length: total + 1 }, () => { let pass!: () => void; const wait = new Promise<void>((resolve) => { pass = resolve }); return { wait, pass } })
  turns[0]!.pass()
  const sorted = [...actions].sort((a, b) => a.at - b.at)
  try {
    await Promise.all(pages.map(async (lane, index) => {
      await begin(lane)
      let next = 0
      for (let frame = 0; frame < total; frame++) {
        const t = (frame * 1000) / fps
        const mine = frame % pages.length === index
        while (next < sorted.length && sorted[next]!.at <= t + 1e-6) { const action = sorted[next++]!; if (action.at > 0) await control(lane, 'seek', action.at); await action.run(lane) }
        if (!mine) continue
        await control(lane, 'seek', t)
        const picture = await lane._frameShot(lossless ? 'png' : 'jpeg')
        await turns[frame]!.wait
        if (encoder.exitCode !== null) throw new Error(`FFmpeg stopped: ${problem.trim()}`)
        if (!encoder.stdin!.write(picture)) await Promise.race([once(encoder.stdin!, 'drain'), closed])
        turns[frame + 1]!.pass()
        onFrame?.(frame + 1, total)
      }
      await control(lane, 'end')
    }))
    encoder.stdin!.end()
    const code = await closed
    if (code) throw new Error(`FFmpeg failed: ${problem.trim()}`)
    await rename(partial, path)
  } catch (error) { encoder.stdin!.destroy(); encoder.kill(); await rm(partial, { force: true }); throw error } finally { await Promise.all(pages.slice(1).map((lane) => lane.context().close())) }
  return { path, frames: total, fps }
}
