import { existsSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import table from '../api/missing.json'
import { useTsconfig } from './loader.ts'
import type { FixtureTable } from './suite.ts'

type Match = string | RegExp | (string | RegExp)[]
export type ExpectConfig = { /** @internal */ ignoreSnapshots?: boolean; timeout?: number; toPass?: { timeout?: number; intervals?: number[] }; poll?: { timeout?: number; intervals?: number[] }; toHaveScreenshot?: Record<string, unknown>; toMatchSnapshot?: Record<string, unknown> }
export type WebServer = { command: string; url?: string; port?: number; cwd?: string; env?: Record<string, string | undefined>; reuseExistingServer?: boolean; timeout?: number; stdout?: 'pipe' | 'ignore'; stderr?: 'pipe' | 'ignore'; ignoreHTTPSErrors?: boolean; name?: string; /** Up once it has printed this. A named group becomes an environment variable. */ wait?: { stdout?: RegExp; stderr?: RegExp }; gracefulShutdown?: { signal: 'SIGINT' | 'SIGTERM'; timeout: number } }
export type ProjectConfig = {
  name?: string; testDir?: string; testMatch?: Match; testIgnore?: Match; use?: FixtureTable; timeout?: number; retries?: number; repeatEach?: number; fullyParallel?: boolean; workers?: number; grep?: RegExp | RegExp[]; grepInvert?: RegExp | RegExp[]
  outputDir?: string; snapshotDir?: string; snapshotPathTemplate?: string; expect?: ExpectConfig; dependencies?: string[]; teardown?: string; metadata?: unknown; ignoreSnapshots?: boolean; default?: boolean
}
export type Config = Omit<ProjectConfig, 'dependencies' | 'teardown' | 'workers' | 'name' | 'default'> & {
  name?: string; projects?: ProjectConfig[]; workers?: number | string; reporter?: string | (string | [string, any?])[]; webServer?: WebServer | WebServer[]; globalSetup?: string | string[]; globalTeardown?: string | string[]; globalTimeout?: number
  tsconfig?: string; forbidOnly?: boolean; maxFailures?: number; quiet?: boolean; updateSnapshots?: 'all' | 'changed' | 'missing' | 'none'; failOnFlakyTests?: boolean; shard?: { current: number; total: number } | null
  /** When a failed test gets its retry: at once, after everything else, or after everything else and alone. */
  retryStrategy?: 'immediate' | 'deferred' | 'isolated'
  preserveOutput?: 'always' | 'never' | 'failures-only'
}
export type FullProject = Required<Pick<ProjectConfig, 'name' | 'testDir' | 'use' | 'timeout' | 'retries' | 'repeatEach' | 'outputDir' | 'snapshotDir' | 'dependencies'>> & Pick<ProjectConfig, 'testMatch' | 'testIgnore' | 'grep' | 'grepInvert' | 'expect' | 'snapshotPathTemplate' | 'fullyParallel' | 'teardown' | 'metadata' | 'workers'> & { default: boolean }
export type FullConfig = {
  configFile?: string; rootDir: string; projects: FullProject[]; workers: number; reporter: [string, any?][]; webServers: WebServer[]; globalSetup: string[]; globalTeardown: string[]; globalTimeout: number; forbidOnly: boolean; fullyParallel: boolean
  maxFailures: number; quiet: boolean; updateSnapshots: string; failOnFlakyTests: boolean; shard: { current: number; total: number } | null; version: string
  retryStrategy: 'immediate' | 'deferred' | 'isolated'; preserveOutput: 'always' | 'never' | 'failures-only'
}
export type Overrides = { addReporter?: string; globalTimeout?: number; ignoreSnapshots?: boolean; failOnFlakyTests?: boolean; tsconfig?: string; workers?: string; retries?: number; repeatEach?: number; timeout?: number; reporter?: string; maxFailures?: number; updateSnapshots?: string; shard?: string; outputDir?: string; quiet?: boolean; fullyParallel?: boolean; forbidOnly?: boolean; browser?: string; headed?: boolean; trace?: string }

const list = <T>(value: T | T[] | undefined): T[] => (value === undefined || value === null ? [] : Array.isArray(value) ? value : [value])
export function defineConfig(...configs: Config[]): Config {
  let out: Config = {}
  for (const next of configs) {
    const servers = [...list(out.webServer), ...list(next.webServer)]
    out = { ...out, ...next, use: { ...out.use, ...next.use }, expect: { ...out.expect, ...next.expect }, ...(servers.length && { webServer: Array.isArray(next.webServer) || servers.length > 1 ? servers : servers[0] }) }
  }
  return out
}
export function findConfig(folder: string, given?: string): string | undefined {
  if (given) { const path = resolve(folder, given); if (!existsSync(path)) throw new Error(`${path} does not exist`); return path }
  for (const name of ['bonker.config', 'playwright.config']) for (const extension of ['.ts', '.js', '.mts', '.mjs', '.cts', '.cjs']) { const path = join(folder, name + extension); if (existsSync(path)) return path }
}
/** The settings in a config that nothing reads, one line for each, so nobody waits for an effect. */
export function unread(raw: Config): string[] {
  const asks = (value: unknown) => value !== undefined && value !== null && value !== false
  const lacks = (bag: object, type: 'TestConfig' | 'TestProject') => table[type].properties.filter((name) => asks((bag as Record<string, unknown>)[name]))
  const names = new Set([...lacks(raw, 'TestConfig'), ...list(raw.projects).flatMap((project) => lacks(project, 'TestProject'))])
  return [...names].map((name) => `The config sets ${name}, which Bonker does not have yet, so it changes nothing.`)
}
const readers: Record<string, [string, any?]> = {}
export async function loadConfig(file: string | undefined, folder: string, overrides: Overrides): Promise<FullConfig> {
  let raw: Config = {}
  if (overrides.tsconfig) useTsconfig(resolve(folder, overrides.tsconfig))
  if (file) { const loaded = await import(pathToFileURL(file).href); raw = loaded.default?.default ?? loaded.default ?? {} }
  // The worker processes read the same file, and once is enough.
  if (!process.send) for (const line of unread(raw)) process.stderr.write(`${line}\n`)
  const root = file ? dirname(file) : folder
  const at = (path: string | undefined, from: string) => (path === undefined ? undefined : isAbsolute(path) ? path : resolve(from, path))
  if (raw.tsconfig && !overrides.tsconfig) useTsconfig(at(raw.tsconfig, root)!)
  const testDir = at(raw.testDir, root) ?? root
  const outputDir = at(overrides.outputDir, folder) ?? at(raw.outputDir, root) ?? join(root, 'test-results')
  let projects: ProjectConfig[] = raw.projects?.length ? raw.projects : [{ name: '' }]
  if (overrides.browser) {
    const known = ['chromium', 'firefox', 'webkit']
    const names = overrides.browser === 'all' ? known : overrides.browser.split(',')
    const unknown = names.find((name) => !known.includes(name))
    if (unknown !== undefined) throw new Error(`Unsupported browser "${unknown}", must be one of "all", "chromium", "firefox" or "webkit"`)
    projects = names.map((name) => ({ name, use: { defaultBrowserType: name, browserName: name as 'chromium' } }))
  }
  const full = projects.map((project): FullProject => {
    const dir = at(project.testDir, root) ?? testDir
    return {
      name: project.name ?? '', testDir: dir, testMatch: project.testMatch ?? raw.testMatch, testIgnore: project.testIgnore ?? raw.testIgnore, use: { ...raw.use, ...project.use, ...(overrides.headed && { headless: false }), ...(overrides.trace && { trace: overrides.trace }) }, timeout: overrides.timeout ?? project.timeout ?? raw.timeout ?? 30_000,
      retries: overrides.retries ?? project.retries ?? raw.retries ?? 0, repeatEach: overrides.repeatEach ?? project.repeatEach ?? raw.repeatEach ?? 1, outputDir: at(overrides.outputDir, folder) ?? at(project.outputDir, root) ?? outputDir, snapshotDir: at(project.snapshotDir, root) ?? at(raw.snapshotDir, root) ?? dir,
      snapshotPathTemplate: project.snapshotPathTemplate ?? raw.snapshotPathTemplate, dependencies: project.dependencies ?? [], teardown: project.teardown, grep: project.grep ?? raw.grep, grepInvert: project.grepInvert ?? raw.grepInvert, expect: { ...raw.expect, ...project.expect, ...((overrides.ignoreSnapshots ?? project.ignoreSnapshots ?? raw.ignoreSnapshots) && { ignoreSnapshots: true }) },
      fullyParallel: overrides.fullyParallel ?? project.fullyParallel ?? raw.fullyParallel, metadata: project.metadata, workers: project.workers, default: project.default ?? true,
    }
  })
  const cores = availableParallelism()
  const count = (value: number | string | undefined) => (value === undefined ? Math.max(1, Math.floor(cores / 2)) : String(value).endsWith('%') ? Math.max(1, Math.floor((cores * parseFloat(String(value))) / 100)) : Math.max(1, Number(value)))
  const shard = overrides.shard ? { current: Number(overrides.shard.split('/')[0]), total: Number(overrides.shard.split('/')[1]) } : raw.shard ?? null
  const reporter = overrides.reporter ? overrides.reporter.split(',').map((name): [string, any?] => [name, reporterOptions(raw.reporter, name)]) : list(raw.reporter as any).map((entry: any): [string, any?] => (Array.isArray(entry) ? (entry as [string, any?]) : [entry]))
  if (!reporter.length) reporter.push([process.env.CI ? 'dot' : 'list'])
  for (const name of overrides.addReporter?.split(',') ?? []) if (!reporter.some(([known]) => known === name)) reporter.push([name, reporterOptions(raw.reporter, name)])
  return {
    configFile: file, rootDir: testDir, projects: full, workers: count(overrides.workers ?? raw.workers), reporter, webServers: list(raw.webServer).map((server) => ({ ...server, cwd: at(server.cwd, root) ?? root })),
    globalSetup: list(raw.globalSetup).map((path) => at(path, root)!), globalTeardown: list(raw.globalTeardown).map((path) => at(path, root)!), globalTimeout: overrides.globalTimeout ?? raw.globalTimeout ?? 0, forbidOnly: overrides.forbidOnly ?? raw.forbidOnly ?? false, fullyParallel: overrides.fullyParallel ?? raw.fullyParallel ?? false,
    retryStrategy: raw.retryStrategy ?? 'immediate', preserveOutput: raw.preserveOutput ?? 'always',
    maxFailures: overrides.maxFailures ?? raw.maxFailures ?? 0, quiet: overrides.quiet ?? raw.quiet ?? false, updateSnapshots: overrides.updateSnapshots ?? raw.updateSnapshots ?? (process.env.CI ? 'none' : 'missing'), failOnFlakyTests: overrides.failOnFlakyTests ?? raw.failOnFlakyTests ?? false, shard, version: BONKER_VERSION,
  }
}
const reporterOptions = (raw: Config['reporter'], name: string) => { for (const entry of list(raw as any) as any[]) if (Array.isArray(entry) && entry[0] === name) return entry[1]; return readers[name]?.[1] }
