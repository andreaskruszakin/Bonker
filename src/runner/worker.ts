// One process, one project. Runs the tests it is handed and reports each as it ends.
import { readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { atMost } from '../api/util.ts'
import { browsers } from '../engine/pipe.ts'
import { ambient } from '../api/ambient.ts'
import { freeName, sessionName } from '../agent/remote.ts'
import { serve } from '../agent/serve.ts'
import { Session } from '../agent/session.ts'
import type { BrowserContext } from '../api/context.ts'
import { loadConfig, type FullConfig, type FullProject } from './config.ts'
import { expectTests, FixtureSet, poolFor, wants } from './fixtures.ts'
import { OutOfTime, SkipSignal, Slot, TestInfoImpl, type TestError } from './info.ts'
import { installLoader } from './loader.ts'
import type { BrowserNews, FromWorker, ToWorker } from './run.ts'
import { state } from './state.ts'
import { readTrace, records } from '../trace/modes.ts'
import { sourcePaths } from './loads.ts'
import { own, readFile, Suite, TestTypeImpl, type FixtureTable, type Hook, type TestCase } from './suite.ts'

const send = (message: FromWorker) => new Promise<void>((done) => { process.send!(message, undefined, undefined, () => done()) })
browsers.changed = (pid, alive) => { if (process.connected) process.send!({ kind: 'browser', pid, alive } satisfies BrowserNews, undefined, undefined, () => {}) }

let config: FullConfig
let project: FullProject
let ids = { worker: 0, parallel: 0 }
const files = new Map<string, Promise<Suite>>()
const workerSet = new FixtureSet('worker')
const active: Suite[] = []
const brokenSuites = new Map<Suite, TestError>()

function where(stack: string): TestError['location'] {
  for (const line of stack.split('\n')) {
    const match = /\(?((?:file:\/\/)?\/[^()]*?|[A-Z]:\\[^()]*?):(\d+):(\d+)\)?$/i.exec(line.trim())
    if (!line.trim().startsWith('at ') || !match) continue
    const file = match[1]!.startsWith('file:') ? fileURLToPath(match[1]!.replace(/\?.*$/, '')) : match[1]!
    const { href } = pathToFileURL(file)
    if (href.includes('/node_modules/') || href.startsWith(own)) continue
    return { file, line: Number(match[2]), column: Number(match[3]) }
  }
}
function snippet({ file, line, column }: NonNullable<TestError['location']>): string | undefined {
  try {
    const lines = readFileSync(file, 'utf8').split('\n')
    const from = Math.max(1, line - 2)
    const to = Math.min(lines.length, line + 2)
    const width = String(to).length
    const out: string[] = []
    for (let at = from; at <= to; at++) { out.push(`${at === line ? '>' : ' '} ${String(at).padStart(width)} | ${lines[at - 1]}`); if (at === line) out.push(`  ${' '.repeat(width)} | ${' '.repeat(Math.max(0, column - 1))}^`) }
    return out.join('\n')
  } catch { return undefined }
}
function serialize(error: unknown): TestError {
  if (!(error instanceof Error) && !(typeof error === 'object' && error !== null && 'message' in error)) return { message: `Error: ${typeof error === 'string' ? error : JSON.stringify(error)}`, value: String(error) }
  const { name = 'Error', message, stack = '' } = error as Error
  const trace = stack.split('\n').filter((line) => /^\s+at /.test(line) && !line.includes('node:internal') && !line.includes(own))
  const location = where(trace.join('\n'))
  return { message: `${name}: ${message}`, stack: `${name}: ${message}\n${trace.join('\n')}`, location, snippet: location && snippet(location) }
}

const load = (file: string) => {
  let ready = files.get(file)
  if (!ready) files.set(file, ready = readFile(file, relative(project.testDir, file), (path) => import(pathToFileURL(path).href)))
  return ready
}

/** What pages asked for: since this test began, in a suite's `beforeAll`, and in a context that outlives the test that opened it. */
let asked = new Set<string>()
const askedBySuite = new Map<Suite, Set<string>>()
const askedByContext = new Map<BrowserContext, Set<string>>()
ambient.asked = (context, url) => {
  asked.add(url)
  let mine = askedByContext.get(context)
  if (!mine) askedByContext.set(context, mine = new Set())
  mine.add(url)
}

/** Runs a hook, as a step of its own when the test is being recorded. */
async function inHook(hook: Hook, info: TestInfoImpl, work: () => unknown) {
  const step = info._trace?.open(hook.title ?? `${hook.kind} hook`, 'hook', [hook.location])
  if (!step) return work()
  try { await step.run(work); step.end() } catch (error) { step.end(error); throw error }
}
/** Runs one hook in a set of fixtures of its own, on its own budget. */
async function suiteHook(hook: Hook, suite: Suite, info: TestInfoImpl) {
  const pool = poolFor(hook.type, project.use, suite.chain().flatMap((entry) => entry.use))
  const set = new FixtureSet('test', workerSet)
  const slot = new Slot(suite.chain().reduce((limit, entry) => entry.timeout ?? limit, project.timeout))
  const outer = info._slot
  info._slot = slot
  try {
    await slot.run(async () => { await workerSet.startAuto(pool, info); await set.startAuto(pool, info); const given = await set.args(pool, wants(hook.fn), info); await inHook(hook, info, () => hook.fn(given, info)) })
  } catch (error) { throw error instanceof OutOfTime ? new Error(`"${hook.kind}" hook timeout of ${slot.limit}ms exceeded.`) : error } finally {
    await set.end((work) => new Slot(slot.limit).run(work)).then((problems) => { if (problems[0]) throw problems[0] }).finally(() => { info._slot = outer })
  }
}
async function leaveSuites(keep: Suite[], info: TestInfoImpl): Promise<TestError[]> {
  const problems: TestError[] = []
  while (active.length && !keep.includes(active.at(-1)!)) {
    const suite = active.pop()!
    askedBySuite.delete(suite)
    for (const hook of suite.hooks.filter((entry) => entry.kind === 'afterAll')) try { await suiteHook(hook, suite, info) } catch (error) { if (!(error instanceof SkipSignal)) problems.push(serialize(error)) }
  }
  return problems
}

/** What the page looked like when the test failed: words first, since an agent reads this. */
async function failureNotes(info: TestInfoImpl, opened: BrowserContext[]) {
  const all = opened.flatMap((context) => context.pages())
  // A page that never went anywhere says nothing, unless it is all there is.
  const pages = all.some((page) => page.url() !== 'about:blank') ? all.filter((page) => page.url() !== 'about:blank') : all.slice(0, 1)
  const parts = [`# ${info.titlePath.join(' > ')}`, '', `${relative(process.cwd(), info.file)}:${info.line}${info.project.name ? ` in ${info.project.name}` : ''}, ${info.status}`, '', '## Error', '', '```', info.errors.map((error) => [error.message, error.snippet].filter(Boolean).join('\n\n')).join('\n\n'), '```']
  for (const [index, page] of pages.entries()) {
    parts.push('', `## Page${pages.length > 1 ? ` ${index + 1}` : ''}: ${page.url()}`)
    const [outline, picture] = await Promise.all([page.ariaSnapshot({ timeout: 2000 }).catch(() => undefined), info.project.use.screenshot === 'on' || info.project.use.screenshot === 'off' ? undefined : page.screenshot({ timeout: 3000 }).catch(() => undefined)])
    if (picture) { const path = info.outputPath(`failed${index ? `-${index + 1}` : ''}.png`); writeFileSync(path, picture); info.attachments.push({ name: 'screenshot', path, contentType: 'image/png' }); parts.push('', `Screenshot: ${path}`) }
    const trouble = page._trouble
    if (trouble.length) parts.push('', '### Console errors and failed requests', '', ...trouble.slice(-20).map(({ kind, text }) => `- ${kind}: ${text}`))
    if (outline) parts.push('', '### What was on the page', '', '```yaml', outline.length > 12_000 ? `${outline.slice(0, 12_000)}\n… cut, ${outline.length} characters in all` : outline, '```')
  }
  await info._saveText('error-context.md', parts.join('\n'))
}

/** Set once this process stays behind to keep a failed test open. */
let held = false
async function hold(opened: BrowserContext[]) {
  const pages = opened.flatMap((context) => context.pages()).filter((page) => !page.isClosed())
  const page = pages.findLast((one) => one.url() !== 'about:blank') ?? pages[0]
  if (!page) return
  const session = new Session()
  await session.takeOver(page)
  const name = await freeName()
  await serve(name, session)
  held = true
  await send({ kind: 'held', session: name === sessionName() ? undefined : name })
}

async function runTest(test: TestCase, retry: number, repeat: number, next: TestCase | undefined, mayHold: boolean): Promise<boolean> {
  const info = new TestInfoImpl(config, project, test, retry, repeat, ids.worker, ids.parallel)
  state.info = info
  state.expect = { timeout: 5000, ...project.expect }
  if (project.expect?.timeout !== undefined) state.expect.timeout = project.expect.timeout
  await send({ kind: 'begin', id: test.id, startTime: info.startTime })
  const suites = test.parent.chain()
  asked = new Set()
  for (const context of askedByContext.keys()) if (context._left || context.isClosed()) askedByContext.delete(context)
  const carried = [...askedByContext.values()]
  const pool = poolFor(test.type, project.use, suites.flatMap((suite) => suite.use))
  const opened: BrowserContext[] = []
  ambient.left = () => info._slot.left()
  const fail = (error: unknown) => {
    if (error instanceof SkipSignal) { info.status = 'skipped'; return }
    if (error instanceof OutOfTime) { info.status = 'timedOut'; if (!info.errors.some((entry) => entry.message.startsWith('Test timeout'))) info.errors.unshift({ message: `Test timeout of ${info._slot.limit}ms exceeded.` }); return }
    if (info._slot.left() < 60 && info._slot.limit > 0) { info.status = 'timedOut'; info.errors.push({ message: `Test timeout of ${info._slot.limit}ms exceeded.` }) } else if (info.status !== 'timedOut') info.status = 'failed'
    info.errors.push(serialize(error))
  }
  const soft = () => { if (!info._softErrors.length) return; for (const error of info._softErrors.splice(0)) info.errors.push(serialize(error)); if (info.status === 'passed' || info.status === 'skipped') info.status = 'failed' }
  let set: FixtureSet | undefined
  let holding: BrowserContext[] | undefined
  if (test.expectedStatus === 'skipped') info.status = 'skipped'
  else {
    try {
      const wanted = pool.get('trace')?.value
      const trace = wanted === 'off' ? undefined : readTrace(typeof wanted === 'function' ? await workerSet.get(pool, 'trace', info) : wanted)
      if (trace && records(trace.mode, retry)) {
        const { TestTrace } = await import('../trace/test.ts')
        info._trace = new TestTrace(info, trace.mode, trace.options)
        info._trace.enter()
        info._trace.phase('Before Hooks')
      }
      await info._slot.run(async () => { await warming?.catch(() => {}); warming = undefined; await workerSet.startAuto(pool, info) })
      // Groups skipped by browser or device leave before their hooks run.
      set = new FixtureSet('test', workerSet)
      const hooked = ambient.opened
      await info._slot.run(() => set!.startAuto(pool, info))
      const lend = ambient.opened
      ambient.opened = (context) => { opened.push(context); (lend ?? hooked)?.(context) }
      for (const suite of suites) for (const modifier of suite.modifiers) {
        const answer = await info._slot.run(async () => modifier.fn(await set!.args(pool, wants(modifier.fn), info), info))
        info[modifier.kind](Boolean(answer), modifier.description)
      }
      const lent = { options: ambient.contextOptions, opened: ambient.opened }
      for (const suite of suites) {
        const broken = brokenSuites.get(suite)
        if (broken) { info.errors.push(broken); info.status = 'failed'; break }
        if (active.includes(suite)) continue
        active.push(suite)
        const outside = asked
        askedBySuite.set(suite, asked = new Set())
        try {
          for (const hook of suite.hooks.filter((entry) => entry.kind === 'beforeAll')) {
            try { await suiteHook(hook, suite, info) } catch (error) { if (!(error instanceof SkipSignal)) brokenSuites.set(suite, serialize(error)); throw error }
          }
        } finally { asked = outside }
        ambient.contextOptions = lent.options
        ambient.opened = lent.opened
      }
      if (info.status === 'passed') {
        const each = suites.flatMap((suite) => suite.hooks.filter((hook) => hook.kind === 'beforeEach').map((hook) => ({ hook, suite })))
        try {
          for (const { hook } of each) await info._slot.run(async () => { const given = await set!.args(pool, wants(hook.fn), info); await inHook(hook, info, () => hook.fn(given, info)) })
          const given = await info._slot.run(() => set!.args(pool, wants(test.fn), info))
          info._trace?.phase()
          await info._slot.run(() => test.fn(given, info))
        } catch (error) { fail(error) }
        soft()
        info.duration = info._elapsed
        info._trace?.phase('After Hooks')
        // A test that ran out of time still gets to clean up, on a budget of its own.
        if ((info.status as string) === 'timedOut') info._slot = new Slot(info._slot.limit)
        for (const suite of [...suites].reverse()) for (const hook of suite.hooks.filter((entry) => entry.kind === 'afterEach')) {
          try { await info._slot.run(async () => { const given = await set!.args(pool, wants(hook.fn), info); await inHook(hook, info, () => hook.fn(given, info)) }) } catch (error) { fail(error) }
        }
        soft()
      }
    } catch (error) { fail(error); soft() }
    info._trace?.phase('After Hooks')
    const good = () => info.status === info.expectedStatus || info.status === 'skipped'
    const screenshot = (typeof project.use.screenshot === 'object' && project.use.screenshot ? (project.use.screenshot as { mode: string }).mode : project.use.screenshot) as string | undefined
    if (!good()) {
      const notes = () => failureNotes(info, opened).catch(() => {})
      await atMost(info._trace ? info._trace.quietly(notes) : Promise.resolve(notes()), 8000)
    }
    else if (screenshot === 'on') for (const page of opened.flatMap((context) => context.pages())) { const path = info.outputPath(`finished-${info.attachments.length + 1}.png`); await page.screenshot({ path }).then(() => { info.attachments.push({ name: 'screenshot', path, contentType: 'image/png' }) }).catch(() => {}) }
    await info._trace?.settle()
    const keepOpen = mayHold && !good()
    if (set && !keepOpen) for (const problem of await set.end((work) => new Slot(project.timeout).run(work))) fail(problem instanceof OutOfTime ? new Error(`Tearing down the test's fixtures exceeded ${project.timeout}ms.`) : problem)
    soft()
    if (keepOpen) holding = opened
  }
  const loaded = sourcePaths([asked, ...carried, ...suites.flatMap((suite) => askedBySuite.get(suite) ?? [])])
  // Leave the groups the next test is not part of, while this test can still carry their errors.
  const problems = holding ? [] : await leaveSuites(next ? next.parent.chain() : [], info)
  if (problems.length) { info.errors.push(...problems); if (info.status === 'passed' || info.status === 'skipped') info.status = 'failed' }
  // A trace that can't be written is a line in the report. It never fails a test that passed.
  await info._trace?.finish().catch((error: Error) => { process.stderr.write(`The trace of "${info.title}" could not be written: ${error.message}\n`) })
  info._trace = undefined
  if (!holding && (config.preserveOutput === 'never' || (config.preserveOutput === 'failures-only' && (info.status === info.expectedStatus || info.status === 'skipped')))) await rm(info.outputDir, { recursive: true, force: true }).catch(() => {})
  ambient.left = undefined
  ambient.opened = undefined
  ambient.contextOptions = undefined
  state.info = undefined
  await send({
    kind: 'end', id: test.id, status: info.status, expectedStatus: info.expectedStatus, duration: Math.round(info._elapsed), errors: info.errors, annotations: info.annotations, timeout: info.timeout,
    attachments: info.attachments.map(({ body, ...rest }) => ({ ...rest, ...(body && { body: body.toString('base64') }) })), steps: info._steps, loaded,
  })
  if (holding) await hold(holding).catch(() => {})
  return info.status === info.expectedStatus || info.status === 'skipped'
}

async function runGroup({ file, tests, hold: mayHold }: Extract<ToWorker, { kind: 'run' }>) {
  let root: Suite
  try { root = await load(file) } catch (error) { await send({ kind: 'fatal', error: serialize(error) }); return }
  const byId = new Map(root.tests().map((test) => [test.id, test]))
  for (const [index, { id, retry, repeat }] of tests.entries()) {
    const test = byId.get(id)
    if (!test) { await send({ kind: 'fatal', error: { message: `A test of ${file} is missing in the worker. The file declares different tests each time it is read.` } }); return }
    const upcoming = tests[index + 1]
    const good = await runTest(test, retry, repeat, upcoming && byId.get(upcoming.id), mayHold)
    // After a failure the rest runs in a fresh process, so nothing the test broke leaks onwards.
    if (!good) { if (!held) await send({ kind: 'done', broken: true }); return }
  }
  await send({ kind: 'done', broken: false })
}

/** The browser a test of the first file is going to ask for. */
let warming: Promise<unknown> | undefined
let ending = false
async function end() {
  if (ending) return
  ending = true
  const limit = setTimeout(() => process.exit(0), 10_000)
  await warming?.catch(() => {})
  await workerSet.end().catch(() => {})
  clearTimeout(limit)
  process.exit(0)
}
let stray: ((error: unknown) => void) | undefined
for (const event of ['uncaughtException', 'unhandledRejection'] as const) process.on(event, (error) => { if (state.info) state.info._softErrors.push(error as Error); else stray?.(error) })
process.on('disconnect', () => { if (!held) void end() })
for (const stream of [process.stdout, process.stderr]) stream.on('error', () => {})
process.on('SIGINT', () => {})
process.on('message', (message: ToWorker) => {
  if (message.kind === 'init') {
    ids = { worker: message.workerIndex, parallel: message.parallelIndex }
    installLoader(message.entry)
    expectTests(message.share)
    ready = (async () => {
      config = await loadConfig(message.configFile, message.folder, message.overrides)
      project = config.projects[message.project]!
      // The browser starts while the first file is still being read.
      const browser = (table: FixtureTable, uses: FixtureTable[], type: TestTypeImpl) => workerSet.get(poolFor(type, table, uses), 'browser', undefined)
      const file = message.warm ? load(message.warm) : undefined
      if (message.browser === 'now') warming = browser(project.use, [], new TestTypeImpl([]))
      else if (message.browser) warming = file?.then((suite) => { const [first] = suite.tests(); return first && browser(project.use, first.parent.chain().flatMap(({ use }) => use), first.type) })
      file?.catch(() => {})
      warming?.catch(() => {})
    })()
    ready.catch(async (error) => { await send({ kind: 'fatal', error: serialize(error) }) })
  } else if (message.kind === 'run') void ready.then(() => runGroup(message), () => {})
  else void end()
})
let ready: Promise<void> = Promise.resolve()
stray = (error) => { process.stderr.write(`${(error as Error)?.stack ?? error}\n`) }
