// The runner's half of a trace: hooks, fixtures, steps and assertions, what was printed, what went
// wrong. Every browser context the test touches adds a recorder of its own to the same file.
import { readFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import type { BrowserContext } from '../api/context.ts'
import type { APIResponse } from '../api/network.ts'
import type { Attachment, TestInfoImpl } from '../runner/info.ts'
import { Bundle, callStack, nextId, now, stackOf, type StackFrame } from './bundle.ts'
import { active, quietly, scope, watchCalls, type Runner, type Step } from './calls.ts'
import { keeps, type TraceMode, type TraceOptions } from './modes.ts'
import { apiEntry, linesOf } from './network.ts'
import { errorOf, heading, Recorder } from './recorder.ts'

const plain = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '')
type Running = { step: Step; run<T>(work: () => T): T; end(error?: unknown): void }
type Output = 'stdout' | 'stderr'

export class TestTrace implements Runner {
  private readonly lines: string[] = []
  private readonly bundle = new Bundle()
  private readonly recorders = new Map<BrowserContext, Recorder>()
  private readonly requests: ReturnType<typeof apiEntry>[] = []
  private readonly title: string
  /** The hooks before or after the test, while they run. Anything without a step of its own goes under it. */
  step?: Step
  private readonly root: { runner: Runner; step?: Step } = { runner: this }
  private readonly attached = new Set<Attachment>()
  private readonly restore: (() => void)[] = []
  private over = false

  constructor(private readonly info: TestInfoImpl, private readonly mode: TraceMode, private readonly options: TraceOptions) {
    watchCalls()
    this.title = `${info.titlePath[0]}:${info.line} › ${info.titlePath.slice(1).join(' › ')}`
    this.lines.push(heading('testRunner', this.title, {}))
    for (const stream of ['stdout', 'stderr'] as Output[]) {
      const { write } = process[stream]
      const heard = (chunk: string | Uint8Array, ...rest: any[]) => { this.write({ type: stream, timestamp: now(), ...(typeof chunk === 'string' ? { text: chunk } : { base64: Buffer.from(chunk).toString('base64') }) }); return write.call(process[stream], chunk, ...rest) }
      process[stream].write = heard as typeof write
      this.restore.push(() => { process[stream].write = write })
    }
    active.runner = this
  }
  private write(event: object) { if (!this.over) this.lines.push(JSON.stringify(event)) }
  /** Everything the caller awaits from here on belongs to this trace. */
  enter() { scope.enterWith(this.root) }
  quietly<T>(work: () => T): T { return quietly(work) }

  recorder(context: BrowserContext) {
    let found = this.recorders.get(context)
    if (!found && !this.over && !context.isClosed()) this.recorders.set(context, found = new Recorder(context, this.options, this.title))
    return found
  }
  begin(id: string, method: string, title: string, params: object, stack: StackFrame[], parent?: string) {
    this.write({ type: 'before', callId: id, stepId: id, startTime: now(), class: 'Test', method, title, params, stack, parentId: parent })
    if (this.options.sources) this.bundle.source(stack)
  }
  end(id: string, error?: unknown, at = now(), more?: object) { this.write({ type: 'after', callId: id, endTime: at, ...(error !== undefined && { error: { ...errorOf(error), message: plain(errorOf(error).message) } }), ...more }) }
  api(method: string, url: string, options: any, at: number, response: APIResponse | undefined, took: number, error?: Error) { this.requests.push(apiEntry(method, url, options, at, response, took, error)) }

  /** Opens a step under whatever is running. `run` makes the calls inside it its own. */
  open(title: string, category: string, stack = callStack()): Running {
    const here = scope.getStore()
    const parent = (here?.runner === this ? here.step : undefined) ?? this.step
    const step: Step = { id: nextId(), category, title }
    this.begin(step.id, category, title, {}, stack, parent?.id)
    return { step, run: (work) => scope.run({ runner: this, step }, work), end: (error) => this.end(step.id, error, step.ended) }
  }
  /** Moves the test to its hooks, to its own body, or to what comes after. */
  phase(title?: 'Before Hooks' | 'After Hooks') {
    if (title && this.step?.title === title) return
    this.closePhase()
    if (!title) return
    const { step } = this.open(title, 'hook', [])
    this.step = this.root.step = step
  }
  private closePhase(more?: object) { if (this.step) this.end(this.step.id, undefined, undefined, more); this.step = this.root.step = undefined }
  /** A fixture runs in two halves with the test between them, and each half is a step. */
  fixture(name: string) {
    const title = `Fixture "${name}"`
    let running: Running | undefined = this.open(title, 'fixture', [])
    const store = { runner: this as Runner, step: running.step }
    return {
      run: <T>(work: () => T) => scope.run(store, work), ready: (error?: unknown) => { running?.end(error); running = undefined },
      leave: () => { if (!this.over) { running = this.open(title, 'fixture', []); store.step = running.step } },
    }
  }
  attach(attachment: Attachment) {
    this.attached.add(attachment)
    const { step } = this.open(`Attach "${attachment.name}"`, 'test.attach')
    this.end(step.id, undefined, undefined, this.attachments([attachment]))
  }
  private attachments(list: Attachment[]) {
    if (!this.options.attachments || !list.length) return
    return { attachments: list.flatMap(({ name, path, body, contentType }) => { try { return [{ name, contentType, sha1: this.bundle.store(body ?? readFileSync(path!), contentType) }] } catch { return [] } }) }
  }

  /** Bodies the browser still holds are read while there is a browser to read them from. */
  async settle() { await Promise.all([...this.recorders.values()].map((recorder) => recorder.settle())) }
  async finish() {
    const { info } = this
    for (const recorder of this.recorders.values()) recorder.stop()
    const failed = info.status !== info.expectedStatus
    try {
      if (!keeps(this.mode, info.retry, failed)) return
      this.closePhase(this.attachments(info.attachments.filter((entry) => !this.attached.has(entry) && entry.name !== 'video')))
      for (const { message, stack, value } of info.errors) {
        const frames = stackOf(stack)
        if (this.options.sources) this.bundle.source(frames)
        this.write({ type: 'error', message: plain(message ?? value ?? ''), stack: frames })
      }
      this.bundle.add('test.trace', this.lines)
      this.bundle.add('test.network', linesOf(this.requests, this.bundle))
      for (const [index, recorder] of [...this.recorders.values()].entries()) recorder.save(this.bundle, `${index}-trace`)
      const path = info.outputPath('trace.zip')
      await writeFile(path, this.bundle.zip())
      info.attachments.push({ name: 'trace', path, contentType: 'application/zip' })
    } finally { this.drop() }
  }
  /** A browser that outlives the test still remembers who started it, so what it holds on to has to be small. */
  private drop() {
    this.over = true
    if (active.runner === this) active.runner = undefined
    for (const undo of this.restore.splice(0)) undo()
    this.lines.length = this.requests.length = 0
    this.bundle.clear()
    this.recorders.clear()
  }
}
