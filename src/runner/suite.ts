// Test files run top to bottom and leave a tree behind: files hold groups, groups hold tests.
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { expect } from './expect.ts'
import type { Annotation, Status, TestInfoImpl, TestStepInfo } from './info.ts'
import { state } from './state.ts'
import { gapsOf, refuse } from '../api/refuse.ts'

export type Location = { file: string; line: number; column: number }
export type FixtureOptions = { scope?: 'test' | 'worker'; auto?: boolean | string; option?: boolean; timeout?: number; title?: string; box?: unknown; deps?: string[] }
export type FixtureTable = Record<string, unknown>
export type Hook = { kind: 'beforeAll' | 'afterAll' | 'beforeEach' | 'afterEach'; fn: Function; location: Location; title?: string; type: TestTypeImpl }
export type Modifier = { kind: 'skip' | 'fixme' | 'fail' | 'slow'; fn: Function; description?: string; type: TestTypeImpl }

/** Where in the user's file this was called. */
export function callSite(): Location {
  const prepare = Error.prepareStackTrace
  const limit = Error.stackTraceLimit
  Error.stackTraceLimit = 30
  Error.prepareStackTrace = (_, frames) => frames
  const frames = new Error().stack as unknown as NodeJS.CallSite[]
  Error.prepareStackTrace = prepare
  Error.stackTraceLimit = limit
  for (const frame of frames) {
    const name = frame.getFileName() ?? ''
    if (!name || name.startsWith('node:') || name.startsWith(own)) continue
    return { file: name.startsWith('file:') ? fileURLToPath(name.replace(/\?.*$/, '')) : name, line: frame.getLineNumber() ?? 0, column: frame.getColumnNumber() ?? 0 }
  }
  return { file: '', line: 0, column: 0 }
}
/** Bonker's own files, left out of every trace. */
export const own = import.meta.url.slice(0, import.meta.url.lastIndexOf('/') + 1)

export class Suite {
  readonly entries: (Suite | TestCase)[] = []
  readonly hooks: Hook[] = []
  readonly use: FixtureTable[] = []
  readonly modifiers: Modifier[] = []
  readonly annotations: Annotation[] = []
  tag: string[] = []
  readonly lock: string[] = []
  mode: 'none' | 'default' | 'serial' | 'parallel' = 'none'
  retries?: number
  timeout?: number
  only = false
  constructor(readonly title: string, readonly kind: 'file' | 'describe', readonly location: Location, readonly parent?: Suite) {}
  chain(): Suite[] { return this.parent ? [...this.parent.chain(), this] : [this] }
  tests(): TestCase[] { return this.entries.flatMap((entry) => (entry instanceof Suite ? entry.tests() : [entry])) }
  titlePath(): string[] { return this.chain().map((suite) => suite.title).filter(Boolean) }
}

export class TestCase {
  only = false
  timeout?: number
  expectedStatus: Status = 'passed'
  readonly annotations: Annotation[] = []
  own: string[] = []
  readonly lock: string[] = []
  id = ''
  constructor(readonly title: string, readonly fn: Function, readonly location: Location, readonly parent: Suite, readonly type: TestTypeImpl) {}
  titlePath() { return [...this.parent.titlePath(), this.title] }
  /** Names of what this test needs for itself. Two tests that share one never run at the same time. */
  locks() { return [...new Set([...this.parent.chain().flatMap((suite) => suite.lock), ...this.lock])] }
  tags() { return [...new Set([...this.titlePath().join(' ').matchAll(/(?:^|\s)(@\S+)/g)].map((match) => match[1]!).concat(this.parent.chain().flatMap((suite) => suite.tag), this.own))] }
}

/** The file being read, and the group inside it. */
export const reading: { file?: Suite; group?: Suite } = {}
const here = (what: string) => {
  if (!reading.group) throw new Error(`Bonker did not expect ${what} to be called here. Tests are declared at the top of a test file that \`bonker test\` runs.`)
  return reading.group
}

type Details = { tag?: string | string[]; annotation?: Annotation | Annotation[]; lock?: string | string[] }
const list = <T>(value: T | T[] | undefined): T[] => (value === undefined ? [] : Array.isArray(value) ? value : [value])
const isTuple = (value: unknown): value is [unknown, FixtureOptions] => Array.isArray(value) && value.length === 2 && typeof value[1] === 'object' && value[1] !== null && ['scope', 'auto', 'option', 'timeout', 'title', 'box', 'deps'].some((key) => key in value[1])
export const readFixture = (value: unknown): { value: unknown; options?: FixtureOptions } => (isTuple(value) ? { value: value[0], options: value[1] } : { value })

/** Settings that a browser takes when it starts, or that hold for everything it does. */
export const browserOptions = new Set(['isolation', 'browserName', 'defaultBrowserType', 'headless', 'channel', 'launchOptions', 'connectOptions', 'screenshot', 'video', 'trace'])

export class TestTypeImpl {
  readonly test: any
  constructor(readonly tables: FixtureTable[]) {
    const test: any = (title: string, details: Details | Function, fn?: Function) => { this.add('test', title, details, fn) }
    test._type = this
    test.expect = expect
    test.only = (title: string, details: Details | Function, fn?: Function) => { this.add('only', title, details, fn) }
    for (const kind of ['skip', 'fixme', 'fail', 'slow'] as const) test[kind] = (...args: any[]) => this.modify(kind, args)
    test.fail.only = (title: string, details: Details | Function, fn?: Function) => { const added = this.add('only', title, details, fn); added.annotations.push({ type: 'fail' }); added.expectedStatus = 'failed' }
    test.setTimeout = (timeout: number) => { if (state.info) state.info.setTimeout(timeout); else here('test.setTimeout()').timeout = timeout }
    for (const kind of ['beforeAll', 'afterAll', 'beforeEach', 'afterEach'] as const) test[kind] = (title: string | Function, fn?: Function) => { here(`test.${kind}()`).hooks.push({ kind, fn: typeof title === 'function' ? title : fn!, title: typeof title === 'string' ? title : undefined, location: callSite(), type: this }) }
    test.use = (options: FixtureTable) => {
      const group = here('test.use()')
      const wide = group.kind === 'describe' && this.ofWorker(options)[0]
      if (wide) throw new Error(`Cannot use({ ${wide} }) in a describe group, because it forces a new worker.\nMake it top-level in the test file or put in the configuration file.`)
      group.use.push(options)
    }
    test.extend = (...tables: FixtureTable[]) => new TestTypeImpl([...this.tables, ...tables]).test
    test.info = () => { if (!state.info) throw new Error('test.info() can only be called while test is running'); return state.info }
    test.step = async (title: string, body: (step: TestStepInfo) => unknown, options: { timeout?: number; box?: boolean } = {}) => {
      refuse('test.step', gapsOf('TestType', 'step'), [title, body, options])
      const { stack: from = '' } = new Error()
      const done = state.info?._startStep(title)
      const annotations: Annotation[] = []
      const step: TestStepInfo = {
        annotations, titlePath: [...(state.info?.titlePath ?? []), ...(done?.above ?? []), title],
        skip: (condition = true, description) => { if (!condition) return; annotations.push({ type: 'skip', description }); throw new StepSkip() },
        attach: async (name, options) => { await state.info?.attach(name, options) },
      }
      try {
        const work = Promise.resolve().then(() => (done ? done.run(() => body(step)) : body(step)))
        let timer: NodeJS.Timeout | undefined
        const result = await (options.timeout ? Promise.race([work, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Step timeout of ${options.timeout}ms exceeded.`)), options.timeout) })]).finally(() => clearTimeout(timer)) : work)
        done?.()
        return result
      } catch (error) {
        if (error instanceof StepSkip) { done?.(); return undefined }
        // A boxed step is one thing to whoever reads the report, so its error points at the line that called it.
        if (options.box && error instanceof Error) error.stack = `${error.name}: ${error.message}\n${from.split('\n').slice(2).join('\n')}`
        done?.(error as Error)
        throw error
      }
    }
    test.step.skip = async () => {}
    test.describe = this.describe('none')
    test.describe.only = this.describe('none', { only: true })
    test.describe.skip = this.describe('none', { mark: 'skip' })
    test.describe.fixme = this.describe('none', { mark: 'fixme' })
    test.describe.serial = this.describe('serial')
    test.describe.serial.only = this.describe('serial', { only: true })
    test.describe.parallel = this.describe('parallel')
    test.describe.parallel.only = this.describe('parallel', { only: true })
    test.describe.configure = (options: { mode?: Suite['mode']; retries?: number; timeout?: number; lock?: string | string[] }) => {
      const group = here('test.describe.configure()')
      if (options.mode) group.mode = options.mode
      if (options.retries !== undefined) group.retries = options.retries
      if (options.timeout !== undefined) group.timeout = options.timeout
      group.lock.push(...list(options.lock))
    }
    test.abort = (message = 'Aborted') => { throw new Error(message) }
    this.test = test
  }
  /** The names in `table` that hold for a whole worker. Tests that set them differently can't share one. */
  ofWorker(table: FixtureTable): string[] {
    return Object.keys(table).filter((name) => browserOptions.has(name) || this.tables.some((own) => name in own && readFixture(own[name]).options?.scope === 'worker'))
  }
  private add(kind: 'test' | 'only' | 'skip' | 'fixme' | 'fail', title: string, details: Details | Function, fn?: Function): TestCase {
    const parent = here('test()')
    refuse('test', gapsOf('TestType', 'only'), [title, details])
    const body = (typeof details === 'function' ? details : fn) ?? (() => {})
    const test = new TestCase(title, body, callSite(), parent, this)
    if (typeof details === 'object') { test.own = list(details.tag); test.annotations.push(...list(details.annotation)); test.lock.push(...list(details.lock)) }
    if (kind === 'only') test.only = true
    if (kind === 'skip' || kind === 'fixme') { test.expectedStatus = 'skipped'; test.annotations.push({ type: kind }) }
    if (kind === 'fail') { test.expectedStatus = 'failed'; test.annotations.push({ type: 'fail' }) }
    parent.entries.push(test)
    return test
  }
  /** `test.skip` declares a skipped test, skips a group on a condition, or stops the running test. */
  private modify(kind: Modifier['kind'], args: any[]) {
    if (state.info) {
      if (typeof args[0] === 'function') throw new Error(`test.${kind}() with a function can only be called inside describe block`)
      ;(state.info as TestInfoImpl)[kind](...(args as []))
      return
    }
    if (typeof args[0] === 'string' && kind !== 'slow' && (typeof args[1] === 'function' || typeof args[2] === 'function')) { this.add(kind, args[0], args[1], args[2]); return }
    if (typeof args[0] === 'string' && kind !== 'slow' && args.length === 1) { this.add(kind, args[0], () => {}); return }
    const group = here(`test.${kind}()`)
    if (typeof args[0] === 'function') { group.modifiers.push({ kind, fn: args[0], description: args[1], type: this }); return }
    if (!args.length || args[0]) group.annotations.push({ type: kind, description: args[1] })
  }
  private describe(mode: Suite['mode'], { only, mark }: { only?: boolean; mark?: string } = {}) {
    return (title: string | Function, details?: Details | Function, fn?: Function) => {
      const parent = here('test.describe()')
      refuse('test.describe', gapsOf('TestType', 'describe'), [title, details])
      const body = [title, details, fn].find((value) => typeof value === 'function') as Function
      const group = new Suite(typeof title === 'string' ? title : '', 'describe', callSite(), parent)
      group.mode = mode
      if (only) group.only = true
      if (mark) group.annotations.push({ type: mark })
      if (details && typeof details === 'object') { group.tag = list((details as Details).tag); group.annotations.push(...list((details as Details).annotation)); group.lock.push(...list((details as Details).lock)) }
      parent.entries.push(group)
      reading.group = group
      try { const result = body(); if (result && typeof result.then === 'function') throw new Error('test.describe() callback must not be async') } finally { reading.group = parent }
    }
  }
}
class StepSkip extends Error {}

/** Reads one test file into its tree. The runner and every worker do this and get the same ids. */
export async function readFile(file: string, title: string, load: (file: string) => Promise<unknown>): Promise<Suite> {
  const root = new Suite(title, 'file', { file, line: 0, column: 0 })
  reading.file = reading.group = root
  try { await load(file) } finally { reading.file = reading.group = undefined }
  const seen = new Map<string, number>()
  for (const test of root.tests()) {
    const name = [title.replaceAll('\\', '/'), ...test.titlePath().slice(1)].join('\x1e')
    const count = seen.get(name) ?? 0
    seen.set(name, count + 1)
    test.id = createHash('sha1').update(`${name}\x1f${count || ''}`).digest('hex').slice(0, 20)
    // What the groups around a test say about all their tests.
    for (const suite of test.parent.chain()) {
      if (suite.timeout !== undefined) test.timeout = suite.timeout
      for (const annotation of suite.annotations) {
        test.annotations.unshift(annotation)
        if (annotation.type === 'skip' || annotation.type === 'fixme') test.expectedStatus = 'skipped'
        else if (annotation.type === 'fail' && test.expectedStatus !== 'skipped') test.expectedStatus = 'failed'
      }
    }
  }
  return root
}
