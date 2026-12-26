import { spawn, type ChildProcess } from 'node:child_process'
import { copyFile, mkdir, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Size } from '../engine/driver.ts'
import type { Page } from './page.ts'

export const ffmpegPath = () => process.env.BONKER_FFMPEG ?? ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/opt/homebrew/bin/ffmpeg'].find((path) => existsSync(path)) ?? 'ffmpeg'

/** A live recording of a page, for watching what a test did. For an exact film, use `page.film`. */
export class Video {
  private readonly file: string
  private encoder?: ChildProcess
  private last?: { data: Buffer; at: number }
  private written = 0
  private stopped?: Promise<void>
  constructor(private readonly _page: Page, private readonly options: { dir: string; size?: Size }) { this.file = join(options.dir, `${randomUUID().replaceAll('-', '')}.webm`) }
  /** @internal */ async _begin() {
    await mkdir(this.options.dir, { recursive: true })
    const view = this._page.viewportSize() ?? { width: 1280, height: 720 }
    const fit = Math.min(1, 800 / Math.max(view.width, view.height))
    const size = this.options.size ?? { width: Math.round((view.width * fit) / 2) * 2, height: Math.round((view.height * fit) / 2) * 2 }
    this.encoder = spawn(ffmpegPath(), ['-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', '25', '-i', 'pipe:0', '-y', '-an', '-r', '25', '-c:v', 'vp8', '-qmin', '0', '-qmax', '50', '-crf', '8', '-deadline', 'realtime', '-speed', '8', '-b:v', '1M', '-threads', '1', '-vf', `scale=${size.width}:${size.height}:force_original_aspect_ratio=decrease,pad=${size.width}:${size.height}:0:0:gray`, this.file], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true })
    this.encoder.stdin!.on('error', () => {})
    let start = 0
    this._page._onFrameShot = (data, at) => { start ||= at; this.fill(at - start); this.last = { data, at: at - start }; }
    await this._page.driver.startScreencast(size, 90)
  }
  /** Repeats the last picture until `seconds`, so the film keeps the page's own timing. */
  private fill(seconds: number) { if (!this.last) return; const target = Math.floor(seconds * 25); while (this.written < target) { this.encoder!.stdin!.write(this.last.data); this.written++ } }
  private readonly began = performance.now()
  /** @internal */ _stop() {
    this.stopped ??= (async () => {
      await this._page.driver.stopScreencast().catch(() => {})
      if (this.last) this.fill(Math.max(this.last.at + 1, (performance.now() - this.began) / 1000))
      const { encoder } = this
      if (!encoder) return
      encoder.stdin!.end()
      await new Promise((resolve) => encoder.once('close', resolve))
    })()
    return this.stopped
  }
  async path() { return this.file }
  async saveAs(path: string) { await this._stop(); await copyFile(this.file, path) }
  async delete() { await this._stop(); await rm(this.file, { force: true }) }
}
