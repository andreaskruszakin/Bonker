// The run: finds the tests, hands them to worker processes, retries, and tells the reporters.
import { fork, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, rmSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { globToRegExp } from '../api/util.ts'
import { scratch } from '../engine/scratch.ts'
import { endGroup } from '../engine/tree.ts'
import { findConfig, loadConfig, type FullConfig, type FullProject, type Overrides } from './config.ts'
import { wants } from './fixtures.ts'
import type { Annotation, Attachment, Status, StepRecord, TestError } from './info.ts'
import { installLoader } from './loader.ts'
import { loadsFile, readLoads, saveLoads } from './loads.ts'
import { changedFiles, reach, readTestList } from './pick.ts'
import { makeReporters, type Reporter } from './reporters.ts'
import { ServerPool } from './server.ts'
import { browserOptions, readFile, type FixtureTable, type Suite, type TestCase } from './suite.ts'

export type ToWorker =
  | { kind: 'init'; configFile?: string; folder: string; overrides: Overrides; project: number; workerIndex: number; parallelIndex: number; entry: string; warm?: string; browser?: 'now' | 'read'; /** About how many tests it will run. */ share: number }
  | { kind: 'run'; file: string; hold: boolean; tests: { id: string; retry: number; repeat: number }[] }
  | { kind: 'end' }
export type FromWorker =
  | { kind: 'begin'; id: string; startTime: number }
  | { kind: 'end'; id: string; status: Status; expectedStatus: Status; duration: number; errors: TestError[]; annotations: Annotation[]; timeout: number; attachments: (Omit<Attachment, 'body'> & { body?: string })[]; steps: StepRecord[]; /** Source files its pages asked a local server for. */ loaded: string[] }
  | { kind: 'done'; broken: boolean }
  | { kind: 'held'; session?: string }
  | { kind: 'fatal'; error: TestError }
/** A browser of the worker's that has started or ended. */
export type BrowserNews = { kind: 'browser'; pid: number; alive: boolean }

export type Result = { retry: number; workerIndex: number; parallelIndex: number; status: Status; duration: number; startTime: number; errors: TestError[]; attachments: Attachment[]; stdout: string[]; stderr: string[]; annotations: Annotation[]; steps: StepRecord[] }
/** One test in one project. */
export type Job = { test: TestCase; project: FullProject; repeat: number; results: Result[]; expectedStatus: Status; annotations: Annotation[]; timeout: number; retries: number; file: string }
export const outcome = (job: Job): 'expected' | 'unexpected' | 'flaky' | 'skipped' => {
  const real = job.results.filter((result) => result.status !== 'interrupted')
  if (!real.length || real.every((result) => result.status === 'skipped')) return 'skipped'
  const good = real.filter((result) => result.status === job.expectedStatus || (result.status === 'skipped' && real.length === 1))
  if (good.length === real.length) return 'expected'
  return real.at(-1)!.status === job.expectedStatus ? 'flaky' : 'unexpected'
}
export type Options = Overrides & { config?: string; files: string[]; projects: string[]; grep?: string; grepInvert?: string; list?: boolean; lastFailed?: boolean; passWithNoTests?: boolean; noDeps?: boolean; folder?: string; onlyChanged?: string; testList?: string; testListInvert?: string; lastFailedFile?: string; warm?: boolean; hold?: boolean }
export type Run = { config: FullConfig; jobs: Job[]; errors: TestError[]; startTime: number; duration: number; folder: string; /** How many workers there is work for. */ workers: number; /** A failed test whose page was left open. */ held?: { title: string; session?: string } }

type Match = FullProject['testMatch']
/** A path the way globs and patterns are written, on Windows too. */
const slashes = (path: string) => (sep === '/' ? path : path.replaceAll(sep, '/'))
const matcher = (match: Match, fallback: string) => {
  const tests = (match === undefined ? [fallback] : Array.isArray(match) ? match : [match]).map((entry) => (typeof entry === 'string' ? globToRegExp(entry.startsWith('/') || entry.startsWith('**') ? entry : `**/${entry.replace(/^\.\//, '')}`) : new RegExp(entry.source, entry.flags.replace('g', ''))))
  return (path: string) => { const plain = slashes(path); return tests.some((test) => test.test(path) || test.test(plain)) }
}
const standard = /\.(test|spec)\.[cm]?[jt]sx?$/
function filesOf(project: FullProject, cache: Map<string, string[]>): string[] {
  let all = cache.get(project.testDir)
  if (!all) {
    all = []
    const walk = (folder: string) => { let entries; try { entries = readdirSync(folder, { withFileTypes: true }) } catch { return } for (const entry of entries) { if (entry.name === 'node_modules' || (entry.name.startsWith('.') && entry.isDirectory())) continue; const path = join(folder, entry.name); if (entry.isDirectory()) walk(path); else if (/\.[cm]?[jt]sx?$/.test(entry.name)) all!.push(path) } }
    walk(project.testDir)
    all.sort()
    cache.set(project.testDir, all)
  }
  const wanted = project.testMatch === undefined ? (path: string) => standard.test(path) : matcher(project.testMatch, '')
  const ignored = project.testIgnore === undefined ? () => false : matcher(project.testIgnore, '')
  return all.filter((path) => wanted(path) && !ignored(path))
}

type Group = { file: string; project: number; jobs: Job[]; serial: boolean; locks: string[] }
class Stop extends Error {}

export async function runTests(options: Options, entry: string): Promise<number> {
  const folder = options.folder ?? process.cwd()
  installLoader(entry)
  process.env.PLAYWRIGHT_TEST = '1'
  const configFile = findConfig(folder, options.config)
  const config = await loadConfig(configFile, folder, options)
  const start = Date.now()
  const clock = performance.now()
  const errors: TestError[] = []
  const run: Run = { config, jobs: [], errors, startTime: start, duration: 0, folder, workers: 1 }

  // ---- which tests

  const wantedProjects = options.projects.map((name) => globToRegExp(name))
  const unknown = options.projects.find((name, index) => !config.projects.some((project) => wantedProjects[index]!.test(project.name) || project.name.toLowerCase() === name.toLowerCase()))
  if (unknown) throw new Error(`Project(s) "${unknown}" not found. Available projects: ${config.projects.map((project) => `"${project.name}"`).join(', ')}`)
  const chosen = new Set(config.projects.filter((project) => (options.projects.length ? wantedProjects.some((test, index) => test.test(project.name) || project.name.toLowerCase() === options.projects[index]!.toLowerCase()) : project.default)))
  const direct = new Set(chosen)
  if (!options.noDeps) for (const project of chosen) for (const name of [...project.dependencies, ...(project.teardown ? [project.teardown] : [])]) { const other = config.projects.find((entry) => entry.name === name); if (other) chosen.add(other) }
  const filters = options.files.map((text) => { const match = /^(.*?)(?::(\d+))?(?::\d+)?$/.exec(text)!; return { path: match[1]!, line: match[2] ? Number(match[2]) : undefined } })
  const filterFor = (file: string) => filters.filter(({ path }) => { const full = resolve(folder, path); if (file === full || file.startsWith(full + sep)) return true; const plain = slashes(file); return [path, slashes(path)].some((wanted) => { try { return new RegExp(wanted).test(plain) } catch { return plain.includes(wanted) } }) })
  const lastRun = resolve(folder, options.lastFailedFile ?? process.env.PLAYWRIGHT_LAST_RUN_OUTPUT_FILE ?? join(config.projects[0]?.outputDir ?? 'test-results', '.last-run.json'))
  const last = options.lastFailed ? readLast(lastRun) : undefined
  const listed = options.testList ? readTestList(resolve(folder, options.testList), config.rootDir) : undefined
  const unlisted = options.testListInvert ? readTestList(resolve(folder, options.testListInvert), config.rootDir) : undefined
  const changed = options.onlyChanged ? new Set(changedFiles(folder, options.onlyChanged)) : undefined
  // A change to the config can touch every test.
  const everything = !changed || (configFile && [...reach(configFile)].some((file) => changed.has(file)))
  const covered = new Set<string>()
  const loadedBy = everything ? undefined : readLoads(dirname(lastRun), changed!)
  /** The tests that loaded each changed file, and those nobody has seen load anything. */
  const users = new Map<string, number>()
  let unseen = 0
  const cache = new Map<string, string[]>()
  const trees = new Map<string, Promise<Suite | undefined>>()
  const read = (file: string, project: FullProject) => {
    const key = `${project.testDir}\0${file}`
    let tree = trees.get(key)
    if (!tree) trees.set(key, tree = readFile(file, relative(project.testDir, file), (path) => import(pathToFileURL(path).href)).catch((error) => { errors.push({ message: `${error.name}: ${error.message}`, stack: error.stack, location: { file, line: 0, column: 0 } }); return undefined }))
    return tree
  }
  const grep = (options.grep ? [new RegExp(options.grep)] : []) as RegExp[]
  const grepInvert = options.grepInvert ? new RegExp(options.grepInvert) : undefined
  const groups: Group[] = []
  const all: Job[] = []
  for (const project of config.projects) {
    if (!chosen.has(project)) continue
    const greps = [project.grep ?? []].flat()
    const inverts = [project.grepInvert ?? []].flat()
    for (const file of filesOf(project, cache)) {
      const lines = filterFor(file)
      const filtered = direct.has(project) && filters.length > 0
      if (filtered && !lines.length) continue
      const tree = await read(file, project)
      if (!tree) continue
      const imported = everything ? [] : [...reach(file)].filter((path) => changed!.has(path))
      for (const path of imported) covered.add(path)
      if (!everything && !imported.length && !loadedBy && direct.has(project)) continue
      for (const test of tree.tests()) {
        const text = [project.name, ...test.titlePath(), ...test.tags()].join(' ')
        if (filtered && !lines.some(({ line }) => line === undefined || covers(test, line))) continue
        if (direct.has(project) && (grep.some((pattern) => !pattern.test(text)) || grepInvert?.test(text))) continue
        if ((greps.length && !greps.some((pattern) => new RegExp(pattern.source, pattern.flags.replace('g', '')).test(text))) || inverts.some((pattern) => new RegExp(pattern.source, pattern.flags.replace('g', '')).test(text))) continue
        if (last && !last.has(`${project.name}:${test.id}`)) continue
        if (direct.has(project) && ((listed && !listed(test, project)) || unlisted?.(test, project))) continue
        if (!everything) {
          const loaded = loadedBy?.(`${project.name}:${test.id}`)
          for (const path of loaded ?? []) { covered.add(path); users.set(path, (users.get(path) ?? 0) + 1) }
          if (!imported.length && !loaded?.length && direct.has(project)) { if (!loaded) unseen++; continue }
        }
        for (let repeat = 0; repeat < project.repeatEach; repeat++) {
          const retries = options.retries ?? test.parent.chain().reduce((count, suite) => suite.retries ?? count, project.retries)
          all.push({ test, project, repeat, results: [], expectedStatus: test.expectedStatus, annotations: test.annotations, timeout: test.timeout ?? project.timeout, retries, file })
        }
      }
    }
  }
  const only = all.filter(({ test }) => test.only || test.parent.chain().some((suite) => suite.only))
  if (only.length && config.forbidOnly) errors.push(...only.map(({ test }) => ({ message: `Error: item focused with '.only' is not allowed due to the 'forbidOnly' option in the config: "${test.titlePath().join(' > ')}"`, location: test.location })))
  let jobs = only.length ? all.filter((job) => only.includes(job) || !direct.has(job.project)) : all
  if (config.shard) { const { current, total } = config.shard; const size = jobs.length; jobs = jobs.slice(Math.floor((size * (current - 1)) / total), Math.floor((size * current) / total)) }
  run.jobs = jobs
  const reporters = await makeReporters(config, options, run)
  const tell = async <K extends keyof Reporter>(event: K, ...args: Parameters<NonNullable<Reporter[K]>>) => { for (const reporter of reporters) await (reporter[event] as any)?.(...args) }
  // Playwright runs nothing here and says nothing. Someone who changed a component would take that for a pass.
  const loose = everything ? [] : [...changed!].filter((path) => !covered.has(path) && /\.(?:[cm]?[jt]sx?|css|scss|less|vue|svelte|astro|mdx|html)$/.test(path))
  const count = (number: number, word: string) => `${number} ${word}${number === 1 ? '' : 's'}`
  const some = (paths: string[]) => `${paths.slice(0, 5).map((path) => relative(folder, path)).join(', ')}${paths.length > 5 ? ` and ${paths.length - 5} more` : ''}`
  for (const [path, tests] of [...users].slice(0, 5)) process.stderr.write(`${relative(folder, path)} is loaded by ${count(tests, 'test')}\n`)
  if (loose.length) process.stderr.write(`${count(loose.length, 'changed file')} ${loose.length === 1 ? 'is' : 'are'} ${loadedBy ? 'neither imported by a test nor loaded by one the last time it ran' : 'imported by no test'}, so --only-changed can't tell which tests use ${loose.length === 1 ? 'it' : 'them'}: ${some(loose)}\n${loadedBy ? '' : 'Run the whole suite once. If its server sends each source file on its own, as Vite does in development, Bonker remembers which tests load it.\n'}`)
  if (unseen) process.stderr.write(`${count(unseen, 'test')} never ran here, so Bonker doesn't know what ${unseen === 1 ? 'it loads' : 'they load'} and left ${unseen === 1 ? 'it' : 'them'} out\n`)
  if (options.list) {
    process.stdout.write(`Listing tests:\n${jobs.map(({ test, project }) => `  ${project.name ? `[${project.name}] › ` : ''}${relative(config.rootDir, test.location.file)}:${test.location.line}:${test.location.column} › ${test.titlePath().slice(1).join(' › ')}`).join('\n')}\nTotal: ${jobs.length} test${jobs.length === 1 ? '' : 's'} in ${new Set(jobs.map((job) => job.file)).size} file${new Set(jobs.map((job) => job.file)).size === 1 ? '' : 's'}\n`)
    for (const error of errors) process.stderr.write(`${error.stack ?? error.message}\n`)
    return errors.length ? 1 : 0
  }

  // ---- groups that one worker runs in order

  const form = (group: Omit<Group, 'locks'>) => { groups.push({ ...group, locks: [...new Set(group.jobs.flatMap(({ test }) => test.locks()))] }) }
  for (const [index, project] of config.projects.entries()) {
    const mine = jobs.filter((job) => job.project === project)
    const byFile = new Map<string, Job[]>()
    for (const job of mine) { const key = `${job.repeat}\0${job.file}`; byFile.set(key, [...(byFile.get(key) ?? []), job]) }
    for (const list of byFile.values()) {
      const inOrder: Job[] = []
      const loose: Job[] = []
      const serial = new Map<Suite, Job[]>()
      for (const job of list) {
        const chain = job.test.parent.chain()
        const serialSuite = chain.find((suite) => suite.mode === 'serial')
        const mode = [...chain].reverse().find((suite) => suite.mode !== 'none')?.mode
        if (serialSuite) serial.set(serialSuite, [...(serial.get(serialSuite) ?? []), job])
        else if (mode === 'parallel' || (mode === undefined && project.fullyParallel)) loose.push(job)
        else inOrder.push(job)
      }
      const file = list[0]!.file
      const whole = !loose.length && [...serial.keys()].every((suite) => suite.kind !== 'file')
      // Without parallel tests the file keeps its order, serial groups included.
      if (whole) { form({ file, project: index, jobs: list, serial: false }); continue }
      if (inOrder.length) form({ file, project: index, jobs: inOrder, serial: false })
      for (const members of serial.values()) form({ file, project: index, jobs: members, serial: true })
      const hooked = loose.filter((job) => job.test.parent.chain().some((suite) => suite.hooks.some((hook) => hook.kind === 'beforeAll' || hook.kind === 'afterAll')))
      for (const job of loose) if (!hooked.includes(job)) form({ file, project: index, jobs: [job], serial: false })
      const size = Math.ceil(hooked.length / config.workers)
      for (let at = 0; at < hooked.length; at += size) form({ file, project: index, jobs: hooked.slice(at, at + size), serial: false })
    }
  }

  // ---- running them

  const servers = new ServerPool((text) => process.stderr.write(text), Boolean(options.warm || options.hold), configFile)
  const teardowns: (() => unknown)[] = []
  const workers = new Set<Worker>()
  let stopped: 'limit' | 'signal' | undefined
  let failures = 0
  const stop = (why: 'limit' | 'signal') => { stopped ??= why; for (const worker of workers) worker.stop(why === 'signal') }
  const onSignal = () => { if (stopped === 'signal') process.exit(130); stop('signal') }
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)
  run.workers = Math.max(1, Math.min(config.workers, groups.length))
  await tell('begin', run)
  const slots = Array.from({ length: run.workers }, (_, index) => index)
  let made = 0
  const live = new Map<string, Job>()
  const loads = new Map<string, { loaded: string[]; whole: boolean }>()
  const callModule = async (path: string) => { const loaded = await import(pathToFileURL(path).href); let fn = loaded.default; if (fn && typeof fn !== 'function' && typeof fn.default === 'function') fn = fn.default; return fn }

  const makeWorker = (project: number, parallelIndex: number, group: Group) => {
    const worker = new Worker(made++, parallelIndex, project, options.hold)
    worker.hash = hashOf(group)
    workers.add(worker)
    worker.onOutput = (stream, text) => {
      const job = worker.current
      if (job) job.results.at(-1)?.[stream].push(text)
      if (!config.quiet) void tell('output', stream, text, job)
    }
    worker.send({ kind: 'init', configFile, folder, overrides: strip(options), project, workerIndex: worker.index, parallelIndex, entry, warm: group.file, browser: browserFor(group), share: jobs.length / run.workers })
    return worker
  }
  // The longest work goes first, or one big file ends up running alone at the end. With --repeat-each
  // that holds within each repeat, or every copy of the longest test would run beside itself only.
  // Times come from the last run, and a test nobody has timed counts as an average one.
  const times = readTimes(lastRun)
  const known = Object.values(times)
  const usual = known.length ? known.reduce((sum, ms) => sum + ms, 0) / known.length : 1000
  const weigh = (group: Group) => group.jobs.reduce((sum, job) => sum + (times[`${job.project.name}:${job.test.id}`] ?? usual), 0)
  async function runSome(some: Group[]) {
    const weights = new Map(some.map((group) => [group, weigh(group)]))
    const queue = slots.length > 1 ? [...some].sort((a, b) => a.jobs[0]!.repeat - b.jobs[0]!.repeat || weights.get(b)! - weights.get(a)!) : [...some]
    const perProject = new Map<number, number>()
    const running = new Set<Group>()
    /** Whether nothing that runs now holds a lock this group needs. */
    const free = ({ locks }: Group) => {
      const held = new Set([...running].flatMap((group) => group.locks))
      return !held.has(exclusive) && !(running.size && locks.includes(exclusive)) && !locks.some((lock) => held.has(lock))
    }
    await Promise.all(slots.map(async (slot) => {
      let worker: Worker | undefined
      /** A worker that sees a test fail is replaced. The next one is made before it is needed. */
      let spare: Worker | undefined
      let failed = false
      const drop = () => { if (spare) { workers.delete(spare); void spare.end() } spare = undefined }
      const prepare = (group: Group) => {
        if (spare || options.hold || stopped || workers.size > availableParallelism()) return
        spare = makeWorker(group.project, slot, group)
      }
      while (queue.length && !stopped) {
        // Stay with the project the worker already has open, when it has more to do.
        let at = worker ? queue.findIndex((group) => group.project === worker!.project && hashOf(group) === worker!.hash && free(group)) : -1
        // Unless something far longer is waiting: a new browser costs less than a late start.
        if (at > 0 && slots.length > 1 && (weights.get(queue[0]!) ?? 0) > (weights.get(queue[at]!) ?? 0) * 2 && (weights.get(queue[0]!) ?? 0) > 5000) at = -1
        if (at < 0) at = queue.findIndex((group) => { const cap = config.projects[group.project]!.workers; return free(group) && (!cap || (perProject.get(group.project) ?? 0) < cap) })
        if (at < 0) { await new Promise((done) => setTimeout(done, 30)); continue }
        const group = queue.splice(at, 1)[0]!
        running.add(group)
        perProject.set(group.project, (perProject.get(group.project) ?? 0) + 1)
        let left = group.jobs
        const again: Job[] = []
        while (left.length && !stopped) {
          if (worker && (worker.gone || worker.project !== group.project || worker.hash !== hashOf(group))) { void worker.end(); workers.delete(worker); worker = undefined }
          if (!worker) {
            if (spare && (spare.gone || spare.project !== group.project || spare.hash !== hashOf(group))) drop()
            worker = spare ?? makeWorker(group.project, slot, group)
            spare = undefined
            // The one before it failed a test, so this one may too.
            if (failed) prepare(group)
          }
          left = await runOn(worker, group, left, again, (more) => {
            failed = true
            const next = more || again.length ? group : queue.find((other) => other.project === group.project && hashOf(other) === worker!.hash)
            if (next) prepare(next)
          })
        }
        if (stopped) for (const job of left) if (!job.results.length) job.results.push(blank(job, 'interrupted'))
        running.delete(group)
        if (again.length) {
          if (config.retryStrategy === 'immediate') queue.unshift({ ...group, jobs: again })
          else queue.push({ ...group, jobs: again, locks: config.retryStrategy === 'isolated' ? [...group.locks, exclusive] : group.locks })
        }
        perProject.set(group.project, perProject.get(group.project)! - 1)
      }
      drop()
      if (worker) { workers.delete(worker); await worker.end() }
    }))
  }
  /** Runs jobs on one worker and returns those it did not get to. */
  async function runOn(worker: Worker, group: Group, list: Job[], again: Job[], broke: (more: boolean) => void): Promise<Job[]> {
    const pending = [...list]
    worker.send({ kind: 'run', file: group.file, hold: Boolean(options.hold) && !run.held, tests: list.map((job) => ({ id: job.test.id, retry: job.results.length, repeat: job.repeat })) })
    for (;;) {
      const message = await worker.next()
      if (message.kind === 'begin') {
        const job = pending.find((entry) => entry.test.id === message.id)!
        worker.current = job
        live.set(message.id, job)
        job.results.push({ ...blank(job, 'passed'), workerIndex: worker.index, parallelIndex: worker.parallelIndex, startTime: message.startTime })
        await tell('testBegin', job, job.results.at(-1)!)
      } else if (message.kind === 'end') {
        const job = worker.current!
        const result = job.results.at(-1)!
        Object.assign(result, { status: message.status, duration: message.duration, errors: message.errors, annotations: message.annotations, steps: message.steps, attachments: message.attachments.map(({ body, ...rest }) => ({ ...rest, ...(body !== undefined && { body: Buffer.from(body, 'base64') }) })) })
        job.expectedStatus = message.expectedStatus
        job.annotations = message.annotations
        job.timeout = message.timeout
        const key = `${job.project.name}:${job.test.id}`
        const whole = message.status === 'passed'
        if (message.status !== 'skipped') loads.set(key, { loaded: [...new Set([...message.loaded, ...(whole ? [] : loads.get(key)?.loaded ?? [])])], whole })
        pending.splice(pending.indexOf(job), 1)
        worker.current = undefined
        const good = result.status === job.expectedStatus || result.status === 'skipped'
        const serialSuite = job.test.parent.chain().find((suite) => suite.mode === 'serial')
        if (!good) {
          const retry = job.results.length <= job.retries
          if (serialSuite) {
            // A serial group stands or falls together.
            const family = group.jobs.filter((entry) => entry.test.parent.chain().includes(serialSuite))
            for (const entry of family) { const at = pending.indexOf(entry); if (at >= 0) { pending.splice(at, 1); entry.results.push({ ...blank(entry, 'skipped'), retry: entry.results.length }) } }
            if (retry) again.push(...family)
            else for (const entry of family) if (entry !== job && !entry.results.some((past) => past.status !== 'skipped')) await tell('testEnd', entry, entry.results.at(-1)!)
          } else if (retry) again.push(job)
          if (!retry && ++failures === config.maxFailures) stop('limit')
          broke(pending.length > 0)
        }
        await tell('testEnd', job, result)
      } else if (message.kind === 'held') {
        // The process stays behind with the page open. This run carries on without it.
        workers.delete(worker)
        worker.release()
        run.held = { title: list.find((job) => !pending.includes(job))?.test.title ?? '', session: message.session }
        return pending
      } else if (message.kind === 'done') {
        if (message.broken) { workers.delete(worker); void worker.end(); worker.gone = true }
        return pending
      } else {
        // The worker could not go on: the file threw, or the process died.
        const job = worker.current ?? pending[0]
        workers.delete(worker)
        void worker.end()
        worker.gone = true
        if (!job) return pending
        if (worker.current !== job) { job.results.push({ ...blank(job, 'failed'), workerIndex: worker.index }); await tell('testBegin', job, job.results.at(-1)!) }
        const result = job.results.at(-1)!
        result.status = stopped ? 'interrupted' : 'failed'
        result.errors.push(message.error)
        worker.current = undefined
        pending.splice(pending.indexOf(job), 1)
        if (!stopped && job.results.length <= job.retries) again.push(job)
        await tell('testEnd', job, result)
        return pending
      }
    }
  }

  let timer: NodeJS.Timeout | undefined
  if (config.globalTimeout) timer = setTimeout(() => { errors.push({ message: `Timed out waiting ${config.globalTimeout / 1000}s for the test suite to run` }); stop('signal') }, config.globalTimeout)
  try {
    if (errors.length) throw new Stop()
    for (const directory of new Set(config.projects.filter((project) => chosen.has(project)).map((project) => project.outputDir))) if (existsSync(directory) && !options.lastFailed) for (const name of readdirSync(directory)) if (name !== '.last-run.json' && name !== loadsFile) rmSync(join(directory, name), { recursive: true, force: true })
    if (groups.length) {
      await servers.start(config.webServers)
      for (const path of config.globalSetup) { const fn = await callModule(path); const after = await fn(publicConfig(config)); if (typeof after === 'function') teardowns.push(after) }
    }
    const waves = order([...chosen], config)
    const failed = new Set<string>()
    for (const wave of waves) {
      const ready = groups.filter((group) => wave.includes(config.projects[group.project]!))
      const blocked = ready.filter((group) => config.projects[group.project]!.dependencies.some((name) => failed.has(name)))
      for (const group of blocked) for (const job of group.jobs) { job.results.push(blank(job, 'skipped')); await tell('testEnd', job, job.results[0]!) }
      await runSome(ready.filter((group) => !blocked.includes(group)))
      for (const project of wave) if (jobs.some((job) => job.project === project && outcome(job) === 'unexpected') || blocked.some((group) => config.projects[group.project] === project)) failed.add(project.name)
    }
  } catch (error) { if (!(error instanceof Stop)) errors.push({ message: (error as Error).message, stack: (error as Error).stack }) } finally {
    clearTimeout(timer)
    await Promise.all([...workers].map((worker) => worker.end()))
    for (const after of teardowns.reverse()) try { await after() } catch (error) { errors.push({ message: (error as Error).message, stack: (error as Error).stack }) }
    if (groups.length && !errors.some((error) => error.message.includes('webServer'))) for (const path of config.globalTeardown) try { await (await callModule(path))(publicConfig(config)) } catch (error) { errors.push({ message: (error as Error).message, stack: (error as Error).stack }) }
    await servers.stop()
  }
  run.duration = performance.now() - clock
  if (!jobs.length && !errors.length && !options.passWithNoTests && !changed && !listed && !unlisted) errors.push({ message: 'Error: No tests found' + (options.files.length ? `.\nMake sure that arguments are regular expressions matching test files.` : '') })
  const bad = jobs.filter((job) => outcome(job) === 'unexpected')
  saveLast(lastRun, bad, stopped !== undefined, jobs)
  saveLoads(dirname(lastRun), loads)
  await tell('end', run)
  if (run.held) { const at = run.held.session ? ` --session ${run.held.session}` : ''; process.stdout.write(`\n  "${run.held.title}" is still open where it failed. Go on from there: bonker look${at}, bonker click "..."${at}, bonker close${at}\n`) }
  return stopped === 'signal' ? 130 : errors.length || bad.length || (config.failOnFlakyTests && jobs.some((job) => outcome(job) === 'flaky')) ? 1 : 0
}

/** The lock of a test that runs while nothing else does. */
const exclusive = '-exclusive-'
const covers = (test: TestCase, line: number) => test.location.line === line || test.parent.chain().some((suite) => suite.kind === 'describe' && suite.location.line === line)
const strip = ({ files: _files, projects: _projects, grep: _grep, grepInvert: _invert, list: _list, ...rest }: Options): Overrides => rest
const publicConfig = (config: FullConfig) => ({ ...config, webServer: config.webServers[0] ?? null })
const blank = (job: Job, status: Status): Result => ({ retry: job.results.length, workerIndex: -1, parallelIndex: -1, status, duration: 0, startTime: Date.now(), errors: [], attachments: [], stdout: [], stderr: [], annotations: job.annotations, steps: [] })
const browserNames = new Set(['page', 'context', 'browser'])
const needsBrowser = ({ test }: Job) => { try { return test.type.tables.length > 0 || [test.fn, ...test.parent.chain().flatMap((suite) => suite.hooks.map((hook) => hook.fn))].some((fn) => wants(fn).some((name) => browserNames.has(name))) } catch { return true } }
/** When a new worker starts the browser. At once, when the project alone says which one. Once the file is read, when a group in it does. */
function browserFor(group: Group): 'now' | 'read' | undefined {
  const [job] = group.jobs
  if (!needsBrowser(job!)) return
  const named = [...job!.test.type.tables, ...job!.test.parent.chain().flatMap((suite) => suite.use)].flatMap((table) => Object.keys(table))
  return named.some((name) => name === 'browser' || browserOptions.has(name)) ? 'read' : 'now'
}
/** Tests that need a different browser setup can't share a worker. Options of a page, such as its size or its login, need none. */
function hashOf(group: Group): string {
  const { test } = group.jobs[0]!
  const uses = test.parent.chain().flatMap((suite) => suite.use)
  // Repeats of a test start from nothing too.
  const chosen: FixtureTable = Object.assign({}, ...uses)
  return JSON.stringify([group.project, group.jobs[0]!.repeat, test.type.ofWorker(chosen).sort().map((name) => [name, chosen[name]])], (_, value) => (typeof value === 'function' ? String(value) : value))
}
/** Projects in the order their dependencies allow, the independent ones together. */
function order(projects: FullProject[], config: FullConfig): FullProject[][] {
  const waves: FullProject[][] = []
  const teardown = new Set(config.projects.map((project) => project.teardown).filter(Boolean))
  let left = projects.filter((project) => !teardown.has(project.name))
  const done = new Set<string>()
  while (left.length) {
    const wave = left.filter((project) => project.dependencies.every((name) => done.has(name) || !projects.some((other) => other.name === name)))
    if (!wave.length) throw new Error('Project dependencies go in a circle.')
    waves.push(wave)
    for (const project of wave) done.add(project.name)
    left = left.filter((project) => !wave.includes(project))
  }
  const after = projects.filter((project) => teardown.has(project.name))
  if (after.length) waves.push(after)
  return waves
}
function readTimes(path: string): Record<string, number> { try { return JSON.parse(readFileSync(path, 'utf8')).times ?? {} } catch { return {} } }
function readLast(path: string): Set<string> | undefined { try { return new Set(JSON.parse(readFileSync(path, 'utf8')).failedTests) } catch { return undefined } }
function saveLast(path: string, bad: Job[], interrupted: boolean, jobs: Job[]) {
  const times = readTimes(path)
  for (const job of jobs) { const last = job.results.at(-1); if (last && last.status !== 'interrupted') times[`${job.project.name}:${job.test.id}`] = Math.round(last.duration) }
  try { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, JSON.stringify({ status: bad.length ? 'failed' : interrupted ? 'interrupted' : 'passed', failedTests: bad.map((job) => `${job.project.name}:${job.test.id}`), times }, null, 1)) } catch { /* the next run just can't repeat the failures */ }
}

/** Where the workers of this run keep what is temporary. A worker that may outlive the run has a folder of its own. */
let workersFolder: string | undefined
const runFolder = () => (workersFolder ??= scratch('workers'))

class Worker {
  hash = ''
  gone = false
  current?: Job
  onOutput: (stream: 'stdout' | 'stderr', text: string) => void = () => {}
  private readonly child: ChildProcess
  private readonly inbox: FromWorker[] = []
  private waiting?: (message: FromWorker) => void
  private ended = false
  private readonly browsers = new Set<number>()
  private readonly exited: Promise<void>
  constructor(readonly index: number, readonly parallelIndex: number, readonly project: number, detached = false) {
    this.child = fork(fileURLToPath(new URL('./worker.js', import.meta.url)), [], {
      env: { ...process.env, PLAYWRIGHT_TEST: '1', TEST_WORKER_INDEX: String(index), TEST_PARALLEL_INDEX: String(parallelIndex), ...(!detached && { BONKER_SCRATCH: runFolder() }), FORCE_COLOR: process.env.FORCE_COLOR ?? '0' }, detached, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], execArgv: ['--enable-source-maps', ...process.execArgv.filter((arg) => !arg.startsWith('--inspect'))],
    })
    this.child.stdout!.on('data', (data) => this.onOutput('stdout', String(data)))
    this.child.stderr!.on('data', (data) => this.onOutput('stderr', String(data)))
    this.child.on('message', (message: FromWorker | BrowserNews) => { if (message.kind === 'browser') this.browsers[message.alive ? 'add' : 'delete'](message.pid); else this.deliver(message) })
    this.child.on('error', () => {})
    this.exited = new Promise((done) => this.child.once('exit', (code, signal) => {
      this.gone = true
      // A browser whose worker was killed ends by itself, and a slow one writes to its folder for seconds until then.
      if (signal) for (const pid of this.browsers) endGroup(pid)
      if (!this.ended) this.deliver({ kind: 'fatal', error: { message: `Error: worker process exited unexpectedly (code=${code}, signal=${signal})` } })
      done()
    }))
  }
  private deliver(message: FromWorker) { if (this.waiting) { const next = this.waiting; this.waiting = undefined; next(message) } else this.inbox.push(message) }
  next(): Promise<FromWorker> { const message = this.inbox.shift(); return message ? Promise.resolve(message) : new Promise((done) => { this.waiting = done }) }
  send(message: ToWorker) { if (this.child.connected) this.child.send(message, () => {}) }
  /** Lets go of the process without ending it. */
  private released = false
  release() { this.released = this.gone = this.ended = true; this.child.disconnect(); this.child.stdout!.destroy(); this.child.stderr!.destroy(); this.child.unref() }
  /** Ends mid-test. The browser goes with the process. */
  stop(now: boolean) { if (now) { this.child.kill('SIGTERM'); setTimeout(() => this.child.kill('SIGKILL'), 1500).unref() } }
  async end() {
    this.ended = true
    if (this.released) return
    if (this.child.exitCode !== null || this.child.signalCode) return
    this.send({ kind: 'end' })
    const limit = setTimeout(() => this.child.kill('SIGKILL'), 12_000)
    await this.exited
    clearTimeout(limit)
  }
}
