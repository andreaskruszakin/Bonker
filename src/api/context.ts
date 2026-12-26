import { mkdtemp, readFile, rm, writeFile, mkdir, copyFile } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { ContextDriver, ContextHost, Cookie, Emulation, PageDriver, PageHost, Size } from '../engine/driver.ts'
import type { LaunchOptions } from '../engine/launch.ts'
import { Emitter, deadline, resolveUrl, type UrlMatch } from './util.ts'
import { APIRequestContext, type RouteEntry, type RouteHandler } from './network.ts'
import { Clock } from './clock.ts'
import { initScript, Page } from './page.ts'
import type { Browser } from './browser.ts'
import { Video } from './video.ts'

export type StorageState = { cookies: Cookie[]; origins: { origin: string; localStorage: { name: string; value: string }[] }[] }
export type ContextOptions = {
  acceptDownloads?: boolean; baseURL?: string; bypassCSP?: boolean; colorScheme?: Emulation['colorScheme']; contrast?: Emulation['contrast']; deviceScaleFactor?: number; extraHTTPHeaders?: Record<string, string>; forcedColors?: Emulation['forcedColors']
  geolocation?: { latitude: number; longitude: number; accuracy?: number }; hasTouch?: boolean; httpCredentials?: { username: string; password: string }; ignoreHTTPSErrors?: boolean; isMobile?: boolean; javaScriptEnabled?: boolean; locale?: string
  offline?: boolean; permissions?: string[]; proxy?: LaunchOptions['proxy']; recordVideo?: { dir: string; size?: Size }; reducedMotion?: Emulation['reducedMotion']; screen?: Size; serviceWorkers?: 'allow' | 'block'; storageState?: string | StorageState
  strictSelectors?: boolean; timezoneId?: string; userAgent?: string; viewport?: Size | null; recordHar?: unknown; defaultBrowserType?: string; clientCertificates?: unknown
}

export class Download {
  private readonly ended: Promise<string | undefined>
  /** @internal */ _end!: (error?: string) => void
  /** @internal */ _name = ''
  /** @internal */ readonly _named: Promise<void>
  /** @internal */ _setName!: () => void
  /** @internal */ constructor(private readonly _page: Page, private readonly _url: string, private readonly file: string) {
    this.ended = new Promise((resolve) => { this._end = resolve })
    this._named = new Promise((resolve) => { this._setName = resolve })
  }
  page() { return this._page }
  url() { return this._url }
  suggestedFilename() { return this._name }
  async failure() { return (await this.ended) ?? null }
  async path() { const error = await this.ended; if (error) throw new Error(`download.path: ${error}`); return this.file }
  async saveAs(path: string) { const from = await this.path(); await mkdir(dirname(path), { recursive: true }); await copyFile(from, path) }
  async createReadStream() { return createReadStream(await this.path()) }
  async delete() { await this.ended; await rm(this.file, { force: true }) }
  async cancel() {}
}

export class BrowserContext implements ContextHost {
  readonly clock = new Clock(this)
  readonly request: APIRequestContext
  /** @internal */ readonly _routes: RouteEntry[] = []
  /** @internal */ readonly _bindings = new Map<string, (source: any, ...args: any[]) => unknown>()
  /** @internal */ readonly _videos = new Map<Page, Video>()
  /** @internal */ _emulation: Emulation
  private readonly events = new Emitter()
  private readonly open = new Set<Page>()
  private readonly byDriver = new Map<PageDriver, Page>()
  private readonly userScripts: string[] = []
  private readonly downloads = new Map<string, Download>()
  private downloadsPath?: string
  private timeout?: number
  private navigationTimeout?: number
  private closed = false
  /** Errors thrown inside route handlers. The runner turns them into test failures.
   * @internal */
  _reportError: (error: Error) => void = (error) => { queueMicrotask(() => { throw error }) }
  readonly tracing = {
    // Accepted so existing code runs. Bonker keeps its own record: see the failure report.
    start: async (_options?: unknown) => {}, startChunk: async (_options?: unknown) => {}, stopChunk: async (_options?: unknown) => {}, stop: async (_options?: unknown) => {}, group: async (_name: string) => {}, groupEnd: async () => {},
  }

  /** @internal */ constructor(private readonly _browser: Browser, readonly _driver: ContextDriver, readonly _options: ContextOptions) {
    this._emulation = BrowserContext.emulation(_options)
    _driver.host = this
    this.request = new APIRequestContext(() => ({ baseURL: _options.baseURL, extraHTTPHeaders: _options.extraHTTPHeaders, httpCredentials: _options.httpCredentials, ignoreHTTPSErrors: _options.ignoreHTTPSErrors, userAgent: _options.userAgent }), _driver)
  }
  /** @internal */ static emulation(options: ContextOptions): Emulation {
    return {
      viewport: options.viewport === undefined ? { width: 1280, height: 720 } : options.viewport, screen: options.screen, deviceScaleFactor: options.deviceScaleFactor, isMobile: options.isMobile, hasTouch: options.hasTouch, userAgent: options.userAgent, locale: options.locale ?? 'en-US',
      timezoneId: options.timezoneId, javaScriptEnabled: options.javaScriptEnabled, bypassCSP: options.bypassCSP, offline: options.offline, headers: options.extraHTTPHeaders, credentials: options.httpCredentials, ignoreHTTPSErrors: options.ignoreHTTPSErrors,
      colorScheme: options.colorScheme, reducedMotion: options.reducedMotion ?? undefined, forcedColors: options.forcedColors ?? undefined, contrast: options.contrast ?? undefined,
    }
  }
  /** @internal */ static async open(browser: Browser, options: ContextOptions): Promise<BrowserContext> {
    const downloadsPath = await mkdtemp(join(tmpdir(), 'bonker-dl-'))
    const driver = await browser._driver.newContext({ emulation: BrowserContext.emulation(options), downloadsPath, acceptDownloads: options.acceptDownloads !== false, proxy: options.proxy })
    const context = new BrowserContext(browser, driver, options)
    context.downloadsPath = downloadsPath
    if (options.serviceWorkers === 'block') context.userScripts.push("if (navigator.serviceWorker) navigator.serviceWorker.register = async () => { console.warn('Service Worker registration blocked by Bonker') }")
    if (options.permissions?.length) await driver.grantPermissions(undefined, options.permissions)
    if (options.geolocation) await context.setGeolocation(options.geolocation)
    if (options.storageState) {
      const state: StorageState = typeof options.storageState === 'string' ? JSON.parse(await readFile(options.storageState, 'utf8')) : options.storageState
      if (state.cookies?.length) await driver.setCookies(state.cookies)
      const origins = state.origins?.filter((entry) => entry.localStorage?.length)
      if (origins?.length) context.userScripts.push(`(() => { try { if (sessionStorage.__bonkerSeeded) return; const all = ${JSON.stringify(origins)}; const mine = all.find((entry) => entry.origin === location.origin); if (mine) { for (const { name, value } of mine.localStorage) if (localStorage.getItem(name) === null) localStorage.setItem(name, value); sessionStorage.__bonkerSeeded = '1' } } catch {} })()`)
    }
    await context.prepare()
    return context
  }
  private async prepare() { await this._driver.preparePages?.({ scripts: this.userScripts, binding: this._bindings.size ? '__bonkerCall' : undefined, routing: this._routes.length > 0, headers: this._emulation.headers }) }

  // ---- from the engine

  pageCreated(driver: PageDriver): PageHost {
    const page = new Page(driver, this)
    this.open.add(page)
    this.byDriver.set(driver, page)
    page._prepare()
    if (driver.openerId) {
      queueMicrotask(async () => {
        await page._start().catch(() => {})
        // A popup is announced once it can be asked questions.
        const opener = [...this.open].find((entry) => (entry.driver as any).targetId === driver.openerId || (entry.driver as any).id === driver.openerId)
        this.events.emit('page', page)
        opener?.events.emit('popup', page)
      })
    }
    return page
  }
  downloadStarted({ pageDriver, id, url, name }: { pageDriver?: PageDriver; id: string; url: string; name?: string }) {
    const page = (pageDriver && this.byDriver.get(pageDriver)) ?? [...this.open][0]
    if (!page) return
    const main = page.mainFrame()
    if (main._leaving) { main._leaving = undefined; main._changed() }
    const download = new Download(page, url, join(this.downloadsPath!, id))
    this.downloads.set(id, download)
    if (name !== undefined) this.downloadNamed(id, name)
  }
  downloadNamed(id: string, name: string) {
    const download = this.downloads.get(id)
    if (!download || download._name) return
    download._name = name
    download._setName()
    download.page().events.emit('download', download)
  }
  downloadFinished(id: string, error?: string) { this.downloads.get(id)?._end(error) }
  /** @internal */ _pageClosed(page: Page) { this.open.delete(page); this.byDriver.delete(page.driver) }
  /** @internal */ _emit(name: string, payload: any) { this.events.emit(name, payload) }
  /** @internal */ _listenerCount(name: string) { return this.events.listenerCount(name) }
  /** @internal */ get _scripts() { return this.userScripts }
  /** @internal */ async _setClock(script: string) {
    // The first installation appends, so it runs after scripts that are already there.
    const known = this.userScripts.findIndex((entry) => entry.includes('__bonkerClock.install('))
    if (known >= 0) this.userScripts[known] = script
    else this.userScripts.push(script)
    await this.prepare()
    await Promise.all(this.pages().map((page) => page._syncScripts()))
  }
  /** @internal */ _timeout() { return this.timeout ?? 30_000 }
  /** @internal */ _chosen() { return Boolean(this.timeout) }
  /** @internal */ _navigationTimeout() { return this.navigationTimeout ?? this.timeout ?? 30_000 }

  // ---- the context

  browser(): Browser | null { return this._browser }
  pages() { return [...this.open] }
  serviceWorkers() { return [] }
  backgroundPages() { return [] }
  async newPage(): Promise<Page> {
    if (this.closed) throw new Error('browserContext.newPage: Target page, context or browser has been closed')
    const driver = await this._driver.newPage()
    const page = this.byDriver.get(driver)!
    await page._start()
    if (this._options.recordVideo) { const video = new Video(page, this._options.recordVideo); this._videos.set(page, video); await video._begin() }
    this.events.emit('page', page)
    return page
  }
  on(name: string, handler: (payload: any) => any): this { this.events.on(name, handler); return this }
  once(name: string, handler: (payload: any) => any): this { this.events.once(name, handler); return this }
  addListener(name: string, handler: (payload: any) => any): this { return this.on(name, handler) }
  off(name: string, handler: (payload: any) => any): this { this.events.off(name, handler); return this }
  removeListener(name: string, handler: (payload: any) => any): this { return this.off(name, handler) }
  async removeAllListeners(name?: string) { await this.events.removeAllListeners(name) }
  async waitForEvent(name: string, options: any = {}): Promise<any> {
    const { predicate, timeout } = typeof options === 'function' ? { predicate: options, timeout: undefined } : options
    const limit = deadline(timeout, this._timeout())
    return new Promise((resolve, reject) => {
      const timer = limit.end === Infinity ? undefined : setTimeout(() => { this.off(name, handler); reject(new Error(`browserContext.waitForEvent: Timeout ${limit.limit}ms exceeded while waiting for event "${name}"`)) }, limit.left())
      const handler = async (payload: any) => { if (predicate && !(await predicate(payload))) return; clearTimeout(timer); this.off(name, handler); resolve(payload) }
      this.on(name, handler)
    })
  }
  setDefaultTimeout(timeout: number) { this.timeout = timeout }
  setDefaultNavigationTimeout(timeout: number) { this.navigationTimeout = timeout }
  async addInitScript(script: string | Function | { path?: string; content?: string }, arg?: unknown) { this.userScripts.push(await initScript(script, arg)); await this.prepare(); await Promise.all(this.pages().map((page) => page._syncScripts())) }
  async exposeBinding(name: string, handler: (source: any, ...args: any[]) => unknown) { this._bindings.set(name, handler); const before = this.userScripts; await Promise.all(this.pages().map((page) => page._bind(name, before))); if (!this.pages().length) await Page.prototype._bind.call({ bound: true, driver: { setInitScripts: async () => {} }, _syncScripts: async () => {}, frames: () => [] } as any, name, before); await this.prepare() }
  async exposeFunction(name: string, handler: (...args: any[]) => unknown) { await this.exposeBinding(name, (_source, ...args) => handler(...args)) }
  private async syncRoutes() { await this.prepare(); await Promise.all(this.pages().map((page) => page._syncRouting())) }
  async route(match: UrlMatch, handler: RouteHandler, { times = Infinity }: { times?: number } = {}) { this._routes.push({ match, handler, left: times }); await this.syncRoutes() }
  async unroute(match: UrlMatch, handler?: RouteHandler) { for (const entry of [...this._routes]) if (String(entry.match) === String(match) && (!handler || entry.handler === handler)) this._routes.splice(this._routes.indexOf(entry), 1); await this.syncRoutes() }
  async unrouteAll() { this._routes.length = 0; await this.syncRoutes() }
  async cookies(urls?: string | string[]): Promise<Cookie[]> {
    const all = await this._driver.cookies()
    if (!urls) return all
    const wanted = (Array.isArray(urls) ? urls : [urls]).map((url) => new URL(url))
    return all.filter((cookie) => wanted.some((url) => { const domain = cookie.domain.replace(/^\./, ''); return (url.hostname === domain || (cookie.domain.startsWith('.') && url.hostname.endsWith(`.${domain}`))) && url.pathname.startsWith(cookie.path) && (!cookie.secure || url.protocol === 'https:' || url.hostname === 'localhost') }))
  }
  async addCookies(cookies: (Partial<Cookie> & { name: string; value: string; url?: string })[]) {
    await this._driver.setCookies(cookies.map(({ url, ...cookie }) => {
      const from = url ? new URL(resolveUrl(this._options.baseURL, url)) : undefined
      if (!from && !(cookie.domain && cookie.path)) throw new Error('Cookie should have a url or a domain/path pair')
      return { domain: from?.hostname, path: from ? from.pathname.slice(0, from.pathname.lastIndexOf('/') + 1) || '/' : '/', secure: from?.protocol === 'https:', httpOnly: false, expires: -1, sameSite: 'Lax', ...cookie } as Cookie
    }))
  }
  async clearCookies(filter?: { name?: string | RegExp; domain?: string | RegExp; path?: string | RegExp }) {
    const all = filter ? await this._driver.cookies() : []
    await this._driver.clearCookies()
    if (!filter) return
    const fits = (value: string, wanted?: string | RegExp) => wanted === undefined || (typeof wanted === 'string' ? value === wanted : wanted.test(value))
    const kept = all.filter((cookie) => !(fits(cookie.name, filter.name) && fits(cookie.domain, filter.domain) && fits(cookie.path, filter.path)))
    if (kept.length) await this._driver.setCookies(kept)
  }
  async grantPermissions(permissions: string[], options: { origin?: string } = {}) { await this._driver.grantPermissions(options.origin, permissions) }
  async clearPermissions() { await this._driver.clearPermissions() }
  async setGeolocation(position: { latitude: number; longitude: number; accuracy?: number } | null) {
    await this._driver.setGeolocation(position ?? undefined)
    if (this._browser.browserType().name() === 'chromium') { this.geolocation = position; await Promise.all(this.pages().map((page) => (page.driver as any).client.send('Emulation.setGeolocationOverride', position ? { accuracy: 0, ...position } : {}))) }
  }
  /** @internal */ geolocation?: { latitude: number; longitude: number; accuracy?: number } | null
  async setExtraHTTPHeaders(headers: Record<string, string>) { this._emulation = { ...this._emulation, headers }; await this.prepare(); await Promise.all(this.pages().map((page) => page.setExtraHTTPHeaders({}))) }
  async setHTTPCredentials(credentials: { username: string; password: string } | null) { this._emulation = { ...this._emulation, credentials: credentials ?? undefined }; await Promise.all(this.pages().map((page) => { page._emulation = { ...page._emulation, credentials: credentials ?? undefined }; return page.driver.emulate(page._emulation, ['credentials']) })) }
  async setOffline(offline: boolean) { this._emulation = { ...this._emulation, offline }; await Promise.all(this.pages().map((page) => page._setOffline(offline))) }
  async storageState({ path }: { path?: string; indexedDB?: boolean } = {}): Promise<StorageState> {
    const origins: StorageState['origins'] = []
    for (const page of this.pages()) for (const frame of page.frames()) {
      const { origin } = (() => { try { return new URL(frame.url()) } catch { return { origin: 'null' } } })()
      if (origin === 'null' || origins.some((entry) => entry.origin === origin)) continue
      const { value } = await frame._call('function() { return this.storage() }', [], true, deadline(5000, 5000))
      if (value.length) origins.push({ origin, localStorage: value })
    }
    const state = { cookies: await this._driver.cookies(), origins }
    if (path) { await mkdir(dirname(path), { recursive: true }); await writeFile(path, JSON.stringify(state, null, 2)) }
    return state
  }
  async newCDPSession(page: Page | { _page: Page }) {
    const target = page instanceof Page ? page : page._page
    const session = await target.driver.session()
    const offs = new Map<any, () => void>()
    const api = {
      send: (method: string, params?: any) => session.send(method, params), detach: () => session.detach(),
      on(name: string, handler: (params: any) => void) { offs.set(handler, session.on(name, handler)); return api },
      once(name: string, handler: (params: any) => void) { const off = session.on(name, (params) => { off(); handler(params) }); return api },
      off(_name: string, handler: (params: any) => void) { offs.get(handler)?.(); return api },
    }
    return api
  }
  isClosed() { return this.closed }
  async close(_options?: { reason?: string }) {
    if (this.closed) return
    this.closed = true
    await Promise.all([...this._videos.values()].map((video) => video._stop().catch(() => {})))
    await this._driver.close()
    for (const page of [...this.open]) page.closed()
    for (const download of this.downloads.values()) download._end('canceled')
    this._browser._contextClosed(this)
    this.events.emit('close', this)
    if (this.downloadsPath) await rm(this.downloadsPath, { recursive: true, force: true })
  }
  async [Symbol.asyncDispose]() { await this.close() }
}
