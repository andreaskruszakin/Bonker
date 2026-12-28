import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { FullConfig } from './config.ts'
import type { TestError } from './info.ts'
import { outcome, type Job, type Options, type Result, type Run } from './run.ts'
import { Suite } from './suite.ts'

export type Reporter = {
  begin?(run: Run): void | Promise<void>
  testBegin?(job: Job, result: Result): void | Promise<void>
  testEnd?(job: Job, result: Result): void | Promise<void>
  output?(stream: 'stdout' | 'stderr', text: string, job?: Job): void | Promise<void>
  end?(run: Run): void | Promise<void>
}
const colored = process.stdout.isTTY && !process.env.NO_COLOR
const paint = (code: number) => (text: string) => (colored ? `\x1b[${code}m${text}\x1b[0m` : text)
const red = paint(31)
const green = paint(32)
const yellow = paint(33)
const dim = paint(2)
const time = (ms: number) => (ms < 1000 ? `${Math.round(ms)}ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)}s` : `${(ms / 60_000).toFixed(1)}m`)
const isGood = (job: Job, result: Result) => result.status === job.expectedStatus || result.status === 'skipped'
/** Names the file from the folder the command ran in, so the line can be opened or given back to `bonker test`. */
const nameOf = (job: Job, folder: string) => `${job.project.name ? `[${job.project.name}] › ` : ''}${relative(folder, job.test.location.file)}:${job.test.location.line}:${job.test.location.column} › ${job.test.titlePath().slice(1).join(' › ')}`
const indent = (text: string, by = 4) => text.split('\n').map((line) => (line ? ' '.repeat(by) + line : line)).join('\n')
const errorText = (error: TestError, folder: string) => {
  const trace = (error.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line)).slice(0, 6).map((line) => line.replace(`${pathToFileURL(folder).href}/`, '').replace('file://', '').replace(`${folder}${sep}`, ''))
  return [error.message, error.snippet, trace.join('\n')].filter(Boolean).join('\n\n')
}
/** What went wrong in a test, without the lengths of time and the names that differ per browser. */
const samenessOf = (job: Job) => JSON.stringify([job.test.id, job.results.map(({ errors, status }) => [status, errors.map(({ message, location }) => [message.replace(/\d+(\.\d+)? ?m?s\b/g, 'N'), location?.line])])])
/** `like` is the number of a failure that reads the same, in another browser. */
function failureText(job: Job, folder: string, like?: number): string {
  const parts = [`${red(`${nameOf(job, folder)}`)}`]
  if (like) parts.push(`Fails the same way as ${like}.`)
  for (const result of job.results.filter((entry) => !isGood(job, entry))) {
    if (result.retry && !like) parts.push(dim(`Retry #${result.retry}`))
    if (!like) {
      if (!result.errors.length) parts.push(result.status === 'passed' ? 'Expected to fail, but passed.' : `Test ${result.status}.`)
      for (const error of result.errors) parts.push(errorText(error, folder))
    }
    const context = result.attachments.find((entry) => entry.name === 'error-context.md')
    if (context?.path) parts.push(`Page, console and requests at the moment it failed: ${relative(folder, context.path)}`)
    for (const entry of result.attachments) if (entry !== context && entry.path) parts.push(`${entry.name}: ${relative(folder, entry.path)}`)
  }
  return parts.map((part) => indent(part)).join('\n\n')
}
export function summary({ jobs, errors, duration, folder }: Run, withFailures = true): string {
  const count = { expected: 0, unexpected: 0, flaky: 0, skipped: 0 }
  let interrupted = 0
  for (const job of jobs) { if (job.results.length && job.results.every((result) => result.status === 'interrupted')) { interrupted++; continue } count[outcome(job)]++ }
  const lines: string[] = []
  const bad = jobs.filter((job) => outcome(job) === 'unexpected')
  const flaky = jobs.filter((job) => outcome(job) === 'flaky')
  const told = new Map<string, number>()
  if (withFailures) for (const [index, job] of [...bad, ...flaky].entries()) {
    const same = samenessOf(job)
    lines.push(`  ${index + 1}) ${failureText(job, folder, told.get(same)).trimStart()}`, '')
    if (!told.has(same)) told.set(same, index + 1)
  }
  for (const error of errors) lines.push(red(error.stack ?? error.message), '')
  if (bad.length) lines.push(red(`  ${bad.length} failed`), ...bad.map((job) => `    ${nameOf(job, folder)}`))
  if (interrupted) lines.push(yellow(`  ${interrupted} interrupted`))
  if (flaky.length) lines.push(yellow(`  ${flaky.length} flaky`), ...flaky.map((job) => `    ${nameOf(job, folder)}`))
  if (count.skipped) lines.push(yellow(`  ${count.skipped} skipped`))
  if (count.expected) lines.push(green(`  ${count.expected} passed`) + dim(` (${time(duration)})`))
  return lines.join('\n')
}
const greeting = ({ jobs, workers }: Run) => `\nRunning ${jobs.length} test${jobs.length === 1 ? '' : 's'} using ${workers} worker${workers === 1 ? '' : 's'}\n\n`

function listReporter(): Reporter {
  let run: Run
  let index = 0
  return {
    begin(next) { run = next; if (run.jobs.length) process.stdout.write(greeting(run)) },
    testEnd(job, result) {
      const mark = result.status === 'skipped' ? yellow('-') : isGood(job, result) ? green('✓') : red('✘')
      process.stdout.write(`  ${mark}  ${String(++index).padStart(String(run.jobs.length).length)} ${nameOf(job, run.folder)}${result.retry ? yellow(` (retry #${result.retry})`) : ''}${result.status === 'skipped' ? '' : dim(` (${time(result.duration)})`)}\n`)
    },
    output(stream, text) { process[stream].write(text) },
    end(done) { process.stdout.write(`\n${summary(done)}\n`) },
  }
}
function lineReporter(): Reporter {
  let run: Run
  let index = 0
  return {
    begin(next) { run = next; if (run.jobs.length) process.stdout.write(greeting(run)) },
    testEnd(job, result) {
      index++
      if (process.stdout.isTTY) process.stdout.write(`\x1b[1A\x1b[2K[${index}/${run.jobs.length}] ${nameOf(job, run.folder)}\n`)
      if (!isGood(job, result) && job.results.length > job.retries) process.stdout.write(`${failureText(job, run.folder)}\n\n`)
    },
    output(stream, text) { process[stream].write(text) },
    end(done) { process.stdout.write(`${summary(done, false)}\n`) },
  }
}
function dotReporter(): Reporter {
  let index = 0
  return {
    begin(run) { if (run.jobs.length) process.stdout.write(greeting(run)) },
    testEnd(job, result) { process.stdout.write(result.status === 'skipped' ? yellow('°') : isGood(job, result) ? (result.retry ? yellow('±') : green('·')) : job.results.length <= job.retries ? yellow('×') : red(result.status === 'timedOut' ? 'T' : 'F')); if (++index % 80 === 0) process.stdout.write('\n') },
    output(stream, text) { process[stream].write(text) },
    end(run) { process.stdout.write(`\n${summary(run)}\n`) },
  }
}

/** The same shape Playwright's JSON reporter writes, so existing scripts read it. */
export function toJson(run: Run) {
  const { config, jobs } = run
  const at = (path: string) => relative(config.rootDir, path).split('\\').join('/')
  const place = (location: { file: string; line: number; column: number }) => ({ file: at(location.file), line: location.line, column: location.column })
  const byTest = new Map<unknown, Job[]>()
  for (const job of jobs) byTest.set(job.test, [...(byTest.get(job.test) ?? []), job])
  const files = [...new Set(jobs.map((job) => job.test.parent.chain()[0]!))]
  const suiteJson = (suite: Suite): any => {
    const specs = suite.entries.filter((entry) => !(entry instanceof Suite) && byTest.has(entry)).map((entry) => {
      const mine = byTest.get(entry)!
      const { test } = mine[0]!
      return {
        title: test.title, ok: mine.every((job) => outcome(job) !== 'unexpected'), tags: test.tags().map((tag) => tag.slice(1)), id: test.id, ...place(test.location),
        tests: mine.map((job) => ({
          timeout: job.timeout, annotations: job.annotations, expectedStatus: job.expectedStatus, projectId: job.project.name, projectName: job.project.name, status: outcome(job),
          results: job.results.map((result) => ({
            workerIndex: result.workerIndex, parallelIndex: result.parallelIndex, status: result.status, duration: result.duration, ...(result.errors[0] && { error: result.errors[0], errorLocation: result.errors[0].location }), errors: result.errors.map((error) => ({ message: error.message, location: error.location })),
            stdout: result.stdout.map((text) => ({ text })), stderr: result.stderr.map((text) => ({ text })), retry: result.retry, startTime: new Date(result.startTime).toISOString(), annotations: result.annotations, ...(result.steps.length && { steps: result.steps.filter((step) => step.category === 'test.step') }),
            attachments: result.attachments.map(({ body, ...rest }) => ({ ...rest, ...(body && { body: body.toString('base64') }) })),
          })),
        })),
      }
    })
    const suites = suite.entries.filter((entry): entry is Suite => entry instanceof Suite).map(suiteJson).filter((entry) => entry.specs.length || entry.suites?.length)
    return { title: suite.title, ...place(suite.location), specs, ...(suites.length && { suites }) }
  }
  const stats = { startTime: new Date(run.startTime).toISOString(), duration: run.duration, expected: 0, skipped: 0, unexpected: 0, flaky: 0 }
  for (const job of jobs) stats[outcome(job)]++
  return { config: { configFile: config.configFile, rootDir: config.rootDir, workers: config.workers, version: config.version, shard: config.shard, projects: config.projects.map(({ name, testDir, timeout, retries, repeatEach, outputDir }) => ({ id: name, name, testDir, timeout, retries, repeatEach, outputDir })) }, suites: files.map(suiteJson), errors: run.errors, stats }
}
const save = (path: string | undefined, text: string, run: Run) => { if (!path) { process.stdout.write(`${text}\n`); return } const full = isAbsolute(path) ? path : resolve(run.folder, path); mkdirSync(dirname(full), { recursive: true }); writeFileSync(full, text) }
const jsonReporter = (options: any): Reporter => ({ end(run) { save(process.env.PLAYWRIGHT_JSON_OUTPUT_FILE ?? process.env.PLAYWRIGHT_JSON_OUTPUT_NAME ?? options?.outputFile, JSON.stringify(toJson(run), undefined, 2), run) } })
const xml = (text: string) => text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!)
const junitReporter = (options: any): Reporter => ({
  end(run) {
    const byFile = new Map<string, Job[]>()
    for (const job of run.jobs) { const key = `${job.project.name}\0${job.file}`; byFile.set(key, [...(byFile.get(key) ?? []), job]) }
    const total = (list: Job[], kind: string) => list.filter((job) => outcome(job) === kind).length
    const seconds = (list: Job[]) => (list.reduce((sum, job) => sum + job.results.reduce((all, result) => all + result.duration, 0), 0) / 1000).toFixed(3)
    const suites = [...byFile.values()].map((list) => `<testsuite name="${xml(relative(run.config.rootDir, list[0]!.file))}" hostname="${xml(list[0]!.project.name)}" tests="${list.length}" failures="${total(list, 'unexpected')}" skipped="${total(list, 'skipped')}" time="${seconds(list)}" errors="0">\n${list.map((job) => `<testcase name="${xml(job.test.titlePath().slice(1).join(' › '))}" classname="${xml(relative(run.config.rootDir, job.file))}" time="${seconds([job])}">${outcome(job) === 'skipped' ? '<skipped></skipped>' : outcome(job) === 'unexpected' ? `<failure message="${xml(job.results.at(-1)!.errors[0]?.message.split('\n')[0] ?? 'failed')}" type="FAILURE">${xml(failureText(job, run.folder))}</failure>` : ''}</testcase>`).join('\n')}\n</testsuite>`)
    save(process.env.PLAYWRIGHT_JUNIT_OUTPUT_NAME ?? options?.outputFile, `<testsuites tests="${run.jobs.length}" failures="${total(run.jobs, 'unexpected')}" skipped="${total(run.jobs, 'skipped')}" errors="${run.errors.length}" time="${(run.duration / 1000).toFixed(3)}">\n${suites.join('\n')}\n</testsuites>`, run)
  },
})
const githubReporter = (): Reporter => ({
  end(run) {
    const safe = (text: string) => text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')
    for (const job of run.jobs.filter((entry) => outcome(entry) === 'unexpected')) for (const error of job.results.at(-1)!.errors) process.stdout.write(`::error file=${relative(run.folder, error.location?.file ?? job.file).replaceAll(sep, '/')},line=${error.location?.line ?? job.test.location.line},title=${safe(nameOf(job, run.folder))}::${safe(errorText(error, run.folder))}\n`)
  },
})
/** Reporters written for Playwright get the few calls almost all of them use. */
async function customReporter(path: string, options: any): Promise<Reporter> {
  const loaded = await import(path.startsWith('.') || isAbsolute(path) ? pathToFileURL(resolve(path)).href : path)
  const reporter = new (loaded.default?.default ?? loaded.default)(options)
  const shape = (job: Job) => ({ id: job.test.id, title: job.test.title, titlePath: () => ['', job.project.name, ...job.test.titlePath()], location: job.test.location, results: job.results, retries: job.retries, expectedStatus: job.expectedStatus, annotations: job.annotations, tags: job.test.tags(), outcome: () => outcome(job), ok: () => outcome(job) !== 'unexpected', parent: { project: () => job.project, title: job.test.parent.title } })
  return {
    begin(run) { reporter.onBegin?.(run.config, { allTests: () => run.jobs.map(shape), suites: [], title: '' }) }, testBegin(job, result) { reporter.onTestBegin?.(shape(job), result) }, testEnd(job, result) { reporter.onTestEnd?.(shape(job), { ...result, error: result.errors[0], startTime: new Date(result.startTime) }) },
    output(stream, text, job) { reporter[stream === 'stdout' ? 'onStdOut' : 'onStdErr']?.(text, job && shape(job)) }, async end(run) { await reporter.onEnd?.({ status: run.errors.length || run.jobs.some((job) => outcome(job) === 'unexpected') ? 'failed' : 'passed', startTime: new Date(run.startTime), duration: run.duration }); await reporter.onExit?.() },
  }
}
export async function makeReporters(config: FullConfig, _options: Options, _run: Run): Promise<Reporter[]> {
  const out: Reporter[] = []
  let shows = false
  let report: Reporter | undefined
  for (const [name, options] of config.reporter) {
    if (name === 'html') report = (await import('../trace/report.ts')).htmlReporter(options)
    if (name === 'list' || name === 'html') { if (!shows) out.push(listReporter()); shows = true } else if (name === 'line') { out.push(lineReporter()); shows = true } else if (name === 'dot') { out.push(dotReporter()); shows = true } else if (name === 'json') { out.push(jsonReporter(options)); if (!options?.outputFile && !process.env.PLAYWRIGHT_JSON_OUTPUT_NAME) shows = true } else if (name === 'junit') { out.push(junitReporter(options)); if (!options?.outputFile && !process.env.PLAYWRIGHT_JUNIT_OUTPUT_NAME) shows = true } else if (name === 'github') out.push(githubReporter())
    else if (name === 'null' || name === 'blob') shows = true
    else { out.push(await customReporter(name, options)); shows = true }
  }
  if (!shows) out.unshift(process.env.CI ? dotReporter() : listReporter())
  // Last, so its path is the last line on the screen.
  if (report) out.push(report)
  return out
}
