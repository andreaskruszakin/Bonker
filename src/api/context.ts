import KEEP from 'injected:keep'
import { mkdtemp, readFile, rm, writeFile, mkdir, copyFile } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { dirname, join } from 'node:path'
import type { ConsoleInfo, ContextDriver, ContextDriverOptions, ContextHost, Cookie, Emulation, Login, PageDriver, PageHost, Size, WorkerDriver } from '../engine/driver.ts'
import type { LaunchOptions } from '../engine/launch.ts'
import { going } from '../engine/alone.ts'
import { scratch } from '../engine/scratch.ts'
import { Emitter, TimeoutError, deadline, resolveUrl, within, type EventOptions, type UrlMatch } from './util.ts'
import { APIRequestContext, logins, routeEntry, stopRoutes, type RouteEntry, type RouteHandler, type StopBehavior } from './network.ts'
import { CDPSession } from './cdp.ts'
import { HarPlayer, HarRecorder, type RecordHar, type RouteFromHar } from './har.ts'
import { gapsOf, refuse } from './refuse.ts'
import { Clock } from './clock.ts'
import { ConsoleMessage, initScript, Page } from './page.ts'
import { Worker } from './worker.ts'
import type { Frame } from './frame.ts'
import type { Browser } from './browser.ts'
import { socketScript, type SocketEntry } from './sockets.ts'
import { Video } from './video.ts'
import { workScript } from './work.ts'
import { Tracing } from '../trace/tracing.ts'
import type { Kept } from '../page/keep.ts'

export type StorageState = { cookies: Cookie[]; origins: ({ origin: string } & Kept)[] }
const originOf = (url: string) => { try { const { origin, protocol } = new URL(url); return /^https?:$/.test(protocol) ? origin : undefined } catch { return undefined } }
export type ContextOptions = {
  acceptDownloads?: boolean; baseURL?: string; bypassCSP?: boolean; colorScheme?: Emulation['colorScheme']; contrast?: Emulation['contrast']; deviceScaleFactor?: number; extraHTTPHeaders?: Record<string, string>; forcedColors?: Emulation['forcedColors']
  geolocation?: { latitude: number; longitude: number; accuracy?: number }; hasTouch?: boolean; httpCredentials?: Login | Login[]; ignoreHTTPSErrors?: boolean; isMobile?: boolean; javaScriptEnabled?: boolean; locale?: string
  offline?: boolean; permissions?: string[]; proxy?: LaunchOptions['proxy']; recordVideo?: { dir: string; size?: Size }; reducedMotion?: Emulation['reducedMotion']; screen?: Size; serviceWorkers?: 'allow' | 'block'; storageState?: string | StorageState
  strictSelectors?: boolean; locateOnlyVisible?: boolean; timezoneId?: string; userAgent?: string; viewport?: Size | null; recordHar?: RecordHar; defaultBrowserType?: string
  /** Watch an element that slides in until it stands still, as Playwright does. Otherwise a click takes a transition to its end and presses there. */
  waitForAnimations?: boolean
}

export class Download {
  private readonly ended: Promise<string | undefined>
  /** @internal */ _end!: (error?: string) => void
  /** @internal */ _name = ''
  /** @internal */ readonly _named: Promise<void>
  /** @internal */ _setName!: () => void
  /** @internal */ constructor(private readonly _page: Page, private readonly _url: string, /** @internal */ public _file: string, /** @internal */ private readonly _stop: () => Promise<void>) {
    this.ended = new Promise((resolve) => { this._end = resolve })
    this._named = new Promise((resolve) => { this._setName = resolve })
  }
  page() { return this._page }
  url() { return this._url }
  suggestedFilename() { return this._name }
  async failure() { return (await this.ended) ?? null }
  async path() { const error = await this.ended; if (error) throw new Error(`download.path: ${error}`); return this._file }
  async saveAs(path: string) { const from = await this.path(); await mkdir(dirname(path), { recursive: true }); await copyFile(from, path) }
  async createReadStream() { return createReadStream(await this.path()) }
  async delete() { await this.ended; await rm(this._file, { force: true }) }
  /** Stops a download that is still going. `failure()` then says `canceled`. */
  async cancel() { await this._stop() }
}

export class BrowserContext implements ContextHost {
  readonly clock = new Clock(this)
  readonly request: APIRequestContext
  /** @internal */ readonly _routes: RouteEntry[] = []
  /** There has been more than one page at a time.
   * @internal */
  _crowded = false
  /** @internal */ _ownsBrowser = false
  /** @internal */ readonly _socketRoutes: SocketEntry[] = []
  /** @internal */ readonly _bindings = new Map<string, (source: any, ...args: any[]) => unknown>()
  /** @internal */ readonly _videos = new Map<Page, Video>()
  /** @internal */ readonly _recorders = new Set<HarRecorder>()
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
  /** Its test is over, though the browser is still busy clearing it.
   * @internal */
  _left = false
  /** Errors thrown inside route handlers. The runner turns them into test failures.
   * @internal */
  _reportError: (error: Error) => void = (error) => { queueMicrotask(() => { throw error }) }
  readonly tracing = new Tracing(this)

  /** @internal */ constructor(private readonly _browser: Browser, readonly _driver: ContextDriver, readonly _options: ContextOptions) {
    this._emulation = BrowserContext.emulation(_options)
    // The browser remembers a login for as long as the context lives.
    if (_options.httpCredentials || _options.proxy) this._spoil('a login')
    _driver.host = this
    this.request = new APIRequestContext(() => ({ baseURL: _options.baseURL, extraHTTPHeaders: _options.extraHTTPHeaders, httpCredentials: this._emulation.credentials, ignoreHTTPSErrors: _options.ignoreHTTPSErrors, userAgent: _options.userAgent, proxy: _options.proxy ?? _browser._proxy }), _driver)
  }
  /** @internal */ static emulation(options: ContextOptions): Emulation {
    return {
      viewport: options.viewport === undefined ? { width: 1280, height: 720 } : options.viewport, screen: options.screen, deviceScaleFactor: options.deviceScaleFactor, isMobile: options.isMobile, hasTouch: options.hasTouch, userAgent: options.userAgent, locale: options.locale ?? 'en-US',
      timezoneId: options.timezoneId, javaScriptEnabled: options.javaScriptEnabled, bypassCSP: options.bypassCSP, offline: options.offline, headers: options.extraHTTPHeaders, credentials: options.httpCredentials ? logins(options.httpCredentials) : undefined, ignoreHTTPSErrors: options.ignoreHTTPSErrors,
      colorScheme: options.colorScheme, reducedMotion: options.reducedMotion ?? undefined, forcedColors: options.forcedColors ?? undefined, contrast: options.contrast ?? undefined,
    }
  }
  /** The tabs of a browser we joined, exactly as their owner has them.
   * @internal */
  static async joined(browser: Browser): Promise<BrowserContext> {
    const downloadsPath = browser._downloadsPath ? await mkdtemp(join(browser._downloadsPath, 'bonker-dl-')) : scratch('downloads')
    const options: ContextOptions = { viewport: null, colorScheme: null }
    const driver = await browser._driver.ownContext!({ emulation: { viewport: null, colorScheme: null }, downloadsPath, acceptDownloads: true })
    const context = new BrowserContext(browser, driver, options)
    context._emulation = { viewport: null, colorScheme: null }
    context.downloadsPath = downloadsPath
    context.theirs = true
    await context._join()
    return context
  }
  /** @internal */ async _join() {
    const joining = (this.joining = new Set<Page>())
    await this._driver.join!()
    await Promise.all([...joining].map(async (page) => {
      const started = page._start().then(() => true, () => false)
      if (await Promise.race([started, Promise.resolve(false)])) return
      // It sleeps. Should it wake up, it is announced like a new tab.
      this.open.delete(page)
      void started.then((awake) => { if (awake && !page.isClosed()) { this.open.add(page); this.events.emit('page', page) } })
    }))
    this.joining = undefined
  }
  private joining?: Set<Page>
  /** @internal */ static async open(browser: Browser, options: ContextOptions, own = false): Promise<BrowserContext> {
    refuse('browser.newContext', gapsOf('Browser', 'newContext'), [options])
    const context = await BrowserContext.on(browser, options, (setup) => browser._driver[own ? 'ownContext' : 'newContext']!(setup))
    await context.furnish()
    await context.prepare()
    return context
  }
  private static async on(browser: Browser, options: ContextOptions, from: (setup: ContextDriverOptions) => Promise<ContextDriver>) {
    if (browser._downloadsPath) await mkdir(browser._downloadsPath, { recursive: true })
    const downloadsPath = browser._downloadsPath ? await mkdtemp(join(browser._downloadsPath, 'bonker-dl-')) : scratch('downloads')
    const driver = await from({ emulation: BrowserContext.emulation(options), downloadsPath, acceptDownloads: options.acceptDownloads !== false, proxy: options.proxy, login: options.proxy ?? browser._proxy })
    const context = new BrowserContext(browser, driver, options)
    context.downloadsPath = downloadsPath
    if (options.recordHar) context._record(options.recordHar)
    if (options.serviceWorkers === 'block') context.userScripts.push("if (navigator.serviceWorker) navigator.serviceWorker.register = async () => { console.warn('Service Worker registration blocked by Bonker') }")
    return context
  }
  /** Gives the context what its options say the browser should already know. */
  private async furnish() {
    const { permissions, geolocation, storageState } = this._options
    if (permissions?.length) await this._driver.grantPermissions(undefined, permissions)
    if (geolocation) await this.setGeolocation(geolocation)
    if (storageState) {
      const state: StorageState = typeof storageState === 'string' ? JSON.parse(await readFile(storageState, 'utf8')) : storageState
      if (state.cookies?.length) await this._driver.setCookies(state.cookies)
      await this.give(state.origins ?? [])
    }
  }

  // ---- from one test to the next

  /** What happened in here that can't be taken back for certain. Such a context ends with its test. */
  private spoiled?: string
  /** @internal */ _spoil(why: string) { this.spoiled ??= why }
  private renewals = 0
  /** Whether it has had a page. */
  private used = false
  /** The cookies right after it was made ready, to see whether an answer that came late has added one. */
  private jar?: string
  /** Ends this context and passes on what the browser keeps for it: a new context with a new tab, where the site's
   *  scripts are compiled already. Nothing of this object goes along, so its routes, scripts, bindings and settings
   *  end here. What the browser itself keeps, the cookies and what sites have stored, is cleared. Gives nothing when
   *  that can't be done for certain, or isn't done in time.
   * @internal */
  async _renew(): Promise<{ context: BrowserContext; page: Page } | undefined> {
    this._left = true
    const old = this._pages()
    const byPage = this._driver.clearsByPage
    if (byPage && this._options.javaScriptEnabled === false) this._spoil('no JavaScript')
    const why = this.spoiled ?? (this.closed || !this._driver.passOn || this._browser._slowToPass > 1 || this._videos.size || this._recorders.size || this.renewals >= 100 ? 'never' : old.length !== (this.used ? 1 : 0) || old[0]?.isClosed() || old[0]?._dialogs ? 'tabs' : undefined)
    if (why) { await this.close(); return }
    // A page that is stuck in a script of its own can't clear up. That says nothing about the browser, so the next test is asked again.
    if (byPage && old[0] && !(await old[0].mainFrame()._answers(500))) { await this.close(); return }
    let next: BrowserContext | undefined
    const work = async () => {
      if (byPage && old[0]) await this.forget(old[0])
      if (byPage && old[0]?._outlived()) throw new Error('A request goes on without its page')
      next = await BrowserContext.on(this._browser, this._options, (setup) => this._driver.passOn!(setup))
      next.renewals = this.renewals + 1
      await next.prepare()
      // Opened while the old tab is still there, because the process ends with the last one in it.
      const page = await next.newPage()
      // A tab that a page opened has that page's site for a home, until it goes somewhere itself.
      if (byPage && await page.mainFrame()._unlink()) await page.goto('about:blank', { waitUntil: 'domcontentloaded' })
      await old[0]?.close()
      await next._driver.sweep!(page.driver, [...this.visited])
      if ((await next._driver.cookies()).length) throw new Error('A cookie came back')
      await next.furnish()
      next.jar = JSON.stringify(await next._driver.cookies())
      return { context: next, page }
    }
    try {
      const ready = await within(work(), deadline(2000, 2000), () => 'The context took too long')
      await this.end(async () => {})
      this._browser._slowToPass = 0
      return ready
    } catch (error) {
      // A browser that is too slow at this would cost every test after this one the same two seconds. Where the page has
      // to do the work it may have been the page, so there it takes two in a row.
      if (error instanceof TimeoutError) this._browser._slowToPass += byPage ? 1 : 2
      await Promise.all([this.close(), next?.close()])
    }
  }
  /** Has every site forget what it kept, in the last page of a test that is over. */
  private async forget(page: Page) {
    await this.events.removeAllListeners()
    this._routes.length = this.userScripts.length = 0
    // The site it is on comes last, because the next tab starts in the process of the site that opens it.
    await page._endRequests()
    const last = originOf(page.url())
    const sites = [...this.visited].sort((one, other) => Number(one === last) - Number(other === last))
    await page._goBack(sites, `(() => {${KEEP}; return __bonkerModule.forget()})()`)
  }
  /** Whether it is still as it was made ready. @internal */
  async _untouched() { return this.jar === undefined || this.jar === JSON.stringify(await this._driver.cookies()) }
  private async prepare() { await this._driver.preparePages?.({ scripts: this._scripts, binding: this._bindings.size || this._socketRoutes.length ? '__bonkerCall' : undefined, routing: this._routes.length > 0, headers: this._emulation.headers }) }

  /** @internal */ _record(options: RecordHar, page?: Page) {
    if (!options.path) throw new Error('recordHar needs a path to write to')
    this._recorders.add(new HarRecorder(options, this._options.baseURL, { name: this._browser.browserType().name(), version: this._browser.version() }, page))
    this.request._sent ??= (url, sending, answer) => { for (const recorder of this._recorders) recorder.sent(url, sending, answer) }
  }
  /** @internal */ async _fromHar(path: string, { url, notFound = 'abort', update, updateContent = 'attach', updateMode = 'minimal' }: RouteFromHar, page?: Page) {
    if (update) return this._record({ path, content: updateContent, mode: updateMode, urlFilter: url }, page)
    const player = await HarPlayer.open(path).catch((error: Error) => { throw new Error(`routeFromHAR: ${error.message}`) })
    await (page ?? this).route(url ?? '**/*', (route, request) => player.answer(route, request, notFound))
  }
  /** Answers every page from a recording instead of the network, or makes that recording with `update`. */
  async routeFromHAR(path: string, options: RouteFromHar = {}) { await this._fromHar(path, options) }

  // ---- from the engine

  pageCreated(driver: PageDriver): PageHost {
    const page = new Page(driver, this)
    this.open.add(page)
    this.used = true
    this.byDriver.set(driver, page)
    page._prepare()
    if (this.open.size > 1 && !this.behind) this._spoil('a second tab')
    if (this.open.size > 1 && !this._crowded) { this._crowded = true; if (this.open.size) void this.syncRoutes() }
    if (this.joining) this.joining.add(page)
    else if (driver.openerId || driver.ours !== undefined) {
      queueMicrotask(async () => {
        await page._start().catch(() => {})
        // newPage announces its own.
        if (driver.ours && !driver.openerId) return
        // A popup is announced once it can be asked questions, where it is among them.
        await page._addressed().catch(() => {})
        const opener = this.openerOf(driver)
        this.events.emit('page', page)
        opener?.events.emit('popup', page)
      })
    }
    return page
  }
  private openerOf(driver: PageDriver) {
    return [...this.open].find((entry) => (entry.driver as any).targetId === driver.openerId || (entry.driver as any).id === driver.openerId)
  }
  downloadStarted({ pageDriver, id, url, name }: { pageDriver?: PageDriver; id: string; url: string; name?: string }) {
    this._spoil('a download')
    for (const waiting of this.open) waiting._gotFile()
    const from = pageDriver && this.byDriver.get(pageDriver)
    // A tab that opens only for a file never gets a document. Its opener asked for the file.
    const page = (from && !from.mainFrame()?._url && this.openerOf(from.driver)) || from || [...this.open][0]
    if (!page) return
    const main = page.mainFrame()
    if (main._leaving) { main._leaving = undefined; main._changed() }
    const download = new Download(page, url, join(this.downloadsPath!, id), async () => { await this._driver.cancelDownload?.(id); this.downloads.get(id)?._end('canceled') })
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
  downloadFinished(id: string, error?: string, path?: string) { const download = this.downloads.get(id); if (path && download) download._file = path; download?._end(error) }
  /** @internal */ _pageClosed(page: Page) { this.open.delete(page); this.byDriver.delete(page.driver) }
  /** @internal */ _emit(name: string, payload: any) { this.events.emit(name, payload) }
  /** @internal */ _listenerCount(name: string) { return this.events.listenerCount(name) }
  /** @internal */ get _scripts() { return [workScript, ...this.userScripts] }
  /** @internal */ async _setClock(script: string) {
    // The first installation appends, so it runs after scripts that are already there.
    const known = this.userScripts.findIndex((entry) => entry.includes('__bonkerClock.install('))
    if (known >= 0) this.userScripts[known] = script
    else this.userScripts.push(script)
    await this.prepare()
    await Promise.all(this._pages().map((page) => page._syncScripts()))
  }
  /** What an action gets when nobody chose a limit. @internal */ _usual = 30_000
  /** @internal */ _timeout() { return this.timeout ?? this._usual }
  /** @internal */ _chosen() { return Boolean(this.timeout) }
  /** @internal */ _navigationTimeout() { return this.navigationTimeout ?? this.timeout ?? 30_000 }

  // ---- the context

  browser(): Browser | null { return this._browser }
  pages() { return this._pages().filter((page) => page !== this.waiting?.page) }
  /** The one opened ahead of time too, which gets every setting the others get. @internal */
  _pages() { return [...this.open] }
  /** A page nobody has asked for yet, and how many scripts there were when it opened. */
  private waiting?: { page: Page; scripts: number }
  /** Keeps a page back until the test asks for one. @internal */
  _hold(page: Page) { this.waiting = { page, scripts: this.userScripts.length } }

  // ---- what sites keep

  /** Every site a page has been to. */
  private readonly visited = new Set<string>()
  /** What a site is given the moment a page first gets there, which costs nothing before that. */
  private readonly seeds = new Map<string, Kept['localStorage']>()
  private seedScript?: string
  /** `above` is the page around it, for a frame. @internal */ _went(url: string, above?: string) {
    const origin = originOf(url)
    // What a site keeps inside another one is out of reach of its own page, and so is what files keep.
    if (this._driver.clearsByPage && (origin ? above !== undefined && originOf(above) !== origin : url.startsWith('file:'))) this._spoil('a site inside another')
    if (!origin) return
    this.visited.add(origin)
    // Only once: a site that has been signed out of stays that way in the next tab.
    if (this.seeds.delete(origin)) void this.sow().catch(() => {})
  }
  private async sow() {
    const before = this.seedScript
    this.seedScript = this.seeds.size ? `(() => { try { const all = ${JSON.stringify(Object.fromEntries(this.seeds))}; const mine = all[location.origin]; if (!mine || sessionStorage.__bonkerSeeded) return; for (const { name, value } of mine) if (localStorage.getItem(name) === null) localStorage.setItem(name, value); sessionStorage.__bonkerSeeded = '1' } catch {} })()` : undefined
    const at = before === undefined ? -1 : this.userScripts.indexOf(before)
    // An empty one keeps its place, so the scripts after it aren't added again.
    if (at >= 0) this.userScripts[at] = this.seedScript ?? ''
    else if (this.seedScript) this.userScripts.unshift(this.seedScript)
    if (at >= 0 && !this.seedScript) this.seedScript = ''
    await this.prepare()
    await Promise.all(this._pages().map((page) => page._syncScripts()))
  }
  private async give(origins: StorageState['origins']) {
    const heavy = origins.filter(({ indexedDB, opfs }) => indexedDB?.length || opfs?.length)
    for (const entry of origins) if (!heavy.includes(entry) && entry.localStorage?.length) this.seeds.set(entry.origin, entry.localStorage)
    if (this.seeds.size) await this.sow()
    for (const { origin } of heavy) this.visited.add(origin)
    await this.backstage(heavy.map(({ origin }) => origin), (page, origin) => page.evaluate(`(() => {${KEEP}; return __bonkerModule.fill(${JSON.stringify(heavy.find((entry) => entry.origin === origin))})})()`))
  }
  private behind = 0
  /** Goes to each site in a tab nobody hears about, where an empty page stands in for the site. */
  private async backstage(origins: string[], work: (page: Page, origin: string) => Promise<unknown>) {
    if (!origins.length) return
    this.behind++
    const driver = await this._driver.newPage().finally(() => { this.behind-- })
    const page = this.byDriver.get(driver)!
    page._backstage = true
    this.open.delete(page)
    try {
      await page._start()
      await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: '<html></html>' }))
      for (const origin of origins) { await page.goto(origin); await work(page, origin) }
    } finally { await page.close().catch(() => {}) }
  }
  async storageState({ path, indexedDB = false, opfs = false }: { path?: string; indexedDB?: boolean; opfs?: boolean } = {}): Promise<StorageState> {
    const found = new Map<string, Kept>([...this.seeds].map(([origin, localStorage]) => [origin, { localStorage }]))
    const collect = `(() => {${KEEP}; return __bonkerModule.collect(${indexedDB}, ${opfs})})()`
    for (const page of this._pages()) for (const frame of page.frames()) {
      const origin = originOf(frame.url())
      // A page that is busy or leaving is not worth waiting for: its site can be read backstage.
      if (origin && !found.has(origin)) await within(frame.evaluate(collect) as Promise<Kept>, deadline(1000, 1000), () => 'busy').then((kept) => { found.set(origin, kept) }, () => {})
    }
    // In a person's own browser nothing opens that they didn't ask for.
    if (!this.theirs) await this.backstage([...this.visited].filter((origin) => !found.has(origin)), async (page, origin) => { found.set(origin, await page.evaluate(collect) as Kept) })
    const origins = [...found].filter(([, kept]) => kept.localStorage.length || kept.indexedDB?.length || kept.opfs?.length).map(([origin, kept]) => ({ origin, ...kept }))
    const state: StorageState = { cookies: await this._driver.cookies(), origins }
    if (path) { await mkdir(dirname(path), { recursive: true }); await writeFile(path, JSON.stringify(state, null, 2)) }
    return state
  }
  /** Forgets who was signed in, everywhere, and starts from this state. Pages that are open see it on their next load. */
  async setStorageState(given: string | StorageState) {
    const state: StorageState = typeof given === 'string' ? JSON.parse(await readFile(given, 'utf8')) : given
    await this._driver.clearCookies()
    if (state.cookies?.length) await this._driver.setCookies(state.cookies)
    const next = new Map((state.origins ?? []).map((entry) => [entry.origin, entry]))
    if (this.seeds.size) { this.seeds.clear(); await this.sow() }
    await this.backstage([...new Set([...this.visited, ...next.keys()])], (page, origin) => page.evaluate(`(() => {${KEEP}; return __bonkerModule.restore(${JSON.stringify(next.get(origin) ?? {})})})()`))
    for (const origin of next.keys()) this.visited.add(origin)
  }

  /** Whether a handler of the test is still at work. @internal */
  _busy() { return this.events.busy() }
  /** Only Chromium shows them, so the list is empty in WebKit. */
  serviceWorkers(): Worker[] {
    if (this.theirs) throw new Error("browserContext.serviceWorkers: not in a browser you joined, because watching the person's service workers would keep them from going to sleep")
    return [...this.crew.values()]
  }
  /** The person's own context, in a browser we joined. */
  private theirs = false
  private readonly crew = new Map<WorkerDriver, Worker>()
  guestSeen(type: string) { this._spoil(type) }
  serviceWorkerStarted(driver: WorkerDriver) {
    this._spoil('a service worker')
    const worker = new Worker(driver, () => this._timeout())
    this.crew.set(driver, worker)
    this.events.emit('serviceworker', worker)
  }
  serviceWorkerEnded(driver: WorkerDriver) {
    const worker = this.crew.get(driver)
    this.crew.delete(driver)
    worker?._closed()
  }
  serviceWorkerSaid({ type, text, args, location, worker: driver }: ConsoleInfo) {
    const worker = this.crew.get(driver!)
    if (!worker) return
    if (!this._listenerCount('console') && !worker._heard('console')) { for (const arg of args) if (arg.objectId) driver!.release(arg.objectId); return }
    const message = new ConsoleMessage(null, type, text, args, location, worker)
    worker._emit('console', message)
    this.events.emit('console', message)
  }
  backgroundPages() { return [] }
  newPage(): Promise<Page> { return going(this.addPage()) }
  private async addPage(): Promise<Page> {
    if (this.closed) throw new Error('browserContext.newPage: Target page, context or browser has been closed')
    const { waiting } = this
    this.waiting = undefined
    if (waiting && !waiting.page.isClosed()) {
      for (const script of this.userScripts.slice(waiting.scripts)) await waiting.page.evaluate(script).catch(() => {})
      this.events.emit('page', waiting.page)
      return waiting.page
    }
    const driver = await this._driver.newPage()
    const page = this.byDriver.get(driver)!
    await page._start()
    // Init scripts belong in the empty page a tab starts with too. They miss it in WebKit, and in the whole Chrome,
    // where that page can be there before we are.
    if (this._options.javaScriptEnabled !== false) await page.mainFrame()._catchUp(this._scripts)
    if (this._options.recordVideo) { const video = new Video(page, this._options.recordVideo); this._videos.set(page, video); await video._begin() }
    this.events.emit('page', page)
    return page
  }
  on(name: string, handler: (payload: any) => any): this { this.events.on(name, handler); return this }
  once(name: string, handler: (payload: any) => any): this { this.events.once(name, handler); return this }
  addListener(name: string, handler: (payload: any) => any): this { return this.on(name, handler) }
  off(name: string, handler: (payload: any) => any): this { this.events.off(name, handler); return this }
  removeListener(name: string, handler: (payload: any) => any): this { return this.off(name, handler) }
  prependListener(name: string, handler: (payload: any) => any): this { this.events.prependListener(name, handler); return this }
  async removeAllListeners(name?: string, options?: { behavior?: StopBehavior }) { await this.events.removeAllListeners(name, options) }
  async waitForEvent(name: string, options: EventOptions = {}): Promise<any> {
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
  async addInitScript(script: string | Function | { path?: string; content?: string }, arg?: unknown) { this.userScripts.push(await initScript(script, arg)); await this.prepare(); await Promise.all(this._pages().map((page) => page._syncScripts())) }
  async exposeBinding(name: string, handler: (source: any, ...args: any[]) => unknown) { this._bindings.set(name, handler); const before = this.userScripts; await Promise.all(this._pages().map((page) => page._bind(name, before))); if (!this._pages().length) await Page.prototype._bind.call({ _listenIn: async () => {}, _syncScripts: async () => {}, frames: () => [] } as any, name, before); await this.prepare() }
  async exposeFunction(name: string, handler: (...args: any[]) => unknown) { await this.exposeBinding(name, (_source, ...args) => handler(...args)) }
  private async syncRoutes() { await this.prepare(); await Promise.all(this._pages().map((page) => page._syncRouting())) }
  async route(match: UrlMatch, handler: RouteHandler, { times }: { times?: number } = {}) { this._routes.push(routeEntry(match, handler, times)); await this.syncRoutes() }
  /** Puts the test between every page and its sockets. Counts for documents that load after this. */
  async routeWebSocket(match: UrlMatch, handler: SocketEntry['handler']) {
    this._socketRoutes.push({ match, handler })
    if (!this.userScripts.includes(socketScript)) this.userScripts.push(socketScript)
    await this.prepare()
    await Promise.all(this._pages().map(async (page) => { await page._listenIn(); await page._syncScripts() }))
  }
  async unroute(match: UrlMatch, handler?: RouteHandler) { for (const entry of [...this._routes]) if (String(entry.match) === String(match) && (!handler || entry.handler === handler)) this._routes.splice(this._routes.indexOf(entry), 1); await this.syncRoutes() }
  async unrouteAll({ behavior }: { behavior?: StopBehavior } = {}) { const ended = await stopRoutes(this._routes, behavior); await ended(); await this.syncRoutes() }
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
  async grantPermissions(permissions: string[], options: { origin?: string } = {}) { this._spoil('permissions'); await this._driver.grantPermissions(options.origin, permissions) }
  async clearPermissions() { this._spoil('permissions'); await this._driver.clearPermissions() }
  async setGeolocation(position: { latitude: number; longitude: number; accuracy?: number } | null) {
    await this._driver.setGeolocation(position ?? undefined)
    if (this._browser.browserType().name() === 'chromium') { this.geolocation = position; await Promise.all(this._pages().map((page) => (page.driver as any).client.send('Emulation.setGeolocationOverride', position ? { accuracy: 0, ...position } : {}))) }
  }
  /** @internal */ geolocation?: { latitude: number; longitude: number; accuracy?: number } | null
  async setExtraHTTPHeaders(headers: Record<string, string>) { this._emulation = { ...this._emulation, headers }; await this.prepare(); await Promise.all(this._pages().map((page) => page.setExtraHTTPHeaders({}))) }
  async setHTTPCredentials(given: Login | Login[] | null) { this._spoil('a login'); const credentials = given ? logins(given) : undefined; this._emulation = { ...this._emulation, credentials }; await Promise.all(this._pages().map((page) => { page._emulation = { ...page._emulation, credentials }; return page.driver.emulate(page._emulation, ['credentials']) })) }
  async setOffline(offline: boolean) { this._spoil('offline'); this._emulation = { ...this._emulation, offline }; await Promise.all(this._pages().map((page) => page._setOffline(offline))) }
  async newCDPSession(target: Page | Frame): Promise<CDPSession> { this._spoil('a protocol session'); return new CDPSession(await (target instanceof Page ? target : target._page).driver.session()) }
  isClosed() { return this.closed }
  async close({ reason }: { reason?: string } = {}) {
    if (this.closed) return
    if (reason) for (const page of this.open) page._endWith(reason)
    await going(this.end(() => this._driver.close()))
  }
  private async end(letGo: () => Promise<void>) {
    this.closed = true
    await Promise.all([...[...this._videos.values()].map((video) => video._stop().catch(() => {})), ...[...this._recorders].map((recorder) => recorder.save())])
    await letGo()
    // The context a browser came with ends with the browser, or with our visit to it.
    if (this._ownsBrowser) await this._browser._driver.close()
    for (const page of [...this.open]) page.closed()
    for (const download of this.downloads.values()) download._end('canceled')
    this._browser._contextClosed(this)
    this.events.emit('close', this)
    if (this.downloadsPath) await rm(this.downloadsPath, { recursive: true, force: true })
  }
  async [Symbol.asyncDispose]() { await this.close() }
}
