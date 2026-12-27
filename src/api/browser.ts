import type { ChildProcess } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { going } from '../engine/alone.ts'
import { ChromiumBrowser } from '../engine/chromium.ts'
import { WebKitBrowser } from '../engine/webkit.ts'
import { FirefoxBrowser } from '../engine/firefox.ts'
import { Line } from '../engine/attach.ts'
import { findBrowser, start, type EngineName, type LaunchOptions } from '../engine/launch.ts'
import type { BrowserDriver } from '../engine/driver.ts'
import { Emitter } from './util.ts'
import type { Proxy } from './send.ts'
import { APIRequestContext, type RequestContextOptions } from './network.ts'
import { BrowserContext, type ContextOptions } from './context.ts'
import type { Page } from './page.ts'
import { CDPSession } from './cdp.ts'
import { gapsOf, refuse } from './refuse.ts'
import { ambient } from './ambient.ts'

export type ConnectOverCDPOptions = { endpointURL?: string; /** The older name of `endpointURL`. */ wsEndpoint?: string; headers?: Record<string, string>; isLocal?: boolean; noDefaults?: boolean; slowMo?: number; timeout?: number }
export type ConnectOptions = { wsEndpoint?: string; headers?: Record<string, string>; slowMo?: number; timeout?: number }

export class Browser extends Emitter {
  private readonly all = new Set<BrowserContext>()
  private connected = true
  /** @internal */ _slowMo = 0
  /** @internal */ _headed = false
  /** Nobody else can reach it: this process started it, and it shows no window.
   * @internal */
  _ours = false
  /** How often in a row it took too long to pass a context on. From two on, every test gets a new one.
   * @internal */
  _slowToPass = 0
  /** @internal */ _proxy?: Proxy
  /** @internal */ _downloadsPath?: string
  private recording?: { session: CDPSession; path?: string }
  /** @internal */ constructor(readonly _driver: BrowserDriver, private readonly type: BrowserType) {
    super()
    _driver.onclose = () => {
      this.connected = false
      for (const context of this.all) for (const page of context._pages()) page.closed()
      this.emit('disconnected', this)
    }
  }
  browserType() { return this.type }
  version() { return this._driver.version }
  isConnected() { return this.connected }
  contexts() { return [...this.all] }
  async newContext(options: ContextOptions = {}): Promise<BrowserContext> { return this._claim(await going(this._spare(options))) }
  /** A context made ahead of time. Nobody hears of it until a test takes it. @internal */
  async _spare(options: ContextOptions = {}): Promise<BrowserContext> {
    if (!this.connected) throw new Error('browser.newContext: Target page, context or browser has been closed')
    return BrowserContext.open(this, { ...ambient.contextOptions, ...options })
  }
  private keep(context: BrowserContext) { context._ownsBrowser = true; this.all.add(context); return context }
  /** @internal */ async _ownContext(options: ContextOptions) { return this.keep(await BrowserContext.open(this, options, true)) }
  /** @internal */ async _join() { return this.keep(await BrowserContext.joined(this)) }
  /** @internal */ _claim(context: BrowserContext) { this.all.add(context); ambient.opened?.(context); return context }
  /** A page in a context of its own. Closing the page closes the context with it. */
  async newPage(options: ContextOptions = {}): Promise<Page> {
    const context = await this.newContext(options)
    const page = await context.newPage()
    page.events.once('close', () => { void context.close() })
    return page
  }
  /** @internal */ _contextClosed(context: BrowserContext) { this.all.delete(context) }
  private async raw(call: string): Promise<CDPSession> {
    if (!this._driver.session) throw new Error(`browser.${call}: CDP session is only available in Chromium`)
    return new CDPSession(await this._driver.session())
  }
  newBrowserCDPSession(): Promise<CDPSession> { return this.raw('newBrowserCDPSession') }
  /** Records what Chromium's own profiler sees, in the file format its Performance panel opens. */
  async startTracing(page?: Page, { categories, path, screenshots }: { categories?: string[]; path?: string; screenshots?: boolean } = {}) {
    if (this.recording) throw new Error('browser.startTracing: Cannot start recording trace while already recording trace.')
    const session = page ? new CDPSession(await page.driver.session()) : await this.raw('startTracing')
    this.recording = { session, path }
    const wanted = [...(categories ?? traceCategories), ...(screenshots ? ['disabled-by-default-devtools.screenshot'] : [])]
    await session.send('Tracing.start', { transferMode: 'ReturnAsStream', categories: wanted.join(',') })
  }
  async stopTracing(): Promise<Buffer> {
    if (!this.recording) throw new Error('browser.stopTracing: Tracing was not started.')
    const { session, path } = this.recording
    this.recording = undefined
    const [{ stream }] = await Promise.all([new Promise<{ stream: string }>((resolve) => session.once('Tracing.tracingComplete', resolve)), session.send('Tracing.end')])
    const parts: Buffer[] = []
    for (let end = false; !end;) { const { data, base64Encoded, eof } = await session.send('IO.read', { handle: stream }); parts.push(Buffer.from(data, base64Encoded ? 'base64' : 'utf8')); end = eof }
    await session.send('IO.close', { handle: stream })
    await session.detach()
    const trace = Buffer.concat(parts)
    if (path) { await mkdir(dirname(path), { recursive: true }); await writeFile(path, trace) }
    return trace
  }
  async close({ reason }: { reason?: string } = {}) {
    if (reason) for (const context of this.all) for (const page of context._pages()) page._endWith(reason)
    await Promise.all([...this.all].map((context) => (context._videos.size || context._recorders.size ? context.close() : undefined)))
    await going(this._driver.close())
  }
  async [Symbol.asyncDispose]() { await this.close() }
}

const traceCategories = ['-*', 'devtools.timeline', 'v8.execute', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.frame', 'toplevel', 'blink.console', 'blink.user_timing', 'latencyInfo', 'disabled-by-default-devtools.timeline.stack', 'disabled-by-default-v8.cpu_profiler', 'disabled-by-default-v8.cpu_profiler.hires']

/** What to do about a browser that starts and then says nothing. */
const mute = (engine: EngineName) => (process.platform === 'darwin' && engine === 'webkit' ? '\nOn a Mac, WebKit only starts for a user who is signed in on the screen, so not over plain ssh.' : '\nThe browser is installed and does not answer.')

export class BrowserType {
  constructor(private readonly engine: EngineName) {}
  name() { return this.engine }
  executablePath() { return findBrowser(this.engine) }
  async launch(options: LaunchOptions = {}): Promise<Browser> { return (await this.begin(options)).browser }
  /** A browser for a run of tests. With `renews`, its contexts go from one test to the next. @internal */
  async _start(renews: boolean): Promise<Browser> { return (await this.begin(renews ? { renews } : {})).browser }
  private async begin(options: LaunchOptions & { profile?: string; renews?: boolean }) {
    options = { ...ambient.launchOptions, ...options }
    refuse('browserType.launch', gapsOf('BrowserType', 'launch'), [options])
    for (const name of ['handleSIGINT', 'handleSIGTERM', 'handleSIGHUP'] as const) if (options[name] === false) throw new Error(`browserType.launch: ${name}: false is not possible, because Bonker always ends its browsers with the process that opened them`)
    const { pipe } = start(this.engine, options)
    let timer: NodeJS.Timeout | undefined
    try {
      const open: Promise<BrowserDriver> = this.engine === 'chromium' ? ChromiumBrowser.open(pipe) : this.engine === 'firefox' ? FirefoxBrowser.open(pipe, options) : WebKitBrowser.open(pipe)
      const limit = options.timeout ?? 180_000
      const driver = await (limit ? Promise.race([open, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`Timeout ${limit}ms exceeded.${mute(this.engine)}`)), limit) })]) : open)
      const browser = new Browser(driver, this)
      browser._slowMo = options.slowMo ?? 0
      browser._headed = options.headless === false
      browser._ours = !browser._headed
      browser._proxy = options.proxy
      browser._downloadsPath = options.downloadsPath
      return { browser, process: pipe.process }
    } catch (error) {
      void pipe.kill()
      throw new Error(`browserType.launch: ${(error as Error).message}`)
    } finally { clearTimeout(timer) }
  }
  /** A browser that keeps what it learns, logins included, in `folder`. An empty name uses a folder that goes away again. */
  async launchPersistentContext(folder: string, options: LaunchOptions & ContextOptions = {}): Promise<BrowserContext> {
    if (folder && this.engine !== 'chromium') throw new Error('browserType.launchPersistentContext: Bonker keeps a profile folder in Chromium only. Pass an empty string for one that goes away again')
    if (folder) await mkdir(folder, { recursive: true })
    const browser = (await this.begin({ ...options, profile: folder && resolve(folder) })).browser
    try {
      const context = this.engine === 'chromium' ? await browser._ownContext(options) : await browser.newContext(options)
      if (this.engine !== 'chromium') context.on('close', () => { void browser.close() })
      if (!context.pages().length) await context.newPage()
      return context
    } catch (error) { await browser.close(); throw error }
  }
  /** Joins a Chromium somebody else started, at its http port or its ws address. Its tabs are in `contexts()[0]`.
   *  Closing the result ends the visit: the browser and every tab in it stay open. */
  async connectOverCDP(address: string | ConnectOverCDPOptions, options: ConnectOverCDPOptions = {}): Promise<Browser> {
    const call = 'browserType.connectOverCDP'
    if (typeof address !== 'string') { options = address; address = options.endpointURL ?? options.wsEndpoint ?? '' }
    refuse(call, gapsOf('BrowserType', 'connectOverCDP'), [address, options])
    if (this.engine !== 'chromium') throw new Error(`${call}: Connecting over CDP is only supported in Chromium.`)
    if (!address) throw new Error(`${call}: Name the browser to connect to, such as http://127.0.0.1:9222`)
    const limit = options.timeout ?? 30_000
    const over = new AbortController()
    const timer = limit ? setTimeout(() => over.abort(new Error(`Timeout ${limit}ms exceeded.`)), limit) : undefined
    let line: Line | undefined
    try {
      const work = (async () => {
        line = await Line.open(address as string, { headers: options.headers, signal: over.signal })
        const driver = await ChromiumBrowser.open(line, true)
        const browser = new Browser(driver, this)
        browser._slowMo = options.slowMo ?? 0
        browser._headed = driver.headed
        await browser._join()
        return browser
      })()
      work.catch(() => {})
      return await Promise.race([work, new Promise<never>((_, reject) => { over.signal.addEventListener('abort', () => reject(over.signal.reason)) })])
    } catch (error) {
      void line?.kill()
      throw new Error(`${call}: ${(error as Error).message}`)
    } finally { clearTimeout(timer) }
  }
  /** A browser other processes can join with `connect`. It listens on this machine only. */
  async launchServer(options: LaunchOptions & { port?: number } = {}): Promise<BrowserServer> {
    refuse('browserType.launchServer', gapsOf('BrowserType', 'launchServer'), [options])
    if (this.engine !== 'chromium') throw new Error('browserType.launchServer: Bonker can share Chromium only')
    const port = options.port || (await freePort())
    const { browser, process } = await this.begin({ ...options, args: [...(options.args ?? []), `--remote-debugging-port=${port}`] })
    for (const end = Date.now() + 10_000; ;) {
      const address = await fetch(`http://127.0.0.1:${port}/json/version`).then((answer) => answer.json() as Promise<{ webSocketDebuggerUrl: string }>).catch(() => undefined)
      if (address) return new BrowserServer(browser, process, address.webSocketDebuggerUrl)
      if (Date.now() > end) { await browser.close(); throw new Error(`browserType.launchServer: The browser did not open port ${port}`) }
      await new Promise((next) => setTimeout(next, 20))
    }
  }
  /** Joins a browser at its ws address. Bonker speaks the browser's own protocol, so the address is the browser's, or that of `launchServer`. */
  async connect(address: string | ConnectOptions, options: ConnectOptions = {}): Promise<Browser> {
    if (typeof address !== 'string') { options = address; address = options.wsEndpoint ?? '' }
    refuse('browserType.connect', gapsOf('BrowserType', 'connect'), [address, options])
    if (!/\/devtools\/browser\//.test(address)) throw new Error(`browserType.connect: ${address || 'An empty address'} is not a browser's own address (ws://…/devtools/browser/…). Bonker can't speak to a Playwright server. Use connectOverCDP with the browser's port, or launchServer`)
    return this.connectOverCDP(address, { headers: options.headers, slowMo: options.slowMo, timeout: options.timeout }).catch((error: Error) => { throw new Error(error.message.replace('connectOverCDP', 'connect')) })
  }
}
const freePort = () => new Promise<number>((resolve, reject) => {
  const server = createServer().once('error', reject)
  server.listen(0, '127.0.0.1', () => { const { port } = server.address() as { port: number }; server.close(() => resolve(port)) })
})

/** A browser started for others to join. */
export class BrowserServer extends Emitter {
  /** @internal */ constructor(private readonly browser: Browser, private readonly child: ChildProcess, private readonly address: string) { super(); browser.on('disconnected', () => this.emit('close')) }
  wsEndpoint() { return this.address }
  process() { return this.child }
  async close() { await this.browser.close() }
  async kill() { await this.browser.close() }
  async [Symbol.asyncDispose]() { await this.close() }
}
export const chromium = new BrowserType('chromium')
export const webkit = new BrowserType('webkit')
export const firefox = new BrowserType('firefox')
/** Requests without a browser. */
export const request = { newContext: async (options: RequestContextOptions = {}) => {
  refuse('request.newContext', gapsOf('APIRequest', 'newContext'), [options])
  options = { ...(ambient.contextOptions as RequestContextOptions | undefined), ...options }
  if (typeof options.storageState === 'string') options = { ...options, storageState: JSON.parse(await (await import('node:fs/promises')).readFile(options.storageState, 'utf8')) }
  return new APIRequestContext(() => options)
} }
