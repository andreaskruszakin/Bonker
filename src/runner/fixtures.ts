import { readFileSync } from 'node:fs'
import { chromium, firefox, webkit, request as requestType, type Browser } from '../api/browser.ts'
import { ambient } from '../api/ambient.ts'
import { TimeoutError } from '../api/util.ts'
import type { BrowserContext, ContextOptions } from '../api/context.ts'
import type { Page } from '../api/page.ts'
import { selectors } from '../api/selectors.ts'
import { onTheSide } from '../engine/alone.ts'
import { devices } from './devices.ts'
import type { TestInfoImpl } from './info.ts'
import { readFixture, type FixtureOptions, type FixtureTable, type TestTypeImpl } from './suite.ts'

type Definition = { name: string; value: unknown; scope: 'test' | 'worker'; auto: boolean; option: boolean; deps: string[]; before?: Definition }
export type Pool = Map<string, Definition>

const named = new WeakMap<Function, string[]>()
/** The fixtures a function asks for, read from the braces of its first argument. */
export function wants(fn: Function): string[] {
  const known = named.get(fn)
  if (known) return known
  const text = Function.prototype.toString.call(fn)
  let names: string[] = []
  const open = text.indexOf('(')
  const bare = /^(?:async\s+)?(?:function\b[^(]*|[\w$]+\s*)?\(\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*\{/.exec(text)
  if (bare && open >= 0) {
    let depth = 0
    let part = ''
    const parts: string[] = []
    for (let i = bare[0].length; i < text.length; i++) {
      const char = text[i]!
      if (char === '/' && text[i + 1] === '*') { i = text.indexOf('*/', i) + 1; continue }
      if (char === '/' && text[i + 1] === '/') { i = text.indexOf('\n', i); continue }
      if ('{[('.includes(char)) depth++
      if ('}])'.includes(char) && depth-- === 0) break
      if (char === ',' && !depth) { parts.push(part); part = '' } else part += char
    }
    parts.push(part)
    names = parts.map((entry) => entry.split(/[:=]/)[0]!.trim()).filter(Boolean)
    const rest = names.find((name) => name.startsWith('...'))
    if (rest) throw new Error(`Rest property "${rest}" is not supported. List all used fixtures explicitly, separated by comma.`)
  }
  named.set(fn, names)
  return names
}

const contextKeys = ['acceptDownloads', 'bypassCSP', 'colorScheme', 'contrast', 'deviceScaleFactor', 'extraHTTPHeaders', 'forcedColors', 'geolocation', 'hasTouch', 'httpCredentials', 'ignoreHTTPSErrors', 'isMobile', 'javaScriptEnabled', 'locale', 'offline', 'permissions', 'proxy', 'reducedMotion', 'screen', 'serviceWorkers', 'storageState', 'timezoneId', 'userAgent', 'viewport', 'clientCertificates', 'recordHar', 'strictSelectors', 'locateOnlyVisible', 'waitForAnimations'] as const
const contextDefaults: ContextOptions = { acceptDownloads: true, bypassCSP: false, colorScheme: 'light', contrast: 'no-preference', forcedColors: 'none', hasTouch: false, ignoreHTTPSErrors: false, isMobile: false, javaScriptEnabled: true, locale: 'en-US', offline: false, reducedMotion: 'no-preference', serviceWorkers: 'allow', viewport: { width: 1280, height: 720 } }
export { selectors }
export const errors = { TimeoutError }
export const playwright = { chromium, webkit, firefox, request: requestType, devices, selectors, errors }

type Ready = { context: BrowserContext; page: Page }
type Prepared = { key: string; ready: Promise<Ready | undefined> }
/** A page opened ahead of time, so the next test starts on it at once. */
let spare: Prepared | undefined
/** The context of the test before, on its way to the next one or the one after that. */
let renewed: Prepared | undefined
/** Whether one context goes from test to test. Otherwise two take turns, so one is made ready while a test runs in the
 *  other. The second one has to start cold: its process compiles the site's scripts once more, which takes longer than
 *  it saves in a worker with few tests. Firefox has one in any case, because the next test waits there until the last
 *  one's page is closed. */
const single = (browser: Browser) => !uncleared && !clearsSlowly() && (few || browser.browserType().name() === 'firefox')
let few = false
/** Set once a test left the only context in a state that can't be cleared. */
let uncleared = false
/** Tells a worker about how many tests it will run. */
export function expectTests(share: number) { few = share < 12 }
/** The first time a whole Chrome on Windows empties its cache, it takes up to two seconds. With two contexts that happens
 *  while a test runs in the other one. */
const clearsSlowly = () => process.platform === 'win32' && Boolean(ambient.launchOptions?.channel || ambient.launchOptions?.headless === false)
/** What a page has to be opened with, down to the text of a saved login, which another test may have written since.
 *  Nothing for a page that can't be opened before its test. */
function keyOf(options: ContextOptions): string | undefined {
  if (options.recordVideo || options.recordHar) return
  try { return JSON.stringify([options, typeof options.storageState === 'string' ? readFileSync(options.storageState, 'utf8') : ''], (_, value) => (value === undefined ? '__undefined' : value)) } catch { return }
}
const drop = (prepared?: Prepared) => { if (prepared) onTheSide(prepared.ready.then((ready) => ready?.context.close())).catch(() => {}) }
export function dropSpare() { drop(spare); drop(renewed); spare = renewed = undefined }
async function takeSpare(browser: Browser, key: string | undefined): Promise<Ready | undefined> {
  const ready = spare?.key === key && key !== undefined ? await spare!.ready.catch(() => undefined) : (drop(spare), undefined)
  spare = undefined
  if (!ready || !browser.isConnected()) return
  if (await ready.context._untouched().catch(() => false)) return ready
  onTheSide(ready.context.close()).catch(() => {})
}

const videoMode = (video: any): string => (typeof video === 'string' ? video : video?.mode ?? 'off')
type Uses = (value?: any) => Promise<void>
const builtIn: Record<string, [unknown, FixtureOptions]> = {
  playwright: [async (_: any, use: Uses) => use(playwright), { scope: 'worker' }],
  defaultBrowserType: ['chromium', { scope: 'worker', option: true }],
  browserName: [async ({ defaultBrowserType }: any, use: Uses) => use(defaultBrowserType), { scope: 'worker', option: true, deps: ['defaultBrowserType'] }],
  launchOptions: [{}, { scope: 'worker', option: true }],
  headless: [async ({ launchOptions }: any, use: Uses) => use(launchOptions.headless ?? true), { scope: 'worker', option: true, deps: ['launchOptions'] }],
  channel: [async ({ launchOptions }: any, use: Uses) => use(launchOptions.channel), { scope: 'worker', option: true, deps: ['launchOptions'] }],
  connectOptions: [undefined, { scope: 'worker', option: true }],
  screenshot: ['off', { scope: 'worker', option: true }], video: ['off', { scope: 'worker', option: true }], trace: ['off', { scope: 'worker', option: true }],
  _launch: [async ({ launchOptions, headless, channel }: any, use: Uses) => { ambient.launchOptions = { ...launchOptions, headless, channel }; await use(ambient.launchOptions); ambient.launchOptions = undefined }, { scope: 'worker', auto: true, deps: ['launchOptions', 'headless', 'channel'] }],
  browser: [async ({ browserName, connectOptions, isolation }: any, use: Uses) => {
    const type = { chromium, webkit, firefox }[browserName as string]
    if (!type) throw new Error(`Unexpected browserName "${browserName}", must be one of "chromium", "firefox" or "webkit"`)
    const browser = await (connectOptions ? type.connect(connectOptions) : type._start(isolation !== 'strict'))
    await use(browser)
    dropSpare()
    await browser.close()
  }, { scope: 'worker', deps: ['browserName', 'connectOptions', 'isolation', '_launch'] }],
  actionTimeout: [0, { option: true }], navigationTimeout: [0, { option: true }], testIdAttribute: ['data-testid', { option: true }],
  baseURL: [async (_: any, use: Uses) => use(process.env.PLAYWRIGHT_TEST_BASE_URL), { option: true }],
  contextOptions: [{}, { option: true }],
  ...Object.fromEntries(contextKeys.map((key) => [key, [async ({ contextOptions }: any, use: Uses) => use(contextOptions[key] === undefined ? contextDefaults[key as keyof ContextOptions] : contextOptions[key]), { option: true, deps: ['contextOptions'] }]])),
  _options: [async (given: any, use: Uses, info: TestInfoImpl) => {
    const options: any = { ...given.contextOptions }
    for (const key of [...contextKeys, 'baseURL'] as const) if (given[key] !== undefined) options[key] = given[key]
    selectors.setTestIdAttribute(given.testIdAttribute)
    ambient.contextOptions = options
    ambient.opened = (context) => { context.setDefaultTimeout(given.actionTimeout || 0); context.setDefaultNavigationTimeout(given.navigationTimeout || given.actionTimeout || 0); context._reportError = (error) => { info._softErrors.push(error) } }
    await use(options)
    ambient.contextOptions = ambient.opened = undefined
  }, { auto: true, deps: [...contextKeys, 'contextOptions', 'baseURL', 'actionTimeout', 'navigationTimeout', 'testIdAttribute'] }],
  /** `strict` gives every test a context the browser has just made. Otherwise a test may get the one before it, cleared. */
  isolation: ['auto', { scope: 'worker', option: true }],
  _pair: [async ({ browser, video, isolation, _options }: { browser: Browser; video: any; isolation: string; _options: ContextOptions }, use: Uses, info: TestInfoImpl) => {
    const mode = videoMode(video)
    const record = mode === 'on' || mode === 'retain-on-failure' || (mode === 'on-first-retry' && info.retry === 1)
    // The next test's page is no part of this one's trace.
    const quietly = <T>(work: () => Promise<T>) => (info._trace ? info._trace.quietly(work) : work())
    if (record) {
      const context = await browser.newContext({ recordVideo: { dir: info.outputPath('video'), size: video?.size } })
      await use({ context })
      const videos = context.pages().map((page) => page.video())
      await context.close()
      if (mode !== 'retain-on-failure' || info.status !== info.expectedStatus) for (const item of videos) { const path = await item?.path().catch(() => undefined); if (path) info.attachments.push({ name: 'video', path, contentType: 'video/webm' }) }
      return
    }
    const key = keyOf(_options)
    const alone = single(browser) && isolation !== 'strict'
    const passed = alone && renewed?.key === key
    if (alone) { drop(spare); spare = renewed; renewed = undefined }
    const ready = await takeSpare(browser, key)
    if (passed && !ready) uncleared = true
    const context = ready ? browser._claim(ready.context) : await browser.newContext()
    if (key !== undefined && !(alone && !uncleared)) {
      const fresh = () => onTheSide(quietly(() => browser._spare(_options).then(async (next) => ({ context: next, page: await next.newPage() }))))
      const before = renewed
      renewed = undefined
      if (before?.key !== key) drop(before)
      spare = { key, ready: before?.key === key ? before.ready.then((found) => found ?? fresh()) : fresh() }
      spare.ready.catch(() => {})
    }
    if (ready) context._hold(ready.page)
    await use({ context })
    // A recording is written as the context closes, so whoever reads it next has to find it whole.
    if (context._recorders.size) return context.close()
    if (key === undefined || isolation === 'strict') { onTheSide(context.close()).catch(() => {}); return }
    renewed = { key, ready: onTheSide(quietly(() => context._renew())) }
    renewed.ready.catch(() => {})
    // Firefox closes a page in the very process that hands out the input, and a drag in the next test would stop for up
    // to 300 ms in the middle.
    if (browser.browserType().name() === 'firefox') await renewed.ready.catch(() => {})
  }, { deps: ['browser', 'video', 'isolation', '_options'] }],
  context: [async ({ _pair }: any, use: Uses) => use(_pair.context), { deps: ['_pair'] }],
  page: [async ({ context }: { context: BrowserContext }, use: Uses) => use(await context.newPage()), { deps: ['context'] }],
  request: [async (_: any, use: Uses) => { const context = await requestType.newContext(); await use(context); await context.dispose() }, { deps: ['_options'] }],
}

/** The same fixture with the same value is the same object in every test, so a worker keeps what it already set up. */
const interned = new Map<Definition | undefined, Map<string, Map<unknown, Definition>>>()
function intern(before: Definition | undefined, name: string, raw: unknown): Definition {
  let byName = interned.get(before)
  if (!byName) interned.set(before, byName = new Map())
  let byValue = byName.get(name)
  if (!byValue) byName.set(name, byValue = new Map())
  let definition = byValue.get(raw)
  if (!definition) {
    const { value, options } = readFixture(raw)
    definition = { name, value, scope: options?.scope ?? before?.scope ?? 'test', auto: Boolean(options?.auto ?? before?.auto), option: options?.option ?? before?.option ?? false, deps: options?.deps ?? (typeof value === 'function' ? wants(value) : []), before }
    byValue.set(raw, definition)
  }
  return definition
}
/** Every fixture a test can ask for, with the project's and the groups' settings applied on top. */
export function poolFor(type: TestTypeImpl, project: FixtureTable, uses: FixtureTable[]): Pool {
  const pool: Pool = new Map()
  const add = (name: string, raw: unknown, override: boolean) => {
    const { value } = readFixture(raw)
    const before = pool.get(name)
    if (!before && override) return
    // A value for an option keeps that option's scope. A context option set to undefined goes back to its default.
    if (value === undefined && override && before?.option) { let base: Definition = before; while (base.before) base = base.before; pool.set(name, base); return }
    pool.set(name, intern(before, name, raw))
  }
  for (const [name, raw] of Object.entries(builtIn)) add(name, raw, false)
  for (const table of type.tables) for (const [name, raw] of Object.entries(table)) add(name, raw, false)
  for (const table of [project, ...uses]) for (const [name, raw] of Object.entries(table)) add(name, raw, true)
  return pool
}

type Live = { value: unknown; definition: Definition; end?: () => Promise<void>; users: Set<Live> }
/** Sets fixtures up when they are first asked for and takes them down in reverse. */
export class FixtureSet {
  private readonly live = new Map<Definition, Live>()
  constructor(private readonly scope: 'test' | 'worker', private readonly outer?: FixtureSet) {}
  async get(pool: Pool, name: string, info: TestInfoImpl | undefined, from?: Definition): Promise<unknown> {
    let definition = pool.get(name)
    if (!definition) throw new Error(`Test has unknown parameter "${name}".`)
    // A fixture that asks for its own name gets the one it replaced.
    if (from?.name === name) definition = from.before
    if (!definition) throw new Error(`Fixture "${name}" asks for itself and there is nothing underneath it.`)
    return this.setup(pool, definition, info)
  }
  private async setup(pool: Pool, definition: Definition, info: TestInfoImpl | undefined): Promise<unknown> {
    if (definition.scope === 'worker' && this.scope === 'test') return this.outer!.setup(pool, definition, info)
    const known = this.live.get(definition)
    if (known) return known.value
    if (definition.scope === 'test' && this.scope === 'worker') throw new Error(`Worker fixture cannot depend on the test fixture "${definition.name}".`)
    if (typeof definition.value !== 'function') { const live: Live = { value: definition.value, definition, users: new Set() }; this.live.set(definition, live); return live.value }
    const given: Record<string, unknown> = {}
    for (const name of definition.deps) given[name] = await this.get(pool, name, info, definition)
    const live: Live = { value: undefined, definition, users: new Set() }
    let ready!: () => void
    let failed!: (error: unknown) => void
    const started = new Promise<void>((resolve, reject) => { ready = resolve; failed = reject })
    let finish!: () => void
    const finished = new Promise<void>((resolve) => { finish = resolve })
    let used = false
    // Options and Bonker's own fixtures are machinery, not something the test did.
    const step = definition.option || definition.name.startsWith('_') ? undefined : info?._trace?.fixture(definition.name)
    const start = async () => (definition.value as Function)(given, async (value: unknown) => { if (used) throw new Error(`Cannot provide fixture value for the second time`); used = true; live.value = value; ready(); await finished }, info)
    const done: Promise<void> = step ? step.run(start) : start()
    done.then(() => { if (!used) failed(new Error(`use() was not called in fixture "${definition.name}"`)) }, (error) => failed(error))
    await started.then(() => step?.ready(), (error) => { step?.ready(error); throw error })
    live.end = async () => { step?.leave(); finish(); await done.then(() => step?.ready(), (error) => { step?.ready(error); throw error }) }
    this.live.set(definition, live)
    return live.value
  }
  async args(pool: Pool, names: string[], info: TestInfoImpl | undefined) { const out: Record<string, unknown> = {}; for (const name of names) out[name] = await this.get(pool, name, info); return out }
  async startAuto(pool: Pool, info: TestInfoImpl | undefined) { for (const definition of pool.values()) if (definition.auto && definition.scope === this.scope) await this.setup(pool, definition, info) }
  /** @returns the errors that taking them down caused */
  async end(run: (work: () => Promise<void>) => Promise<void> = (work) => work()): Promise<Error[]> {
    const problems: Error[] = []
    for (const live of [...this.live.values()].reverse()) if (live.end) try { await run(live.end) } catch (error) { problems.push(error as Error) }
    this.live.clear()
    return problems
  }
}
