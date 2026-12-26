import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Emulation, PageDriver, PageHost, Paused, Rect, Remote, RequestInfo, ResponseInfo, Size } from '../engine/driver.ts'
import { deadline, Emitter, functionText, resolveUrl, sleep, TimeoutError, unpack, urlMatches, within, type Deadline, type UrlMatch } from './util.ts'
import { Frame, World, type NavigateOptions, type WaitUntil } from './frame.ts'
import { ElementHandle, JSHandle } from './handle.ts'
import { Locator, LocatorOwner, setFiles } from './locator.ts'
import { Keyboard, Mouse, Touchscreen } from './input.ts'
import { Request, Response, Route, runRoutes, WebSocket, type FilePayload, type RouteEntry, type RouteHandler } from './network.ts'
import type { BrowserContext } from './context.ts'
import type { Clock } from './clock.ts'
import { film, track, type FilmOptions, type Motion, type TrackOptions } from './motion.ts'
import type { Step } from '../page/select.ts'

export type ScreenshotOptions = {
  path?: string; type?: 'png' | 'jpeg' | 'webp'; quality?: number; fullPage?: boolean; clip?: Rect; omitBackground?: boolean; animations?: 'disabled' | 'allow'; caret?: 'hide' | 'initial'
  scale?: 'css' | 'device'; mask?: Locator[]; maskColor?: string; style?: string; timeout?: number
  /** Smaller PNG files, for about three times the encoding time. */ compact?: boolean
}
export type MediaOptions = Pick<Emulation, 'media' | 'colorScheme' | 'reducedMotion' | 'forcedColors' | 'contrast'>

export class ConsoleMessage {
  /** @internal */ constructor(private readonly _page: Page, private readonly _type: string, private readonly _text: string, private readonly _args: Remote[], private readonly _location: { url: string; lineNumber: number; columnNumber: number }) {}
  type() { return this._type }
  text() { return this._text }
  args(): JSHandle[] { return this._args.map((remote) => this._page.mainFrame()._handle(remote)) }
  location() { return this._location }
  page() { return this._page }
  toString() { return this._text }
}
export class Dialog {
  private settled = false
  /** @internal */ constructor(private readonly _page: Page, private readonly info: { type: string; message: string; defaultValue: string; answer: (accept: boolean, text?: string) => Promise<void> }) {}
  type() { return this.info.type }
  message() { return this.info.message }
  defaultValue() { return this.info.defaultValue }
  page() { return this._page }
  private async answer(accept: boolean, text?: string) { if (this.settled) throw new Error('Cannot accept or dismiss dialog which is already handled!'); this.settled = true; this._page._dialogs--; await this.info.answer(accept, text) }
  async accept(text?: string) { await this.answer(true, text ?? (this.info.type === 'prompt' ? this.info.defaultValue : undefined)) }
  async dismiss() { await this.answer(false) }
}
export class FileChooser {
  /** @internal */ constructor(private readonly _page: Page, private readonly _element: ElementHandle, private readonly multiple: boolean) {}
  element() { return this._element }
  isMultiple() { return this.multiple }
  page() { return this._page }
  async setFiles(files: string | string[] | FilePayload | FilePayload[]) { await setFiles(this._element, files) }
}

type Commit = { request: Request; _superseded?: boolean }

export class Page extends LocatorOwner implements PageHost {
  readonly keyboard = new Keyboard(this)
  readonly mouse = new Mouse(this)
  readonly touchscreen = new Touchscreen(this)
  /** @internal */ readonly events = new Emitter()
  /** @internal */ readonly _documents = new Map<string, Commit>()
  /** @internal */ readonly _gone: { promise: Promise<never>; end: (error: Error) => void }
  /** @internal */ _dialogs = 0
  /** @internal */ _slowMo = 0
  private readonly frameMap = new Map<string, Frame>()
  private main!: Frame
  private closing = false
  private isGone = false
  private readonly requests = new Map<string, Request>()
  private readonly sockets = new Map<string, WebSocket>()
  private readonly routes: RouteEntry[] = []
  private readonly bindings = new Map<string, (source: any, ...args: any[]) => unknown>()
  private readonly scripts: string[] = []
  private timeout?: number
  private navigationTimeout?: number
  /** @internal */ _emulation: Emulation
  private pausedFirst = new Map<string, Paused>()
  /** What went wrong on the page since it opened, for reports.
   * @internal */
  /** When something last came in or went out, for telling a page that is loading from one that is done. */
  private traffic = 0
  /** @internal */ _loading(ms: number) { return performance.now() - this.traffic < ms || this.frames().some((frame) => frame._inflight.size > 0) }
  readonly _trouble: { kind: 'console' | 'error' | 'request'; text: string; at: number }[] = []

  /** @internal */ constructor(readonly driver: PageDriver, private readonly _context: BrowserContext) {
    super()
    let end!: (error: Error) => void
    const promise = new Promise<never>((_, reject) => { end = reject })
    promise.catch(() => {})
    this._gone = { promise, end }
    this._emulation = { ..._context._emulation }
  }

  // ---- events from the engine

  frameAttached(id: string, parentId: string | undefined) {
    if (this.frameMap.has(id)) return
    const parent = parentId ? this.frameMap.get(parentId) : undefined
    if (!parentId && this.main) { this.frameMap.delete(this.main._id); this.frameMap.set(id, this.main); (this.main as { _id: string })._id = id; return }
    const frame = new Frame(this, id, parent)
    this.frameMap.set(id, frame)
    if (!parentId) this.main = frame
    else this.emit('frameattached', frame)
  }
  frameDetached(id: string) {
    const frame = this.frameMap.get(id)
    if (!frame) return
    for (const child of [...frame._children]) this.frameDetached(child._id)
    this.frameMap.delete(id)
    frame._detach()
    this.emit('framedetached', frame)
  }
  frameNavigated({ id, parentId, url, name, loaderId }: { id: string; parentId?: string; url: string; name?: string; loaderId?: string }, initial: boolean) {
    if (!this.frameMap.has(id)) this.frameAttached(id, parentId)
    const frame = this.frameMap.get(id)!
    if (initial && frame._loaderId === loaderId && frame._url === url) return
    for (const child of [...frame._children]) this.frameDetached(child._id)
    frame._committed(url, name, loaderId)
    frame._moves++
    if (initial && url === 'about:blank') { frame._events.add('domcontentloaded'); frame._events.add('load') }
    if (!initial) this.emit('framenavigated', frame)
  }
  frameMovedWithin(id: string, url: string) {
    const frame = this.frameMap.get(id)
    if (!frame) return
    frame._url = url
    frame._moves++
    if (frame._leaving && !frame._leaving.loaderId) frame._leaving = undefined
    frame._changed()
    this.emit('framenavigated', frame)
  }
  frameLifecycle(id: string, event: 'domcontentloaded' | 'load') {
    const frame = this.frameMap.get(id)
    if (!frame || frame._events.has(event)) return
    if (event === 'load' && !frame._events.has('domcontentloaded')) frame._events.add('domcontentloaded')
    frame._events.add(event)
    frame._changed()
    if (frame === this.main) this.emit(event, this)
  }
  navigationStarted(id: string, loaderId?: string) {
    const frame = this.frameMap.get(id)
    if (!frame) return
    frame._leaving = { loaderId }
    // A newer navigation replaces the one still on its way.
    if (loaderId) for (const [other, entry] of this._documents) if (other !== loaderId && entry.request._info.frameId === id && !entry.request._finished && frame._loaderId !== other) entry._superseded = true
    frame._changed()
  }
  navigationFailed(id: string | undefined, loaderId: string | undefined, error: string) {
    const frame = id ? this.frameMap.get(id) : [...this.frameMap.values()].find((entry) => entry._leaving) ?? this.main
    if (!frame) return
    frame._failures.push({ loaderId, error })
    frame._leaving = undefined
    frame._changed()
  }
  contextCreated(frameId: string, contextId: any, key: object) {
    const frame = this.frameMap.get(frameId)
    if (!frame) return
    const world = new World(frame, contextId, key)
    frame._setWorld(world)
  }
  contextDestroyed(contextId: any, key: object) { for (const frame of this.frameMap.values()) frame._dropWorld((world) => world.id === contextId && world.key === key) }
  contextsCleared(key: object, frameId?: string) { for (const frame of this.frameMap.values()) if (!frameId || frame._id === frameId) frame._dropWorld((world) => world.key === key) }
  consoleMessage({ type, text, args, location }: { type: string; text: string; args: Remote[]; location: { url: string; lineNumber: number; columnNumber: number } }) {
    if (type === 'error') this.note('console', text)
    const heard = this.events.listenerCount('console') || this._context._listenerCount('console')
    if (heard) this.emit('console', new ConsoleMessage(this, type, text, args, location))
    // Arguments nobody reads would pin page memory for the life of the page.
    else for (const arg of args) if (arg.objectId) this.driver.release(arg.objectId)
  }
  pageError({ name, message, stack }: { name: string; message: string; stack: string }) {
    this.note('error', `${name}: ${message}`)
    const error = new Error(message)
    error.name = name
    error.stack = stack
    this.emit('pageerror', error)
    this._context._emit('weberror', { error: () => error, page: () => this })
  }
  private note(kind: 'console' | 'error' | 'request', text: string) { this._trouble.push({ kind, text: text.slice(0, 2000), at: Date.now() }); if (this._trouble.length > 200) this._trouble.shift() }
  dialogOpened(info: { type: string; message: string; defaultValue: string; answer: (accept: boolean, text?: string) => Promise<void> }) {
    this._dialogs++
    const dialog = new Dialog(this, info)
    const heard = this.events.listenerCount('dialog') + this._context._listenerCount('dialog')
    if (heard) { this.emit('dialog', dialog); return }
    // Nobody listens, so answer it: a page that waits on a dialog is a page that hangs.
    void (info.type === 'beforeunload' ? dialog.accept() : dialog.dismiss()).catch(() => {})
  }
  bindingCalled(name: string, payload: string, contextId: any) {
    const frame = [...this.frameMap.values()].find((entry) => (entry as any).world?.id === contextId) ?? this.main
    if (name !== '__bonkerCall') return
    const { name: called, id, args } = JSON.parse(payload)
    const handler = this.bindings.get(called) ?? this._context._bindings.get(called)
    void (async () => {
      let answer: { v?: unknown; e?: { message: string; stack?: string } }
      try { answer = { v: await handler!({ context: this._context, page: this, frame }, ...args.map(unpack)) } } catch (error) { answer = { e: { message: (error as Error).message, stack: (error as Error).stack } } }
      await frame.evaluate(({ id, v, e }) => { const entry = (window as any).__bonkerCalls; const waiting = entry.get(id); entry.delete(id); if (e) waiting[1](Object.assign(new Error(e.message), { stack: e.stack })); else waiting[0](v) }, { id, ...answer } as any).catch(() => {})
    })()
  }
  fileChooserOpened(frameId: string, element: { objectId?: string; backendNodeId?: number }, multiple: boolean) {
    const frame = this.frameMap.get(frameId) ?? this.main
    void (async () => {
      const remote = element.objectId ? { type: 'object', subtype: 'node', objectId: element.objectId } : await this.driver.adoptNode((await frame._world(deadline(5000, 5000))).id, element.backendNodeId!)
      const handle = new ElementHandle(frame, remote)
      this.emit('filechooser', new FileChooser(this, handle, multiple || (await handle.evaluate((node: HTMLInputElement) => node.multiple))))
    })().catch(() => {})
  }
  requestSent(info: RequestInfo) {
    const from = info.redirectedFrom ? this.requests.get(info.redirectedFrom) : undefined
    const frame = info.frameId ? this.frameMap.get(info.frameId) : undefined
    const request = new Request(this, info, frame ?? this.main)
    if (from) {
      request._from = from
      from._to = request
      // Firefox has already said so by itself.
      if (!from._finished) { from._finished = true; from._settle(); frame?._inflight.delete(info.id); this.emit('requestfinished', from) }
    }
    this.requests.set(info.id, request)
    if (info.documentId) this._documents.set(info.documentId, { request })
    if (frame && info.resourceType !== 'websocket' && info.resourceType !== 'eventsource') { frame._inflight.add(info.id); if (codeTypes.has(info.resourceType)) frame._code.add(info.id); frame._idle() }
    const paused = this.pausedFirst.get(info.id)
    if (paused) { this.pausedFirst.delete(info.id); this.offer(request, paused) }
    else if (!this._routing()) this.emit('request', request)
    else this.unannounced.add(request)
  }
  /** With routing on, a request is announced when it pauses, so handlers and events agree on order. */
  private readonly unannounced = new Set<Request>()
  private announce(request: Request) { if (this.unannounced.delete(request)) this.emit('request', request) }
  responseReceived(info: ResponseInfo) {
    this.traffic = performance.now()
    const request = this.requests.get(info.id)
    if (!request) return
    this.announce(request)
    const response = new Response(request, info)
    request._response = response
    request._answer()
    if (info.status >= 400) this.note('request', `${request.method()} ${info.url} answered ${info.status}`)
    this.emit('response', response)
  }
  requestFinished(id: string) {
    const request = this.requests.get(id)
    if (!request) return
    this.announce(request)
    request._finished = true
    request._ended = Date.now() - request._info.time
    this.done(request, id)
    this.emit('requestfinished', request)
  }
  requestFailed(id: string, error: string) {
    const request = this.requests.get(id)
    if (!request) return
    this.announce(request)
    request._failure = error
    if (!/ERR_ABORTED|BINDING_ABORTED|cancel/i.test(error)) this.note('request', `${request.method()} ${request.url()} failed: ${error}`)
    this.done(request, id)
    if (request.isNavigationRequest()) { const frame = this.frameMap.get(request._info.frameId ?? ''); if (frame?._leaving && frame._loaderId !== request._info.documentId) { frame._leaving = undefined; frame._changed() } }
    this.emit('requestfailed', request)
  }
  private done(request: Request, id: string) {
    this.traffic = performance.now()
    request._settle()
    const frame = this.frameMap.get(request._info.frameId ?? '')
    if (frame?._inflight.delete(id)) frame._idle()
    if (frame?._code.delete(id) && !frame._code.size) frame._changed()
    // An answer without content (204, a download) ends a navigation that never commits.
    if (frame?._leaving && request.isNavigationRequest() && [204, 205].includes(request._response?.status() ?? 0)) { frame._leaving = undefined; frame._changed() }
  }
  requestPaused(paused: Paused) {
    const request = paused.requestId ? this.requests.get(paused.requestId) : undefined
    if (request) return this.offer(request, paused)
    if (paused.requestId) { this.pausedFirst.set(paused.requestId, paused); return }
    void this.driver.proceed(paused, {}).catch(() => {})
  }
  private offer(request: Request, paused: Paused) {
    if (this.unannounced.has(request)) this.announce(request)
    else this.emit('request', request)
    const route = new Route(this, request, paused)
    void runRoutes(route, request, [this.routes, this._context._routes], this._baseURL()).then(async (handled) => { if (!handled) await route.continue() }, (error) => {
      // A handler that throws must not leave the page waiting forever, nor be hidden.
      if (!route._answeredAlready) void this.driver.proceed(paused, {}).catch(() => {})
      if (!this.isClosed()) this._context._reportError(error)
    })
  }
  socketOpened(id: string, url: string) { const socket = new WebSocket(url, this); this.sockets.set(id, socket); this.emit('websocket', socket) }
  socketFrame(id: string, direction: 'sent' | 'received', payload: string | Buffer) { this.traffic = performance.now(); this.sockets.get(id)?.emit(direction === 'sent' ? 'framesent' : 'framereceived', { payload }) }
  socketClosed(id: string) { this.sockets.get(id)?._close(); this.sockets.delete(id) }
  /** @internal */ _onFrameShot?: (data: Buffer, timestamp: number) => void
  screencastFrame(data: Buffer, timestamp: number) { this._onFrameShot?.(data, timestamp) }
  crashed() { this._gone.end(new Error('Page crashed')); this.emit('crash', this) }
  closed() {
    if (this.isGone) return
    this.isGone = true
    this._gone.end(new Error('Target page, context or browser has been closed'))
    for (const frame of this.frameMap.values()) frame._detach()
    this._context._pageClosed(this)
    this.emit('close', this)
  }

  // ---- plumbing

  private emit(name: string, payload: any) {
    this.events.emit(name, payload)
    if (['console', 'dialog', 'request', 'response', 'requestfinished', 'requestfailed'].includes(name)) this._context._emit(name, payload)
  }
  on(name: string, handler: (payload: any) => any): this { this.events.on(name, handler); if (name === 'filechooser') void this.chooser(true); return this }
  once(name: string, handler: (payload: any) => any): this { this.events.once(name, handler); if (name === 'filechooser') void this.chooser(true); return this }
  addListener(name: string, handler: (payload: any) => any): this { return this.on(name, handler) }
  prependListener(name: string, handler: (payload: any) => any): this { this.events.prependListener(name, handler); return this }
  off(name: string, handler: (payload: any) => any): this { this.events.off(name, handler); return this }
  removeListener(name: string, handler: (payload: any) => any): this { return this.off(name, handler) }
  async removeAllListeners(name?: string) { await this.events.removeAllListeners(name) }
  private choosing = false
  private async chooser(on: boolean) { if (this.choosing === on) return; this.choosing = on; await this.driver.setFileChooser(on).catch(() => {}) }
  /** @internal */ _timeout() { return this.timeout ?? this._context._timeout() }
  /** Whether someone set how long an action may take. @internal */ _chosen() { return Boolean(this.timeout ?? this._context._chosen()) }
  /** @internal */ _navigationTimeout() { return this.navigationTimeout ?? this.timeout ?? this._context._navigationTimeout() }
  /** @internal */ _baseURL() { return this._context._options.baseURL }
  /** @internal */ _resolve(url: string) { return resolveUrl(this._baseURL(), url) }
  /** @internal */ _frameById(id: string) { return this.frameMap.get(id) }
  /** @internal */ _locate(steps: Step[], text: string) { return new Locator(this.main, [], steps, text) }
  /** @internal */ _routing() { return this.routes.length > 0 || this._context._routes.length > 0 }
  hasTouch() { return Boolean(this._emulation.hasTouch) }
  /** Runs handlers added with addLocatorHandler when their overlay is in the way.
   * @internal */
  async _beforeAction() {
    await this.beforeInput()
    for (const entry of this.overlays) {
      if (entry.busy || !(await entry.locator.isVisible().catch(() => false))) continue
      entry.busy = true
      try { await entry.handler(entry.locator); if (!entry.noWaitAfter) await entry.locator.waitFor({ state: 'hidden' }) } finally { entry.busy = false }
      if (entry.times !== undefined && --entry.times <= 0) this.overlays.delete(entry)
    }
  }
  private readonly overlays = new Set<{ locator: Locator; handler: (locator: Locator) => unknown; times?: number; noWaitAfter?: boolean; busy?: boolean }>()
  async addLocatorHandler(locator: Locator, handler: (locator: Locator) => unknown, options: { times?: number; noWaitAfter?: boolean } = {}) { this.overlays.add({ locator, handler, ...options }) }
  async removeLocatorHandler(locator: Locator) { for (const entry of this.overlays) if (String(entry.locator) === String(locator)) this.overlays.delete(entry) }
  /** Input that sent the page somewhere counts as done once the new page is there.
   * @internal */
  async _afterAction(limit: Deadline) {
    const leaving = [...this.frameMap.values()].filter((frame) => frame._leaving)
    if (!leaving.length) return
    const patience = deadline(limit.end === Infinity ? 30_000 : limit.left(), 30_000)
    await Promise.all(leaving.map((frame) => frame._until(() => !frame._leaving || frame._detached, patience, () => 'Timed out waiting for the navigation this action started').catch((error) => { if (error instanceof TimeoutError) return; if (!this.isGone) throw error })))
  }
  /** @internal */ async beforeInput() { await this.main._ready() }
  /** One element read once, such as its box or its text, has no second chance. Bonker hears of an
   *  element the moment it appears, often before the page has drawn what belongs beside it.
   *  @internal */
  async beforeRead() { await this.main._ready() }
  /** A page answers input on its next drawn frame, and reading it sooner reads the state before the
   *  answer. So input marks the page as stale, and the next look at it waits for that frame. Thirty
   *  key presses in a row wait once, at the end.
   *  @internal */
  async afterInput() {
    this._stale = true
    if (this._slowMo) await sleep(this._slowMo)
  }
  /** @internal */ _stale = false
  private refreshing?: Promise<void>
  /** @internal */ _fresh(): Promise<void> {
    if (!this._stale) return this.refreshing ?? Promise.resolve()
    this._stale = false
    return (this.refreshing = this.nextFrame().finally(() => { this.refreshing = undefined }))
  }
  /** @internal */ async nextFrame() {
    const elsewhere = () => this._dialogs || this.isGone || this.main._leaving
    if (elsewhere()) return
    // A busy page can take several frames' time to draw one, so the limit is generous. A dialog or a
    // navigation that the input opened stops the page from answering, and ends the wait at once.
    let timer: NodeJS.Timeout
    const left = new Promise<void>((resolve) => { timer = setInterval(() => { if (elsewhere()) resolve() }, 10) })
    await Promise.race([this.main._drawn(500), left])
    clearInterval(timer!)
  }
  /** @internal */ async _start() {
    this._slowMo = this._context.browser()?._slowMo ?? 0
    await this.driver.ready
  }
  /** @internal */ _initScripts() { return [...this._context._scripts, ...this.scripts] }
  /** @internal */ async _syncScripts() { await this.driver.setInitScripts(this._initScripts()) }
  /** @internal */ async _syncRouting() { const on = this._routing(); if (on !== this.routingOn) { this.routingOn = on; await this.driver.setRouting(on).catch((error) => { if (!this.isClosed()) throw error }) } }
  private routingOn = false
  /** Called before the engine starts the page, so the first document already has everything.
   * @internal */
  _prepare() {
    void this.driver.setInitScripts(this._initScripts())
    if (this._routing()) { this.routingOn = true; void this.driver.setRouting(true) }
    if (this._context._bindings.size) void this.driver.addBinding('__bonkerCall').catch(() => {})
  }

  // ---- the page

  context() { return this._context }
  get clock(): Clock { return this._context.clock }
  get request() { return this._context.request }
  mainFrame() { return this.main }
  frames(): Frame[] { const out: Frame[] = []; const walk = (frame: Frame) => { out.push(frame); frame._children.forEach(walk) }; walk(this.main); return out }
  frame(match: string | { name?: string; url?: UrlMatch }): Frame | null {
    const { name, url } = typeof match === 'string' ? { name: match, url: undefined } : match
    return this.frames().find((frame) => (name !== undefined ? frame.name() === name : urlMatches(this._baseURL(), frame.url(), url))) ?? null
  }
  url() { return this.main._url }
  title() { return this.main.title() }
  content() { return this.main.content() }
  setContent(html: string, options?: NavigateOptions) { return this.main.setContent(html, options) }
  goto(url: string, options?: NavigateOptions) { return this.main.goto(url, options) }
  private async travel(name: string, start: () => Promise<boolean>, options: NavigateOptions = {}): Promise<Response | null> {
    const limit = deadline(options.timeout, this._navigationTimeout())
    const before = this.main._moves
    const { _loaderId: old } = this.main
    if (!(await start())) return null
    const state = options.waitUntil ?? 'load'
    await this.main._until(() => this.main._moves !== before && (state === 'commit' || this.main._events.has(state)), limit, () => `page.${name}: Timeout ${limit.limit}ms exceeded.`)
    if (state === 'load') await this.main._calm()
    return this.main._loaderId === old ? null : this._documents.get(this.main._loaderId ?? '')?.request._response ?? null
  }
  reload(options?: NavigateOptions) { return this.travel('reload', async () => { await this.driver.reload(); return true }, options) }
  goBack(options?: NavigateOptions) { return this.travel('goBack', () => this.driver.history(-1), options) }
  goForward(options?: NavigateOptions) { return this.travel('goForward', () => this.driver.history(1), options) }
  waitForLoadState(state?: WaitUntil, options?: { timeout?: number }) { return this.main.waitForLoadState(state, options) }
  waitForURL(url: UrlMatch, options?: NavigateOptions) { return this.main.waitForURL(url, options) }
  waitForNavigation(options?: NavigateOptions & { url?: UrlMatch }) { return this.main.waitForNavigation(options) }
  waitForTimeout(ms: number) { return Promise.race([sleep(ms), this._gone.promise]) }
  evaluate<R, A = void>(fn: string | ((arg: A) => R | Promise<R>), arg?: A): Promise<Awaited<R>> { return this.main.evaluate(fn, arg) }
  evaluateHandle(fn: string | ((arg: any) => any), arg?: unknown) { return this.main.evaluateHandle(fn, arg) }
  waitForFunction(fn: string | ((arg: any) => any), arg?: unknown, options?: { timeout?: number; polling?: number | 'raf' }) { return this.main.waitForFunction(fn, arg, options) }
  locator(selector: string | Locator, options?: Parameters<Locator['filter']>[0]) { return this.main.locator(selector, options) }
  frameLocator(selector: string) { return this.main.frameLocator(selector) }
  $(selector: string) { return this.main.$(selector) }
  $$(selector: string) { return this.main.$$(selector) }
  $eval(selector: string, fn: (element: any, arg: any) => any, arg?: unknown) { return this.main.$eval(selector, fn, arg) }
  $$eval(selector: string, fn: (elements: any[], arg: any) => any, arg?: unknown) { return this.main.$$eval(selector, fn, arg) }
  waitForSelector(selector: string, options?: Parameters<Frame['waitForSelector']>[1]) { return this.main.waitForSelector(selector, options) }
  addScriptTag(options?: Parameters<Frame['addScriptTag']>[0]) { return this.main.addScriptTag(options) }
  addStyleTag(options?: Parameters<Frame['addStyleTag']>[0]) { return this.main.addStyleTag(options) }
  click(selector: string, options?: any) { return this.main.click(selector, options) }
  dblclick(selector: string, options?: any) { return this.main.dblclick(selector, options) }
  tap(selector: string, options?: any) { return this.main.tap(selector, options) }
  hover(selector: string, options?: any) { return this.main.hover(selector, options) }
  fill(selector: string, value: string, options?: any) { return this.main.fill(selector, value, options) }
  type(selector: string, text: string, options?: any) { return this.main.type(selector, text, options) }
  press(selector: string, key: string, options?: any) { return this.main.press(selector, key, options) }
  focus(selector: string, options?: any) { return this.main.focus(selector, options) }
  check(selector: string, options?: any) { return this.main.check(selector, options) }
  uncheck(selector: string, options?: any) { return this.main.uncheck(selector, options) }
  setChecked(selector: string, checked: boolean, options?: any) { return this.main.setChecked(selector, checked, options) }
  selectOption(selector: string, values: any, options?: any) { return this.main.selectOption(selector, values, options) }
  setInputFiles(selector: string, files: any, options?: any) { return this.main.setInputFiles(selector, files, options) }
  textContent(selector: string, options?: any) { return this.main.textContent(selector, options) }
  innerText(selector: string, options?: any) { return this.main.innerText(selector, options) }
  innerHTML(selector: string, options?: any) { return this.main.innerHTML(selector, options) }
  inputValue(selector: string, options?: any) { return this.main.inputValue(selector, options) }
  getAttribute(selector: string, name: string, options?: any) { return this.main.getAttribute(selector, name, options) }
  isVisible(selector: string) { return this.main.isVisible(selector) }
  isHidden(selector: string) { return this.main.isHidden(selector) }
  isEnabled(selector: string, options?: any) { return this.main.isEnabled(selector, options) }
  isDisabled(selector: string, options?: any) { return this.main.isDisabled(selector, options) }
  isEditable(selector: string, options?: any) { return this.main.isEditable(selector, options) }
  isChecked(selector: string, options?: any) { return this.main.isChecked(selector, options) }
  dispatchEvent(selector: string, type: string, init?: any, options?: any) { return this.main.dispatchEvent(selector, type, init, options) }
  dragAndDrop(source: string, target: string, options?: any) { return this.main.dragAndDrop(source, target, options) }
  /** The whole page as an outline of roles, names and states. With refs, `[ref=e5]` finds the element again. */
  ariaSnapshot(options: { mode?: string; depth?: number; boxes?: boolean; timeout?: number } = {}): Promise<string> { return this.main._call('function(o) { return this.snapshot(o) }', [{ value: { refs: options.mode === 'ai', depth: options.depth, boxes: options.boxes } }], true, deadline(options.timeout, this._timeout())).then(({ value }) => value) }

  // ---- waiting for events

  /** @internal */ async _waitForEvent(source: { on(name: string, handler: any): any; off(name: string, handler: any): any }, name: string, options: any = {}, label = 'page.waitForEvent'): Promise<any> {
    const { predicate, timeout } = typeof options === 'function' ? { predicate: options, timeout: undefined } : options
    const limit = deadline(timeout, this._timeout())
    let stop!: () => void
    const wait = new Promise((resolve, reject) => {
      const handler = async (payload: any) => { try { if (!predicate || (await predicate(payload))) resolve(payload) } catch (error) { reject(error) } }
      source.on(name, handler)
      stop = () => source.off(name, handler)
    })
    try { return await within(name === 'close' ? wait : Promise.race([wait, this._gone.promise]), limit, () => `${label}: Timeout ${limit.limit}ms exceeded while waiting for event "${name}"`) } finally { stop() }
  }
  waitForEvent(name: string, options?: any): Promise<any> { return this._waitForEvent(this, name, options) }
  waitForRequest(match: UrlMatch | ((request: Request) => boolean | Promise<boolean>), options: { timeout?: number } = {}): Promise<Request> {
    return this._waitForEvent(this, 'request', { ...options, predicate: (request: Request) => (typeof match === 'function' ? (match as any)(request) : urlMatches(this._baseURL(), request.url(), match)) }, `page.waitForRequest(${String(match)})`)
  }
  waitForResponse(match: UrlMatch | ((response: Response) => boolean | Promise<boolean>), options: { timeout?: number } = {}): Promise<Response> {
    return this._waitForEvent(this, 'response', { ...options, predicate: (response: Response) => (typeof match === 'function' ? (match as any)(response) : urlMatches(this._baseURL(), response.url(), match)) }, `page.waitForResponse(${String(match)})`)
  }

  // ---- setting it up

  viewportSize(): Size | null { return this._emulation.viewport }
  async setViewportSize(viewport: Size) { this._emulation = { ...this._emulation, viewport: { width: viewport.width, height: viewport.height }, screen: undefined }; await this.driver.emulate(this._emulation, ['viewport']); this._stale = true }
  async emulateMedia(options: MediaOptions) {
    const next = { ...this._emulation }
    // null goes back to what the browser would do by itself.
    for (const key of ['media', 'colorScheme', 'reducedMotion', 'forcedColors', 'contrast'] as const) if (options[key] !== undefined) (next as any)[key] = options[key] === null && key !== 'colorScheme' ? undefined : options[key]
    this._emulation = next
    await this.driver.emulate(next, ['media'])
    this._stale = true
  }
  async setExtraHTTPHeaders(headers: Record<string, string>) { this._emulation = { ...this._emulation, headers: { ...this._context._emulation.headers, ...headers } }; await this.driver.emulate(this._emulation, ['headers']) }
  /** @internal */ async _setOffline(offline: boolean) { this._emulation = { ...this._emulation, offline }; await this.driver.emulate(this._emulation, ['offline']) }
  setDefaultTimeout(timeout: number) { this.timeout = timeout }
  setDefaultNavigationTimeout(timeout: number) { this.navigationTimeout = timeout }
  async addInitScript(script: string | Function | { path?: string; content?: string }, arg?: unknown) { this.scripts.push(await initScript(script, arg)); await this._syncScripts() }
  async exposeBinding(name: string, handler: (source: any, ...args: any[]) => unknown) { this.bindings.set(name, handler); await this._bind(name, this.scripts) }
  /** @internal */ async _bind(name: string, scripts: string[]) {
    if (!this.bound) { this.bound = true; await this.driver.addBinding('__bonkerCall').catch(() => {}) }
    const source = bindingScript(name)
    if (!scripts.includes(source)) scripts.push(source)
    await this._syncScripts()
    await Promise.all(this.frames().map((frame) => frame.evaluate(source).catch(() => {})))
  }
  private bound = false
  async exposeFunction(name: string, handler: (...args: any[]) => unknown) { await this.exposeBinding(name, (_source, ...args) => handler(...args)) }
  async route(match: UrlMatch, handler: RouteHandler, { times = Infinity }: { times?: number } = {}) { this.routes.push({ match, handler, left: times }); await this._syncRouting() }
  async unroute(match: UrlMatch, handler?: RouteHandler) { for (const entry of [...this.routes]) if (String(entry.match) === String(match) && (!handler || entry.handler === handler)) this.routes.splice(this.routes.indexOf(entry), 1); await this._syncRouting() }
  async unrouteAll(_options?: { behavior?: string }) { this.routes.length = 0; await this._syncRouting() }
  async routeFromHAR() { throw new Error('routeFromHAR is not supported yet') }
  async bringToFront() { await this.driver.bringToFront() }
  async pause() {}
  opener(): Promise<Page | null> { return Promise.resolve(this.driver.openerId ? this._context.pages().find((page) => (page.driver as any).targetId === this.driver.openerId || (page.driver as any).id === this.driver.openerId) ?? null : null) }
  workers() { return [] }
  video() { return this._context._videos.get(this) ?? null }
  async requestGC() { await this.driver.collectGarbage() }
  isClosed() { return this.isGone || this.closing }
  async close({ runBeforeUnload = false }: { runBeforeUnload?: boolean; reason?: string } = {}) {
    if (this.isGone) return
    if (!runBeforeUnload) await this._context._videos.get(this)?._stop()
    const ended = this._gone.promise.catch(() => {})
    await this.driver.close(runBeforeUnload)
    if (!runBeforeUnload) { this.closing = true; await Promise.race([ended, sleep(2000)]) }
  }
  async [Symbol.asyncDispose]() { await this.close() }

  // ---- pictures

  async screenshot(options: ScreenshotOptions = {}): Promise<Buffer> { return this._shoot(options, Boolean(options.fullPage)) }
  /** @internal */ async _shoot(options: ScreenshotOptions, wholePage: boolean): Promise<Buffer> {
    const type = options.type ?? (/\.jpe?g$/i.test(options.path ?? '') ? 'jpeg' : /\.webp$/i.test(options.path ?? '') ? 'webp' : 'png')
    const still = options.animations === 'disabled'
    const css = [options.caret === 'initial' ? '' : '*:not(#bonker-a#bonker-b){caret-color:transparent!important}', options.style ?? ''].join('\n')
    const limit = deadline(options.timeout, this._timeout() || 30_000)
    const frames = this.frames()
    const dress = (on: boolean) => Promise.all(frames.map((frame) => frame._call('function(on, css, still) { this.hideCaret(on, css, still); return on ? this.painted() : true }', [{ value: on }, { value: css }, { value: still }], true, deadline(5000, 5000)).catch(() => {})))
    const work = async () => {
      await dress(true)
      const covers = options.mask?.length ? await this.cover(options.mask, options.maskColor ?? '#FF00FF') : undefined
      try {
        const { value: size } = await this.main._call('function() { const d = document.documentElement; const b = document.body; return { x: scrollX, y: scrollY, w: innerWidth, h: innerHeight, fw: Math.max(d.scrollWidth, b?.scrollWidth ?? 0, d.offsetWidth), fh: Math.max(d.scrollHeight, b?.scrollHeight ?? 0, d.offsetHeight) } }', [], true, limit)
        const viewport = this._emulation.viewport ?? { width: size.w, height: size.h }
        let rect: Rect
        if (options.clip) {
          const bounds = wholePage ? { width: Math.max(size.fw, viewport.width), height: Math.max(size.fh, viewport.height) } : viewport
          const x = Math.max(0, options.clip.x)
          const y = Math.max(0, options.clip.y)
          rect = { x, y, width: Math.min(options.clip.x + options.clip.width, bounds.width) - x, height: Math.min(options.clip.y + options.clip.height, bounds.height) - y }
          if (rect.width <= 0 || rect.height <= 0) throw new Error('page.screenshot: Clipped area is either empty or outside the resulting image')
        } else rect = options.fullPage ? { x: 0, y: 0, width: size.fw, height: size.fh } : { x: 0, y: 0, ...viewport }
        // An area already on screen needs no second layout pass, which is what makes an element shot cheap.
        const inside = wholePage && rect.x >= size.x && rect.y >= size.y && rect.x + rect.width <= size.x + viewport.width && rect.y + rect.height <= size.y + viewport.height
        const webkit = this._context.browser()?.browserType().name() === 'webkit'
        if (inside && webkit) rect = { ...rect, x: rect.x - size.x, y: rect.y - size.y }
        else if (!wholePage && !webkit) rect = { ...rect, x: rect.x + size.x, y: rect.y + size.y }
        return await this.driver.screenshot({ rect, type, quality: options.quality, wholePage: wholePage && !inside, transparent: Boolean(options.omitBackground) && type !== 'jpeg', cssScale: options.scale === 'css', compact: options.compact })
      } finally {
        await covers?.()
        // Nothing reads the answer, and whatever comes next is sent after it on the same pipe.
        void dress(false)
      }
    }
    const data = await within(work(), limit, () => `page.screenshot: Timeout ${limit.limit}ms exceeded.`)
    if (options.path) { await mkdir(dirname(options.path), { recursive: true }); await writeFile(options.path, data) }
    return data
  }
  private async cover(locators: Locator[], color: string) {
    const boxes = (await Promise.all(locators.map(async (locator) => Promise.all((await locator.all()).map((one) => one.boundingBox({ timeout: 1000 }).catch(() => null)))))).flat().filter(Boolean)
    await this.evaluate(({ boxes, color }: any) => { const layer = document.createElement('div'); layer.id = '__bonker_mask'; for (const box of boxes) { const cover = document.createElement('div'); cover.style.cssText = `position:fixed;z-index:2147483647;left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px;background:${color}`; layer.append(cover) } document.documentElement.append(layer) }, { boxes, color } as any)
    return () => this.evaluate(() => { document.getElementById('__bonker_mask')?.remove() })
  }
  async pdf(options: { path?: string; format?: string; width?: string | number; height?: string | number; landscape?: boolean; printBackground?: boolean; scale?: number; margin?: Record<string, string | number>; pageRanges?: string; preferCSSPageSize?: boolean; displayHeaderFooter?: boolean; headerTemplate?: string; footerTemplate?: string; tagged?: boolean; outline?: boolean } = {}): Promise<Buffer> {
    const sizes: Record<string, [number, number]> = { letter: [8.5, 11], legal: [8.5, 14], tabloid: [11, 17], ledger: [17, 11], a0: [33.1, 46.8], a1: [23.4, 33.1], a2: [16.54, 23.4], a3: [11.7, 16.54], a4: [8.27, 11.7], a5: [5.83, 8.27], a6: [4.13, 5.83] }
    const inches = (value: string | number | undefined) => { if (value === undefined) return; const [, amount = '0', unit = 'px'] = /^([\d.]+)(px|in|cm|mm)?$/.exec(String(value)) ?? []; return Number(amount) / { px: 96, in: 1, cm: 2.54, mm: 25.4 }[unit]! }
    const [paperWidth, paperHeight] = options.format ? sizes[options.format.toLowerCase()]! : [inches(options.width) ?? 8.5, inches(options.height) ?? 11]
    const data = await this.driver.pdf({
      landscape: options.landscape, printBackground: options.printBackground, scale: options.scale, paperWidth, paperHeight, pageRanges: options.pageRanges, preferCSSPageSize: options.preferCSSPageSize, displayHeaderFooter: options.displayHeaderFooter,
      headerTemplate: options.headerTemplate, footerTemplate: options.footerTemplate, generateTaggedPDF: options.tagged, generateDocumentOutline: options.outline,
      marginTop: inches(options.margin?.top) ?? 0, marginBottom: inches(options.margin?.bottom) ?? 0, marginLeft: inches(options.margin?.left) ?? 0, marginRight: inches(options.margin?.right) ?? 0,
    })
    if (options.path) { await mkdir(dirname(options.path), { recursive: true }); await writeFile(options.path, data) }
    return data
  }

  // ---- Bonker's own

  /** @internal */ _motionArmed = false
  /** Measures how one or more elements move, frame by frame on a stopped clock, and names the curve. */
  async track(target: Locator, options?: TrackOptions): Promise<Motion>
  async track(target: Locator[], options?: TrackOptions): Promise<Motion[]>
  async track(target: Locator | Locator[], options?: TrackOptions) { const all = await track(this, Array.isArray(target) ? target : [target], options); return Array.isArray(target) ? all : all[0]! }
  /** Films the page with every frame drawn at its exact time. */
  async film(options: FilmOptions) { return film(this, options) }
  /** @internal */ async _frameShot(type: 'png' | 'jpeg') { const viewport = this.viewportSize()!; const webkit = this._context.browser()?.browserType().name() === 'webkit'; const { x, y } = webkit ? { x: 0, y: 0 } : await this.main.evaluate(() => ({ x: scrollX, y: scrollY })); return this.driver.screenshot({ rect: { x, y, ...viewport }, type, quality: 100, wholePage: false, transparent: false, cssScale: false }) }

  /** Waits until fonts, images, finite animations and layout have come to rest. */
  async settled({ timeout, skipMotion }: { timeout?: number; /** Jump animations to their end instead of waiting for them. */ skipMotion?: boolean } = {}) {
    const limit = deadline(timeout, this._timeout() || 10_000)
    if (skipMotion) await this.main._call('function() { return this.finishMotion() }', [], true, limit)
    await this.main._call('function(t) { return this.settled(t) }', [{ value: limit.left() }], true, limit)
  }
}

export async function initScript(script: string | Function | { path?: string; content?: string }, arg?: unknown): Promise<string> {
  if (typeof script === 'function') return `${functionText(script)}(${arg === undefined ? 'undefined' : JSON.stringify(arg)})`
  if (typeof script === 'string') return script
  if (script.content !== undefined) return script.content
  if (script.path) return (await import('node:fs/promises')).readFile(script.path, 'utf8')
  throw new Error('Either path or content property must be present')
}
/** What a page may still be fetching after `load` that changes what is on it. */
const codeTypes = new Set(['script', 'stylesheet', 'fetch', 'xhr'])
const bindingScript = (name: string) => `(() => { if (!window[${JSON.stringify(name)}]) { window.__bonkerCalls ??= new Map(); window[${JSON.stringify(name)}] = (...args) => new Promise((resolve, reject) => { const id = Math.random().toString(36).slice(2) + window.__bonkerCalls.size; window.__bonkerCalls.set(id, [resolve, reject]); window.__bonkerCall(JSON.stringify({ name: ${JSON.stringify(name)}, id, args: args.map((arg) => arg === undefined ? { $b: 'u' } : arg) })) }) } })()`

