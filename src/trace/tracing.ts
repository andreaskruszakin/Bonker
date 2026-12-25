// `context.tracing`, for scripts that record without the runner.
import type { BrowserContext } from '../api/context.ts'
import type { Recorder } from './recorder.ts'

export type TracingStart = { name?: string; title?: string; screenshots?: boolean; snapshots?: boolean; sources?: boolean; live?: boolean }

export class Tracing {
  private options?: TracingStart
  private recorder?: Recorder
  private since = 0
  /** @internal */ constructor(private readonly _context: BrowserContext) {}
  /** The recording half of Bonker, read from disk when a trace is first asked for. */
  private async parts() { const [calls, bundle, recorder, files] = await Promise.all([import('./calls.ts'), import('./bundle.ts'), import('./recorder.ts'), import('node:fs/promises')]); return { ...calls, ...bundle, ...recorder, ...files } }

  async start(options: TracingStart = {}) {
    const { active, now } = await this.parts()
    if (this.options || active.runner) throw new Error('tracing.start: Tracing has been already started')
    this.options = options
    this.since = now()
    await this.startChunk({ title: options.title, name: options.name })
  }
  async startChunk({ title }: { name?: string; title?: string } = {}) {
    if (!this.options) throw new Error('tracing.startChunk: Must start tracing before starting a new chunk')
    if (this.recorder) throw new Error('tracing.startChunk: Tracing chunk has been already started')
    const { active, Recorder, watchCalls } = await this.parts()
    watchCalls()
    this.recorder = new Recorder(this._context, { screenshots: Boolean(this.options.screenshots), snapshots: Boolean(this.options.snapshots) }, title ?? this.options.title)
    active.contexts.set(this._context, this.recorder)
  }
  async stopChunk({ path }: { path?: string } = {}) {
    if (!this.options) throw new Error('tracing.stopChunk: Must start tracing before stopping')
    const { recorder } = this
    if (!recorder) return
    this.recorder = undefined
    const { active, Bundle, mkdir, writeFile } = await this.parts()
    await recorder.settle()
    recorder.stop()
    active.contexts.delete(this._context)
    if (!path) return
    const bundle = new Bundle()
    recorder.save(bundle, 'trace', this.since)
    if (this.options.sources) for (const line of recorder.lines) if (line.startsWith('{"type":"before"')) bundle.source(JSON.parse(line).stack ?? [])
    const { dirname } = await import('node:path')
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, bundle.zip())
  }
  async stop(options: { path?: string } = {}) {
    if (!this.options) throw new Error('tracing.stop: Must start tracing before stopping')
    await this.stopChunk(options)
    this.options = undefined
  }
  /** Puts the calls that follow under one name, until `groupEnd`. */
  async group(name: string, { location }: { location?: { file: string; line?: number; column?: number } } = {}) {
    // Asked before the first await, because the stack is gone after it.
    const from = new Error().stack
    const { active, nextId, now, scope, stackOf } = await this.parts()
    const { runner } = active
    const recorder = this.recorder ?? runner?.recorder(this._context)
    if (!recorder) return
    const id = nextId()
    const step = runner && (scope.getStore()?.step ?? runner.step)?.id
    const parent = recorder.under(step)
    const stack = location ? [{ line: 0, column: 0, ...location }] : stackOf(from)
    runner?.begin(id, 'pw:api', name, { name }, stack, parent)
    await recorder.begin({ id, class: 'Tracing', method: 'tracingGroup', title: name, params: { name }, stack, parent }, now(), false)
    recorder.openGroup(id, step)
  }
  async groupEnd() {
    const { active } = await this.parts()
    const recorder = this.recorder ?? active.runner?.recorder(this._context)
    const id = recorder?.closeGroup()
    if (!id) return
    await recorder!.end(id, undefined, false)
    active.runner?.end(id)
  }
}
