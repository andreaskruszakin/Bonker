import { mkdirSync } from 'node:fs'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, dirname, extname, join, parse, relative } from 'node:path'
import { clearLimit, limitTimer } from '../engine/alone.ts'
import type { FullConfig, FullProject } from './config.ts'
import type { TestCase } from './suite.ts'
import type { TestTrace } from '../trace/test.ts'

export type Annotation = { type: string; description?: string }
export type Attachment = { name: string; path?: string; body?: Buffer; contentType: string }
export type TestError = { message: string; stack?: string; value?: string; location?: { file: string; line: number; column: number }; snippet?: string }
export type Status = 'passed' | 'failed' | 'timedOut' | 'skipped' | 'interrupted'
export type StepRecord = { title: string; category: string; duration: number; error?: { message: string }; steps?: StepRecord[] }

export class SkipSignal extends Error {}
export class OutOfTime extends Error {}

/** A budget of time that can be extended while it is being spent. */
export class Slot {
  private readonly start = performance.now()
  private timer?: NodeJS.Timeout
  private late?: () => void
  constructor(public limit: number) {}
  left() { return this.limit > 0 ? this.limit - (performance.now() - this.start) : Infinity }
  set(limit: number) { this.limit = limit; this.arm() }
  private arm() {
    clearLimit(this.timer)
    if (!this.late || this.limit <= 0) return
    this.timer = limitTimer(() => this.late?.(), Math.max(0, this.left()))
  }
  async run<T>(work: () => Promise<T> | T): Promise<T> {
    let end: (() => void) | undefined
    const late = new Promise<never>((_, reject) => { end = () => reject(new OutOfTime()) })
    const outer = this.late
    this.late = end
    this.arm()
    try { return await Promise.race([Promise.resolve().then(work), late]) } finally { this.late = outer; this.arm() }
  }
}

const slug = (text: string) => text.replace(/[\x00-\x2C\x2E-\x2F\x3A-\x40\x5B-\x60\x7B-\x7F]+/g, '-')
const trim = (text: string, length = 100) => { if (text.length <= length) return text; const hash = createHash('sha1').update(text).digest('hex').slice(0, 5); const start = Math.floor((length - 7) / 2); return `${text.slice(0, start)}-${hash}-${text.slice(start - length + 7)}` }

export class TestInfoImpl {
  readonly title: string
  readonly titlePath: string[]
  readonly file: string
  readonly line: number
  readonly column: number
  readonly fn: Function
  readonly testId: string
  readonly tags: string[]
  readonly locks: string[]
  readonly annotations: Annotation[]
  readonly attachments: Attachment[] = []
  readonly errors: TestError[] = []
  readonly outputDir: string
  readonly snapshotDir: string
  snapshotSuffix = process.platform
  status: Status = 'passed'
  expectedStatus: Status
  duration = 0
  readonly startTime = Date.now()
  /** @internal */ readonly _softErrors: Error[] = []
  /** @internal */ _snapshotCount = 0
  /** @internal */ _snapshotUses = new Map<string, number>()
  /** @internal */ readonly _updateSnapshots: string
  /** @internal */ _slot: Slot
  /** @internal */ readonly _steps: StepRecord[] = []
  /** Set while this test is being recorded.
   * @internal */
  _trace?: TestTrace
  private readonly stepStack: StepRecord[] = []
  private readonly started = performance.now()

  /** @internal */ constructor(readonly config: FullConfig, readonly project: FullProject, test: TestCase, readonly retry: number, readonly repeatEachIndex: number, readonly workerIndex: number, readonly parallelIndex: number) {
    this.title = test.title
    this.titlePath = test.titlePath()
    this.file = test.location.file
    this.line = test.location.line
    this.column = test.location.column
    this.fn = test.fn
    this.testId = test.id
    this.tags = test.tags()
    this.locks = test.locks()
    this.annotations = [...test.annotations]
    this.expectedStatus = test.expectedStatus
    this._slot = new Slot(test.timeout ?? project.timeout)
    this._updateSnapshots = config.updateSnapshots
    const from = relative(project.testDir, this.file).replace(/\.(spec|test)\.[^.]+$/, '')
    this.outputDir = join(project.outputDir, `${trim(slug(`${from.replace(/[\\/]/g, '-')}-${this.titlePath.slice(1).join(' ')}`))}${project.name ? `-${slug(project.name)}` : ''}${retry ? `-retry${retry}` : ''}${repeatEachIndex ? `-repeat${repeatEachIndex}` : ''}`)
    this.snapshotDir = join(project.snapshotDir, `${relative(project.testDir, this.file)}-snapshots`)
  }
  get timeout() { return this._slot.limit }
  get error() { return this.errors[0] }
  get _elapsed() { return performance.now() - this.started }

  setTimeout(timeout: number) { this._slot.set(timeout) }
  slow(condition: unknown = true, description?: string) { if (arguments.length && !condition) return; this.annotations.push({ type: 'slow', description }); this._slot.set(this._slot.limit * 3) }
  skip(condition?: unknown, description?: string) { this.leave('skip', arguments.length ? condition : true, description) }
  fixme(condition?: unknown, description?: string) { this.leave('fixme', arguments.length ? condition : true, description) }
  fail(condition?: unknown, description?: string) { if (arguments.length && !condition) return; this.annotations.push({ type: 'fail', description }); this.expectedStatus = 'failed' }
  private leave(type: string, condition: unknown, description?: string) { if (!condition) return; this.annotations.push({ type, description }); this.expectedStatus = 'skipped'; throw new SkipSignal(description ?? '') }

  outputPath(...parts: string[]) { const path = join(this.outputDir, ...parts); if (relative(this.outputDir, path).startsWith('..')) throw new Error(`The outputPath is not allowed outside of the parent directory: ${join(...parts)}`); mkdirSync(this.outputDir, { recursive: true }); return path }
  snapshotPath(...parts: any[]) {
    if (typeof parts.at(-1) === 'object') parts.pop()
    const name = join(...parts)
    const extension = extname(name)
    const { dir, name: stem } = parse(name)
    const template = this.project.snapshotPathTemplate
    if (template) {
      const file = parse(relative(this.project.testDir, this.file))
      const values: Record<string, string> = { testDir: this.project.testDir, snapshotDir: this.project.snapshotDir, snapshotSuffix: this.snapshotSuffix, testFileDir: file.dir, platform: process.platform, projectName: slug(this.project.name), testName: slug(this.titlePath.slice(1).join(' ')), testFileName: file.base, testFilePath: relative(this.project.testDir, this.file), arg: join(dir, stem), ext: extension }
      return join(this.config.rootDir, relative(this.config.rootDir, template.replace(/\{(.)?(\w+)\}/g, (_, before = '', key) => (values[key] ? before + values[key] : ''))))
    }
    return join(this.snapshotDir, dir, `${stem}${this.project.name ? `-${slug(this.project.name)}` : ''}-${this.snapshotSuffix}${extension}`)
  }
  async attach(name: string, options: { path?: string; body?: string | Buffer; contentType?: string } = {}) {
    const type = options.contentType ?? ({ '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.webm': 'video/webm', '.mp4': 'video/mp4', '.json': 'application/json', '.html': 'text/html', '.txt': 'text/plain', '.zip': 'application/zip' }[extname(options.path ?? name)] ?? (options.path ? 'application/octet-stream' : 'text/plain'))
    if (options.path) {
      const path = this.outputPath('attachments', `${slug(basename(options.path, extname(options.path)))}-${this.attachments.length}${extname(options.path)}`)
      await mkdir(dirname(path), { recursive: true })
      await copyFile(options.path, path)
      this.attachments.push({ name, path, contentType: type })
    } else this.attachments.push({ name, body: Buffer.from(options.body as string ?? ''), contentType: type })
    this._trace?.attach(this.attachments.at(-1)!)
  }
  /** @internal */ async _saveText(name: string, text: string, contentType = 'text/markdown') { const path = this.outputPath(name); await writeFile(path, text); this.attachments.push({ name, path, contentType }); return path }
  /** @returns what ends the step. Its `run` does the work of the step, so a trace can tell which calls are part of it.
   * @internal */
  _startStep(title: string, category = 'test.step') {
    const start = performance.now()
    const step: StepRecord = { title, category, duration: 0 }
    const parent = this.stepStack.at(-1)
    const above = this.stepStack.map((step) => step.title)
    if (parent) (parent.steps ??= []).push(step)
    else this._steps.push(step)
    if (category === 'test.step') this.stepStack.push(step)
    const traced = this._trace?.open(title, category)
    const done = (error?: Error) => { traced?.end(error); step.duration = performance.now() - start; if (error) step.error = { message: error.message }; const at = this.stepStack.indexOf(step); if (at >= 0) this.stepStack.splice(at, 1) }
    return Object.assign(done, { above, run: traced?.run ?? (<T>(work: () => T) => work()) })
  }
}
/** What the body of `test.step` is handed. */
export interface TestStepInfo {
  readonly annotations: Annotation[]
  /** The names above this step, from the file down to itself. */
  readonly titlePath: string[]
  skip(condition?: boolean, description?: string): void
  attach(name: string, options?: { path?: string; body?: string | Buffer; contentType?: string }): Promise<void>
}
export type TestInfo = Omit<TestInfoImpl, `_${string}`>
