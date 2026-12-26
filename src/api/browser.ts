import { ChromiumBrowser } from '../engine/chromium.ts'
import { WebKitBrowser } from '../engine/webkit.ts'
import { FirefoxBrowser } from '../engine/firefox.ts'
import { findBrowser, start, type EngineName, type LaunchOptions } from '../engine/launch.ts'
import type { BrowserDriver } from '../engine/driver.ts'
import { Emitter } from './util.ts'
import { APIRequestContext, type RequestContextOptions } from './network.ts'
import { BrowserContext, type ContextOptions } from './context.ts'
import type { Page } from './page.ts'
import { ambient } from './ambient.ts'

export class Browser extends Emitter {
  private readonly all = new Set<BrowserContext>()
  private connected = true
  /** @internal */ _slowMo = 0
  /** @internal */ constructor(readonly _driver: BrowserDriver, private readonly type: BrowserType) {
    super()
    _driver.onclose = () => {
      this.connected = false
      for (const context of this.all) for (const page of context.pages()) page.closed()
      this.emit('disconnected', this)
    }
  }
  browserType() { return this.type }
  version() { return this._driver.version }
  isConnected() { return this.connected }
  contexts() { return [...this.all] }
  async newContext(options: ContextOptions = {}): Promise<BrowserContext> { return this._claim(await this._spare(options)) }
  /** A context made ahead of time. Nobody hears of it until a test takes it. @internal */
  async _spare(options: ContextOptions = {}): Promise<BrowserContext> {
    if (!this.connected) throw new Error('browser.newContext: Target page, context or browser has been closed')
    return BrowserContext.open(this, { ...ambient.contextOptions, ...options })
  }
  /** @internal */ _claim(context: BrowserContext) { this.all.add(context); ambient.opened?.(context); return context }
  /** A page in a context of its own. Closing the page closes the context with it. */
  async newPage(options: ContextOptions = {}): Promise<Page> {
    const context = await this.newContext(options)
    const page = await context.newPage()
    page.events.once('close', () => { void context.close() })
    return page
  }
  /** @internal */ _contextClosed(context: BrowserContext) { this.all.delete(context) }
  async close(_options?: { reason?: string }) {
    await Promise.all([...this.all].map((context) => (context._videos.size ? context.close() : undefined)))
    await this._driver.close()
  }
  async [Symbol.asyncDispose]() { await this.close() }
}

export class BrowserType {
  constructor(private readonly engine: EngineName) {}
  name() { return this.engine }
  executablePath() { return findBrowser(this.engine) }
  async launch(options: LaunchOptions = {}): Promise<Browser> {
    options = { ...ambient.launchOptions, ...options }
    const { pipe } = start(this.engine, options)
    let timer: NodeJS.Timeout | undefined
    try {
      const open: Promise<BrowserDriver> = this.engine === 'chromium' ? ChromiumBrowser.open(pipe) : this.engine === 'firefox' ? FirefoxBrowser.open(pipe, options) : WebKitBrowser.open(pipe)
      const limit = options.timeout ?? 180_000
      const driver = await (limit ? Promise.race([open, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`browserType.launch: Timeout ${limit}ms exceeded.`)), limit) })]) : open)
      const browser = new Browser(driver, this)
      browser._slowMo = options.slowMo ?? 0
      return browser
    } catch (error) {
      void pipe.kill()
      throw new Error(`browserType.launch: ${(error as Error).message}`)
    } finally { clearTimeout(timer) }
  }
  async launchPersistentContext(_folder: string, options: LaunchOptions & ContextOptions = {}): Promise<BrowserContext> {
    const browser = await this.launch(options)
    const context = await browser.newContext(options)
    await context.newPage()
    context.on('close', () => { void browser.close() })
    return context
  }
  async connect(): Promise<Browser> { throw new Error('Bonker opens its own browsers and does not connect to a remote one') }
}
export const chromium = new BrowserType('chromium')
export const webkit = new BrowserType('webkit')
export const firefox = new BrowserType('firefox')
/** Requests without a browser. */
export const request = { newContext: async (options: RequestContextOptions = {}) => {
  options = { ...(ambient.contextOptions as RequestContextOptions | undefined), ...options }
  if (typeof options.storageState === 'string') options = { ...options, storageState: JSON.parse(await (await import('node:fs/promises')).readFile(options.storageState, 'utf8')) }
  return new APIRequestContext(() => options)
} }
