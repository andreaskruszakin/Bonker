import { mkdir, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { ConsoleInfo, RouteRules, Emulation, PageDriver, PageHost, Paused, Rect, Remote, RequestInfo, ResponseEnd, ResponseInfo, Header, Size, WorkerDriver } from '../engine/driver.ts'
import { atMost, broadPattern, deadline, Emitter, functionText, patience, resolveUrl, sleep, TimeoutError, unpack, urlMatches, within, type Deadline, type EventOptions, type UrlMatch } from './util.ts'
import { going, nothingElseGoing } from '../engine/alone.ts'
import { ambient } from './ambient.ts'
import { Frame, World, type NavigateOptions, type WaitUntil } from './frame.ts'
import { ElementHandle, JSHandle } from './handle.ts'
import { Locator, LocatorOwner, type ActionOptions, type DragOptions, type InputFiles, type KeyOptions, type OptionValues, type PointOptions, type ReadOptions } from './locator.ts'
import { Keyboard, Mouse, Touchscreen } from './input.ts'
import { Request, Response, Route, runRoutes, WebSocket, routeEntry, stopRoutes, type RouteEntry, type RouteHandler, type StopBehavior } from './network.ts'
import type { RouteFromHar } from './har.ts'
import { SocketDesk, socketScript, type SocketEntry } from './sockets.ts'
import { WebStorage } from './storage.ts'
import { Coverage } from './coverage.ts'
import { Worker } from './worker.ts'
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
  /** @internal */ constructor(private readonly _page: Page | null, private readonly _type: string, private readonly _text: string, private readonly _args: Remote[] | undefined, private readonly _location: { url: string; lineNumber: number; columnNumber: number }, private readonly _worker: Worker | null = null) {}
  private readonly at = Date.now()
  type() { return this._type }
  text() { return this._text }
  args(): JSHandle[] {
    if (!this._args) throw new Error("consoleMessage.args: the values are kept only while something listens to 'console', so add the listener before the message is written")
    return this._args.map((remote) => (this._worker ? new JSHandle(this._worker, remote) : this._page!.mainFrame()._handle(remote)))
  }
  timestamp() { return this.at }
  location() { return this._location }
  page() { return this._page }
  /** The worker that wrote it, or null for the page itself. */
  worker() { return this._worker }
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
  async setFiles(files: InputFiles, options?: ActionOptions) { await this._element.setInputFiles(files, options) }
}

export class WebError {
  /** @internal */ constructor(private readonly _page: Page, private readonly _error: Error) {}
  error() { return this._error }
  page(): Page | null { return this._page }
  location() { const [, url = '', line = '0', column = '0'] = /((?:https?|file|data|blob|about):[^\s()]*?):(\d+):(\d+)/.exec(this._error.stack ?? '') ?? []; return { url, line: Number(line), column: Number(column) } }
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
  private readonly network = new Map<string, Request>()
  private readonly said: { message: ConsoleMessage; visit: number }[] = []
  private readonly thrown: { error: Error; visit: number }[] = []
  /** Counts the documents the page has shown, so what it said can be told apart by visit. */
  private visit = 0
  readonly localStorage = new WebStorage(this, 'localStorage')
  readonly sessionStorage = new WebStorage(this, 'sessionStorage')
  readonly coverage = new Coverage(this)
  private readonly sockets = new Map<string, WebSocket>()
  private readonly routes: RouteEntry[] = []
  private readonly socketRoutes: SocketEntry[] = []
  private readonly desk = new SocketDesk(this, () => [...[...this.socketRoutes].reverse(), ...[...this._context._socketRoutes].reverse()])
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
  /** Whether something may still be on its way. A server can push over an open connection at any time, and a page
   *  that waits for that looks finished.
   *  @internal */
  _loading(ms: number) { return performance.now() - this.traffic < ms || this.live.size > 0 || this.frames().some((frame) => frame._inflight.size > 0) }
  /** Whether a page like this one can be told to have nothing left to do. Not with a second tab, a worker or a
   *  socket, because each of those can change it from outside, and neither can what an owner of the window does be known.
   *  @internal */
  _knowable() { return patience.ms > 0 && Boolean(this._context.browser()?._ours) && this._context._pages().length === 1 && !this.crew.size && !this.live.size && !this.refreshes && !this._context.serviceWorkers().length }
  /** Whether a click may end the transition that carries its element. Not when somebody watches, in a window or a video.
   *  @internal */
  _arrives() { return patience.ms > 0 && Boolean(this._context.browser()?._ours) && !this._context._options.waitForAnimations && !this.video() }
  /** Whether nothing outside the page is about to change it either: no request, no navigation, nothing the test started.
   *  `windows` is how many the page has asked, and there may be frames it didn't see.
   *  @internal */
  _alone(windows = 1) { return this._knowable() && windows === this.frameMap.size && !this._loading(50) && !this._goingTo && !this.frames().some((frame) => frame._leaving) && !this._dialogs && !this.calling && !this.events.busy() && !this._context._busy() && nothingElseGoing() }
  /** The same, asked again once the test has had its turn. An event and the page's answer can come in together, and then
   *  the test has heard what it waited for and not yet done anything about it. @internal */
  async _leftAlone(windows?: number) { return this._alone(windows) && (await new Promise((resolve) => setImmediate(resolve)), this._alone(windows)) }
  /** Calls of the page to functions of the test that have not been answered. */
  private calling = 0
  /** A site can ask for the page to be loaded again after a while. */
  private refreshes = false
  /** Open WebSockets and event streams of the app. A development server keeps one to every page for reloading it,
   *  and nothing a test waits for comes over that. */
  private readonly live = new Set<string>()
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
    this.desk.left(frame)
    this.emit('framedetached', frame)
  }
  frameNavigated({ id, parentId, url, name, loaderId }: { id: string; parentId?: string; url: string; name?: string; loaderId?: string }, initial: boolean) {
    if (!this.frameMap.has(id)) this.frameAttached(id, parentId)
    const frame = this.frameMap.get(id)!
    if (frame === this.main && !initial) this.visit++
    if (initial && frame._loaderId === loaderId && frame._url === url) return
    for (const child of [...frame._children]) this.frameDetached(child._id)
    if (!initial) this.desk.left(frame)
    if (!parentId && !initial) this.live.clear()
    frame._committed(url, name, loaderId)
    frame._moves++
    if (!this._backstage) this._context._went(url, parentId === undefined ? undefined : this.main._url)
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
  consoleMessage({ type, text, args, location, worker: driver }: ConsoleInfo) {
    const worker = driver ? this.crew.get(driver) ?? null : null
    if (type === 'error') this.note('console', text)
    const heard = this.events.listenerCount('console') || this._context._listenerCount('console') || worker?._heard('console')
    const message = new ConsoleMessage(this, type, text, heard || !args.some((arg) => arg.objectId) ? args : undefined, location, worker)
    this.said.push({ message, visit: this.visit })
    if (this.said.length > 200) this.said.shift()
    if (heard) { worker?._emit('console', message); this.emit('console', message) }
    // Arguments nobody reads would pin page memory for the life of the page.
    else for (const arg of args) if (arg.objectId) (driver ?? this.driver).release(arg.objectId)
  }
  private readonly crew = new Map<WorkerDriver, Worker>()
  workerStarted(driver: WorkerDriver) {
    const worker = new Worker(driver, () => this._timeout())
    this.crew.set(driver, worker)
    this.emit('worker', worker)
  }
  workerEnded(driver: WorkerDriver) {
    const worker = this.crew.get(driver)
    this.crew.delete(driver)
    worker?._closed()
  }
  pageError({ name, message, stack }: { name: string; message: string; stack: string }) {
    // WebKit and Firefox throw these in the old page when a test moves on while it still loads. The page did nothing wrong.
    if (this._goingTo && /^(TypeError: )?(Importing a module script failed|Load failed|NetworkError when attempting to fetch resource|error loading dynamically imported module: .*)\.?$/.test(message)) return
    this.note('error', `${name}: ${message}`)
    const error = new Error(message)
    error.name = name
    error.stack = stack
    this.thrown.push({ error, visit: this.visit })
    if (this.thrown.length > 200) this.thrown.shift()
    this.emit('pageerror', error)
    this._context._emit('weberror', new WebError(this, error))
  }
  private note(kind: 'console' | 'error' | 'request', text: string) { this._trouble.push({ kind, text: text.slice(0, 2000), at: Date.now() }); if (this._trouble.length > 200) this._trouble.shift() }
  dialogOpened(info: { type: string; message: string; defaultValue: string; answer: (accept: boolean, text?: string) => Promise<void> }) {
    this._dialogs++
    const dialog = new Dialog(this, info)
    const heard = this.events.listenerCount('dialog') + this._context._listenerCount('dialog')
    if (heard) { this.emit('dialog', dialog); return }
    // In a browser we joined, a tab we never touched has a person in front of it.
    if (this.driver.untouched) return
    // Nobody listens, so answer it: a page that waits on a dialog is a page that hangs.
    void (info.type === 'beforeunload' ? dialog.accept() : dialog.dismiss()).catch(() => {})
  }
  bindingCalled(name: string, payload: string, contextId: any) {
    const frame = [...this.frameMap.values()].find((entry) => (entry as any).world?.id === contextId) ?? this.main
    if (name !== '__bonkerCall') return
    const { name: called, id, args, socket } = JSON.parse(payload)
    if (socket) return this.desk.hear(socket, frame)
    const handler = this.bindings.get(called) ?? this._context._bindings.get(called)
    this.calling++
    void (async () => {
      let answer: { v?: unknown; e?: { message: string; stack?: string } }
      try { answer = { v: await handler!({ context: this._context, page: this, frame }, ...args.map(unpack)) } } catch (error) { answer = { e: { message: (error as Error).message, stack: (error as Error).stack } } }
      await frame.evaluate(({ id, v, e }) => { const entry = (window as any).__bonkerCalls; const waiting = entry.get(id); entry.delete(id); if (e) waiting[1](Object.assign(new Error(e.message), { stack: e.stack })); else waiting[0](v) }, { id, ...answer } as any).catch(() => {})
    })().finally(() => { this.calling-- })
  }
  fileChooserOpened(frameId: string, element: { objectId?: string; backendNodeId?: number }, multiple: boolean) {
    const frame = this.frameMap.get(frameId) ?? this.main
    void (async () => {
      const remote = element.objectId ? { type: 'object', subtype: 'node', objectId: element.objectId } : await this.driver.adoptNode((await frame._world(deadline(5000, 5000))).id, element.backendNodeId!)
      const handle = new ElementHandle(frame, remote)
      this.emit('filechooser', new FileChooser(this, handle, multiple || (await handle.evaluate((node: HTMLInputElement) => node.multiple))))
    })().catch(() => {})
  }
  /** @internal */ _requestOf(id: string) { return this.network.get(id)?._info }
  requestSent(info: RequestInfo) {
    ambient.asked?.(this._context, info.url)
    const from = info.redirectedFrom ? this.network.get(info.redirectedFrom) : undefined
    const frame = info.frameId ? this.frameMap.get(info.frameId) : undefined
    const request = new Request(this, info, frame ?? this.main)
    if (from) {
      request._from = from
      from._to = request
      // Firefox has already said so by itself.
      if (!from._finished) { from._finished = true; from._settle(); frame?._inflight.delete(info.id); this.emit('requestfinished', from) }
    }
    this.network.set(info.id, request)
    if (outlasting.has(info.resourceType)) this.loose.add(info.id)
    const hop = this.hop(info.id)
    const place = hop.requests.push(request) - 1
    for (const side of ['request', 'response'] as const) { const early = hop[side][place]; if (early) request._setRaw(side, early) }
    if (info.documentId) this._documents.set(info.documentId, { request })
    if (frame && info.resourceType !== 'websocket' && info.resourceType !== 'eventsource') { frame._inflight.add(info.id); if (codeTypes.has(info.resourceType)) frame._code.add(info.id); frame._idle() }
    if (info.resourceType === 'eventsource' && !reloads.test(info.url)) this.live.add(info.id)
    const paused = this.pausedFirst.get(info.id)
    if (paused) { this.pausedFirst.delete(info.id); this.offer(request, paused) }
    else if (!this.stops(info.url)) this.tell(request)
    else this.unannounced.add(request)
  }
  /** Requests without an answer that may go on when their page is gone: a beacon, and a fetch with `keepalive`. The
   *  answer can bring a cookie, long after the next test has begun. */
  private readonly loose = new Set<string>()
  /** Set when the page is about to be left for good and has never sent such a fetch. */
  private cuts = false
  /** Prepares for `_outlived`, which tells after the page has been left. @internal */
  async _endRequests() { this.cuts = await this.main._raw('window.__bonkerWork?.kept') === false }
  /** @internal */ _outlived() { return this.loose.size > 0 }
  private readonly hops = new Map<string, { requests: Request[]; request: (Header[] | undefined)[]; response: (Header[] | undefined)[] }>()
  private hop(id: string) { let known = this.hops.get(id); if (!known) this.hops.set(id, known = { requests: [], request: [], response: [] }); return known }
  /** A redirect keeps its id, so the nth headers belong to the nth request with that id. They may arrive before it does. */
  rawHeaders(id: string, side: 'request' | 'response', headers: Header[]) {
    const known = this.hop(id)
    const place = known[side].push(headers) - 1
    known.requests[place]?._setRaw(side, headers)
  }
  /** With routing on, a request is announced when it pauses, so handlers and events agree on order. */
  private readonly unannounced = new Set<Request>()
  private announce(request: Request) { if (this.unannounced.delete(request)) this.tell(request) }
  private tell(request: Request) { if (!request._announced) { request._announced = true; this.emit('request', request) } }
  responseReceived(info: ResponseInfo) {
    // The browser keeps both for as long as the context lives: who it signed in as, and that a site is never plain http.
    if (info.headers['www-authenticate'] || info.headers['strict-transport-security']) this._context._spoil('a login or a rule of the site')
    if (info.headers.refresh) this.refreshes = true
    this.traffic = performance.now()
    this.loose.delete(info.id)
    const request = this.network.get(info.id)
    if (!request) return
    this.announce(request)
    // An answer that never touched the network has no raw headers, and must not take the next one's.
    if (!info.raw) { const hop = this.hop(info.id); for (const side of ['request', 'response'] as const) while (hop[side].length < hop.requests.length) hop[side].push(undefined) }
    const response = new Response(request, info)
    request._response = response
    request._answer()
    if (info.status >= 400) this.note('request', `${request.method()} ${info.url} answered ${info.status}`)
    this.emit('response', response)
  }
  requestFinished(id: string, end?: ResponseEnd) {
    this.loose.delete(id)
    const request = this.network.get(id)
    if (!request) return
    request._end = end
    this.announce(request)
    request._finished = true
    request._ended = Date.now() - request._info.time
    this.done(request, id)
    this.emit('requestfinished', request)
  }
  requestFailed(id: string, error: string) {
    const request = this.network.get(id)
    if (!request) return
    this.announce(request)
    request._failure = error
    // When a page is left, WebKit says that all its requests were cancelled, and lets those with `keepalive` go on.
    if (!/cancel/i.test(error) || (this.cuts && request._info.resourceType === 'fetch' && request._info.frameId === this.main._id)) this.loose.delete(id)
    if (!/ERR_ABORTED|BINDING_ABORTED|cancel/i.test(error)) this.note('request', `${request.method()} ${request.url()} failed: ${error}`)
    this.done(request, id)
    if (request.isNavigationRequest()) { const frame = this.frameMap.get(request._info.frameId ?? ''); if (frame?._leaving && frame._loaderId !== request._info.documentId) { frame._leaving = undefined; frame._changed() } }
    this.emit('requestfailed', request)
  }
  private done(request: Request, id: string) {
    this.traffic = performance.now()
    this.live.delete(id)
    request._settle()
    const frame = this.frameMap.get(request._info.frameId ?? '')
    if (frame?._inflight.delete(id)) frame._idle()
    if (frame?._code.delete(id)) frame._codeCame()
    // An answer without content (204, a download) ends a navigation that never commits.
    if (frame?._leaving && request.isNavigationRequest() && [204, 205].includes(request._response?.status() ?? 0)) { frame._leaving = undefined; frame._changed() }
  }
  requestPaused(paused: Paused) {
    const request = paused.requestId ? this.network.get(paused.requestId) : undefined
    if (request) return this.offer(request, paused)
    if (paused.requestId) { this.pausedFirst.set(paused.requestId, paused); return }
    void this.driver.proceed(paused, {}).catch(() => {})
  }
  private offer(request: Request, paused: Paused) {
    this.unannounced.delete(request)
    this.tell(request)
    request._setRaw('request', Object.entries(paused.headers).map(([name, value]) => ({ name, value })))
    const route = new Route(this, request, paused)
    void runRoutes(route, request, [this.routes, this._context._routes], this._baseURL()).then(async (handled) => { if (!handled) await route.continue() }, (error) => {
      // A handler that throws must not leave the page waiting forever, nor be hidden.
      if (!route._answeredAlready) void this.driver.proceed(paused, {}).catch(() => {})
      if (!this.isClosed()) this._context._reportError(error)
    })
  }
  socketOpened(id: string, url: string) { const socket = new WebSocket(url, this); this.sockets.set(id, socket); if (!reloads.test(url)) this.live.add(id); this.emit('websocket', socket) }
  socketFrame(id: string, direction: 'sent' | 'received', payload: string | Buffer) { if (direction === 'received' && viteHello.test(String(payload))) this.live.delete(id); this.sockets.get(id)?.emit(direction === 'sent' ? 'framesent' : 'framereceived', { payload }) }
  socketClosed(id: string) { this.live.delete(id); this.sockets.get(id)?._close(); this.sockets.delete(id) }
  /** @internal */ _onFrameShot?: (data: Buffer, timestamp: number) => void
  screencastFrame(data: Buffer, timestamp: number) { this._onFrameShot?.(data, timestamp) }
  crashed() {
    this._context._spoil('a crash')
    this._gone.end(new Error('Page crashed'))
    // Nothing answers from there any more, so whoever waits for an answer hears it now.
    for (const frame of this.frameMap.values()) frame._dropWorld(() => true, 'Page crashed')
    this.emit('crash', this)
  }
  /** Navigations that a recording sent elsewhere, by the document they started as.
   * @internal */
  readonly _moved = new Map<string, { loaderId?: string }>()
  /** @internal */ async _moveOn(request: Request, url: string) {
    const step: { loaderId?: string } = {}
    this._moved.set(request._info.documentId!, step)
    step.loaderId = (await this.driver.navigate(request.frame()._id, url, request.headers().referer)).loaderId
    request.frame()._changed()
  }
  /** Ends the work in progress with the caller's own words, before the page itself goes.
   * @internal */
  _endWith(reason: string) {
    this.closing = true
    this._gone.end(new Error(reason))
    for (const frame of this.frameMap.values()) frame._dropWorld(() => true, reason)
  }
  private leave!: () => void
  private readonly left = new Promise<void>((resolve) => { this.leave = resolve })
  closed() {
    if (this.isGone) return
    this.isGone = true
    this.leave()
    this._gone.end(new Error('Target page, context or browser has been closed'))
    for (const frame of this.frameMap.values()) frame._detach()
    this.desk.left()
    for (const driver of [...this.crew.keys()]) this.workerEnded(driver)
    this._context._pageClosed(this)
    this.emit('close', this)
  }

  // ---- plumbing

  /** A tab the context opened for itself, which nobody hears about.
   * @internal */
  _backstage = false
  /** Goes back to each site once its test is over, where an empty page stands in for it, and has the site do `work`.
   * @internal */
  async _goBack(sites: string[], work: string) {
    this._backstage = true
    await this.removeAllListeners()
    this.routes.length = this.scripts.length = 0
    await this._syncScripts()
    await this.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: '<html></html>' }))
    for (const site of sites) { await this.goto(site); await this.evaluate(work) }
    if (!sites.length) await this.goto('about:blank')
  }
  private emit(name: string, payload: any) {
    if (this._backstage) return
    this.events.emit(name, payload)
    for (const recorder of this._context._recorders) recorder.heard(name, payload, this)
    if (['console', 'dialog', 'request', 'response', 'requestfinished', 'requestfailed'].includes(name)) this._context._emit(name, payload)
  }
  on(name: string, handler: (payload: any) => any): this { this.events.on(name, handler); if (name === 'filechooser') void this.chooser(true); return this }
  once(name: string, handler: (payload: any) => any): this { this.events.once(name, handler); if (name === 'filechooser') void this.chooser(true); return this }
  addListener(name: string, handler: (payload: any) => any): this { return this.on(name, handler) }
  prependListener(name: string, handler: (payload: any) => any): this { this.events.prependListener(name, handler); return this }
  off(name: string, handler: (payload: any) => any): this { this.events.off(name, handler); return this }
  removeListener(name: string, handler: (payload: any) => any): this { return this.off(name, handler) }
  async removeAllListeners(name?: string, options?: { behavior?: StopBehavior }) { await this.events.removeAllListeners(name, options) }
  private choosing = false
  private async chooser(on: boolean) { if (this.choosing === on) return; this.choosing = on; await this.driver.setFileChooser(on).catch(() => {}) }
  /** @internal */ _timeout() { return this.timeout ?? this._context._timeout() }
  /** Whether someone set how long an action may take. @internal */ _chosen() { return Boolean(this.timeout ?? this._context._chosen()) }
  /** @internal */ _navigationTimeout() { return this.navigationTimeout ?? this.timeout ?? this._context._navigationTimeout() }
  /** @internal */ _baseURL() { return this._context._options.baseURL }
  /** Playwright takes `localhost:3000` too, so tests are written that way.
   *  @internal */
  _resolve(url: string) { const full = resolveUrl(this._baseURL(), url); return /^(localhost|127\.0\.0\.1)/.test(full) ? `http://${full}` : full }
  /** @internal */ _frameById(id: string) { return this.frameMap.get(id) }
  /** @internal */ _locate(steps: Step[], text: string) { return new Locator(this.main, [], steps, text) }
  /** The element an outline calls `e12`, or `f1e3` for one inside the page's first iframe. */
  getByRef(ref: string): Locator {
    const [, frame = '0', id] = /^(?:f(\d+))?(e\d+)$/.exec(ref) ?? []
    if (!id) throw new Error(`page.getByRef: "${ref}" is not a ref. They look like e2 or f1e3 and come from page.ariaSnapshot({ mode: 'ai' }).`)
    return new Locator(this.frames()[Number(frame)] ?? this.main, [], [{ ref: id }], `getByRef('${ref}')`)
  }
  /** @internal */ _routing() { return this.routes.length > 0 || this._context._routes.length > 0 }
  hasTouch() { return Boolean(this._emulation.hasTouch) }
  /** Runs handlers added with addLocatorHandler when their overlay is in the way.
   * @internal */
  async _beforeAction(own = false) {
    await this.beforeInput(own)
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
  /** What the test has asked the page so far comes before what it does next.
   * @internal */
  async _inOrder() { await Promise.all([...this.frameMap.values()].filter((frame) => frame._asked.size).map((frame) => frame._looked())) }
  /** `own` is for input to an element of the page itself, which has no frame to wait for.
   * @internal */
  async beforeInput(own = false) {
    await this.driver.use?.()
    await this._inOrder()
    await this.main._shown(own)
    if (this._unseen) { this._unseen = false; await this.main._appeared(50) }
  }
  /** A browser drops a press into a frame with a process of its own until that frame has drawn something, and a press
   *  at a point doesn't say that it goes into one. So the frame under the point is waited for, once for each document.
   * @internal */
  async _reached(x: number, y: number) {
    await Promise.all(this.frames().filter((frame) => frame._apart()).map(async (frame) => {
      const box = await frame.frameElement().then((holder) => holder.boundingBox()).catch(() => null)
      if (box && x >= box.x && y >= box.y && x <= box.x + box.width && y <= box.y + box.height) await frame._shown()
    }))
  }
  /** An assertion has just waited for something to appear, and that may not be on the screen yet. The next
   *  read or input waits for it, and a test that asserts something else or moves on doesn't.
   *  @internal */
  _unseen = false
  /** One element read once, such as its box or its text, has no second chance. Bonker hears of an
   *  element the moment it appears, often before the page has drawn what belongs beside it.
   *  @internal */
  async beforeRead() { await this.main._ready() }
  /** A page answers input in its next frame, and reading it sooner reads the state before the answer. So
   *  input marks the page as stale, and the next look at it happens in that frame. Thirty key presses in
   *  a row wait once, at the end.
   *
   *  Most of the answer to a click is there at once, and a busy machine can take 200 ms to its next frame,
   *  with an animation running meanwhile. So that look waits 20 ms at most. A page answers a wheel, a
   *  resize or a moved pointer only in a frame, so those wait for it.
   *  @internal */
  async afterInput(most = 20) {
    this._stale = Math.max(this._stale, most)
    if (this._slowMo) await sleep(this._slowMo)
  }
  /** The focus is somewhere a person can see. A dialog's focus trap puts it back one frame after Tab has left
   *  the last field, and a second Tab inside that frame walks out of the dialog.
   *  @internal */
  async focusLanded() {
    if (!this._stale || this._dialogs || this.isGone || this.main._leaving) return
    await this.main._send('function(t) { return this.focusLanded(t) }', [{ value: 500 }], true, deadline(1000, 1000)).catch(() => {})
  }
  /** The page has answered the last input. A menu can draw the row that an arrow key highlighted one frame
   *  later, and Enter inside that frame runs nothing. No person is that quick.
   *  @internal */
  async answered() {
    if (!this._stale || this._dialogs || this.isGone || this.main._leaving) return
    await this.main._send('function(t) { return this.answered(t) }', [{ value: 500 }], true, deadline(1000, 1000)).catch(() => {})
  }
  /** How long the next look may wait for a frame, in milliseconds. A `goto` or a reload to a new document ends that: it
   *  has the new size from the start, and a heavy page can take seconds to its next frame. @internal */
  _stale = 0
  private answering = 0
  /** Whether something the test has asked for may still wait for its frame. @internal */ _waited() { return this.answering > 0 }
  /** The test has asked for another page, and this is still the old one. @internal */ _goingTo = false
  /** Whether the look that is about to happen has to wait for the page's next frame. Call the result once it has happened.
   *  @internal */
  _answering(): { most: number; done: () => void } | undefined {
    const most = this._stale || (this._unseen ? 50 : this.answering && 20)
    this._stale = 0
    this._unseen = false
    if (!most) return
    // A dialog or a navigation that the input opened stops the page from drawing.
    if (this._dialogs || this.isGone || this.main._leaving) return
    this.answering++
    return { most, done: () => { this.answering-- } }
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
  /** For a tab that another page opened: waits until its first address has begun to load, as Playwright does, so whoever
   *  hears of the tab can ask where it is. An address that fails or turns out to be a file never begins.
   * @internal */
  async _addressed() {
    const { main } = this
    await main._until(() => Boolean(main._url) || main._failures.length > 0 || this.fileOnly, deadline(undefined, 30_000), () => '')
  }
  private fileOnly = false
  /** A download has begun. A tab without a document may have been opened for it, and Chromium doesn't say which.
   * @internal */
  _gotFile() {
    const main = this.main as Frame | undefined
    if (main?._url) return
    this.fileOnly = true
    main?._changed()
  }
  /** @internal */ _initScripts() { return [...this._context._scripts, ...this.scripts] }
  /** @internal */ async _syncScripts() { await this.driver.setInitScripts(this._initScripts()) }
  /** @internal */ async _syncRouting() { if (this.routingChanged()) await this.driver.setRouting(this._routing(), this.rules).catch((error) => { if (!this.isClosed()) throw error }) }
  private routingKey = 'false'
  private rules: RouteRules = { patterns: [], alone: true }
  private catches = /^$/
  private routingChanged() {
    const patterns = [...new Set([...this.routes, ...this._context._routes].map(({ match }) => broadPattern(this._baseURL(), match)))]
    // Pages of one context can share memory, so a file another page loaded could reach this one without asking.
    this.rules = { patterns: patterns.includes('*') ? ['*'] : patterns, alone: !this.routes.length || !this._context._crowded }
    const key = this.driver.sorts ? JSON.stringify([this._routing(), this.rules]) : String(this._routing())
    if (key === this.routingKey) return false
    this.routingKey = key
    this.catches = this.driver.sorts ? new RegExp(`^(?:${patterns.map((pattern) => pattern.replace(/[.+^${}()|[\]\\?]/g, '\\$&').replaceAll('*', '.*')).join('|')})$`, 's') : /^/
    return true
  }
  /** Whether a request will be held for a route to look at. */
  private stops(url: string) { return this._routing() && this.catches.test(url.split('#')[0]!) }
  /** Called before the engine starts the page, so the first document already has everything.
   * @internal */
  _prepare() {
    void this.driver.setInitScripts(this._initScripts())
    if (this._routing()) { this.routingChanged(); void this.driver.setRouting(true, this.rules) }
    if (this._context._bindings.size || this._context._socketRoutes.length) void this.driver.addBinding('__bonkerCall').catch(() => {})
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
  content(options?: { includeShadow?: boolean }) { return this.main.content(options) }
  setContent(html: string, options?: NavigateOptions) { return this.main.setContent(html, options) }
  goto(url: string, options?: NavigateOptions) { return this.main.goto(url, options) }
  private async travel(name: string, start: () => Promise<boolean>, options: NavigateOptions = {}): Promise<Response | null> {
    const limit = deadline(options.timeout, this._navigationTimeout())
    const before = this.main._moves
    const { _loaderId: old } = this.main
    if (!(await start())) return null
    const state = options.waitUntil ?? 'load'
    await this.main._until(() => this.main._moves !== before && (state === 'commit' || this.main._events.has(state)), limit, () => `page.${name}: Timeout ${limit.limit}ms exceeded.`)
    // Going back can bring a page out of the browser's memory, and that one still has to hear of a new size.
    if (name === 'reload') this._stale = 0
    if (state === 'load') this.main._arrive()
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
  $(selector: string, options?: { strict?: boolean }) { return this.main.$(selector, options) }
  $$(selector: string) { return this.main.$$(selector) }
  $eval(selector: string, fn: (element: any, arg: any) => any, arg?: unknown) { return this.main.$eval(selector, fn, arg) }
  $$eval(selector: string, fn: (elements: any[], arg: any) => any, arg?: unknown) { return this.main.$$eval(selector, fn, arg) }
  waitForSelector(selector: string, options?: Parameters<Frame['waitForSelector']>[1]) { return this.main.waitForSelector(selector, options) }
  addScriptTag(options?: Parameters<Frame['addScriptTag']>[0]) { return this.main.addScriptTag(options) }
  addStyleTag(options?: Parameters<Frame['addStyleTag']>[0]) { return this.main.addStyleTag(options) }
  click(selector: string, options?: PointOptions) { return this.main.click(selector, options) }
  dblclick(selector: string, options?: PointOptions) { return this.main.dblclick(selector, options) }
  tap(selector: string, options?: PointOptions) { return this.main.tap(selector, options) }
  hover(selector: string, options?: PointOptions) { return this.main.hover(selector, options) }
  fill(selector: string, value: string, options?: ActionOptions) { return this.main.fill(selector, value, options) }
  type(selector: string, text: string, options?: KeyOptions) { return this.main.type(selector, text, options) }
  press(selector: string, key: string, options?: KeyOptions) { return this.main.press(selector, key, options) }
  focus(selector: string, options?: ReadOptions) { return this.main.focus(selector, options) }
  check(selector: string, options?: PointOptions) { return this.main.check(selector, options) }
  uncheck(selector: string, options?: PointOptions) { return this.main.uncheck(selector, options) }
  setChecked(selector: string, checked: boolean, options?: PointOptions) { return this.main.setChecked(selector, checked, options) }
  selectOption(selector: string, values: OptionValues, options?: ActionOptions) { return this.main.selectOption(selector, values, options) }
  setInputFiles(selector: string, files: InputFiles, options?: ActionOptions) { return this.main.setInputFiles(selector, files, options) }
  textContent(selector: string, options?: ReadOptions) { return this.main.textContent(selector, options) }
  innerText(selector: string, options?: ReadOptions) { return this.main.innerText(selector, options) }
  innerHTML(selector: string, options?: ReadOptions) { return this.main.innerHTML(selector, options) }
  inputValue(selector: string, options?: ReadOptions) { return this.main.inputValue(selector, options) }
  getAttribute(selector: string, name: string, options?: ReadOptions) { return this.main.getAttribute(selector, name, options) }
  isVisible(selector: string, options?: ReadOptions) { return this.main.isVisible(selector, options) }
  isHidden(selector: string, options?: ReadOptions) { return this.main.isHidden(selector, options) }
  isEnabled(selector: string, options?: ReadOptions) { return this.main.isEnabled(selector, options) }
  isDisabled(selector: string, options?: ReadOptions) { return this.main.isDisabled(selector, options) }
  isEditable(selector: string, options?: ReadOptions) { return this.main.isEditable(selector, options) }
  isChecked(selector: string, options?: ReadOptions) { return this.main.isChecked(selector, options) }
  dispatchEvent(selector: string, type: string, init?: Record<string, unknown>, options?: ReadOptions) { return this.main.dispatchEvent(selector, type, init, options) }
  dragAndDrop(source: string, target: string, options?: DragOptions) { return this.main.dragAndDrop(source, target, options) }
  /** The whole page as an outline of roles, names and states. With refs, `[ref=e5]` finds the element again. */
  async ariaSnapshot(options: { mode?: string; depth?: number; boxes?: boolean; timeout?: number } = {}): Promise<string> { await this.main._arrived(); return this.main._call('function(o) { return this.snapshot(o) }', [{ value: { refs: options.mode === 'ai', depth: options.depth, boxes: options.boxes } }], true, deadline(options.timeout, this._timeout())).then(({ value }) => value) }

  // ---- waiting for events

  /** @internal */ async _waitForEvent(source: { on(name: string, handler: any): any; off(name: string, handler: any): any }, name: string, options: EventOptions = {}, label = 'page.waitForEvent'): Promise<any> {
    const { predicate, timeout } = typeof options === 'function' ? { predicate: options, timeout: undefined } : options
    const limit = deadline(timeout, this._timeout())
    let stop!: () => void
    const wait = new Promise((resolve, reject) => {
      const handler = async (payload: any) => { try { if (!predicate || (await predicate(payload))) resolve(payload) } catch (error) { reject(error) } }
      source.on(name, handler)
      stop = () => source.off(name, handler)
    })
    try { return await within(name === 'close' || name === 'crash' ? wait : Promise.race([wait, this._gone.promise]), limit, () => `${label}: Timeout ${limit.limit}ms exceeded while waiting for event "${name}"`) } finally { stop() }
  }
  waitForEvent(name: string, options?: EventOptions): Promise<any> { return this._waitForEvent(this, name, options) }
  waitForRequest(match: UrlMatch | ((request: Request) => boolean | Promise<boolean>), options: { timeout?: number } = {}): Promise<Request> {
    return this._waitForEvent(this, 'request', { ...options, predicate: (request: Request) => (typeof match === 'function' ? (match as any)(request) : urlMatches(this._baseURL(), request.url(), match)) }, `page.waitForRequest(${String(match)})`)
  }
  waitForResponse(match: UrlMatch | ((response: Response) => boolean | Promise<boolean>), options: { timeout?: number } = {}): Promise<Response> {
    return this._waitForEvent(this, 'response', { ...options, predicate: (response: Response) => (typeof match === 'function' ? (match as any)(response) : urlMatches(this._baseURL(), response.url(), match)) }, `page.waitForResponse(${String(match)})`)
  }

  // ---- setting it up

  viewportSize(): Size | null { return this._emulation.viewport }
  async setViewportSize(viewport: Size) { await this._inOrder(); this._emulation = { ...this._emulation, viewport: { width: viewport.width, height: viewport.height }, screen: undefined }; await this.driver.emulate(this._emulation, ['viewport']); this._stale = 500 }
  async emulateMedia(options: MediaOptions) {
    await this._inOrder()
    const next = { ...this._emulation }
    // null goes back to what the browser would do by itself.
    for (const key of ['media', 'colorScheme', 'reducedMotion', 'forcedColors', 'contrast'] as const) if (options[key] !== undefined) (next as any)[key] = options[key] === null && key !== 'colorScheme' ? undefined : options[key]
    this._emulation = next
    await this.driver.emulate(next, ['media'])
    this._stale = 500
  }
  async setExtraHTTPHeaders(headers: Record<string, string>) { this._emulation = { ...this._emulation, headers: { ...this._context._emulation.headers, ...headers } }; await this.driver.emulate(this._emulation, ['headers']) }
  /** @internal */ async _setOffline(offline: boolean) { this._emulation = { ...this._emulation, offline }; await this.driver.emulate(this._emulation, ['offline']) }
  setDefaultTimeout(timeout: number) { this.timeout = timeout }
  setDefaultNavigationTimeout(timeout: number) { this.navigationTimeout = timeout }
  async addInitScript(script: string | Function | { path?: string; content?: string }, arg?: unknown) { this.scripts.push(await initScript(script, arg)); await this._syncScripts() }
  async exposeBinding(name: string, handler: (source: any, ...args: any[]) => unknown) { this.bindings.set(name, handler); await this._bind(name, this.scripts) }
  /** @internal */ async _bind(name: string, scripts: string[]) {
    await this._listenIn()
    const source = bindingScript(name)
    if (!scripts.includes(source)) scripts.push(source)
    await this._syncScripts()
    await Promise.all(this.frames().map((frame) => frame.evaluate(source).catch(() => {})))
  }
  private bound = false
  async exposeFunction(name: string, handler: (...args: any[]) => unknown) { await this.exposeBinding(name, (_source, ...args) => handler(...args)) }
  async route(match: UrlMatch, handler: RouteHandler, { times }: { times?: number } = {}) { this.routes.push(routeEntry(match, handler, times)); await this._syncRouting() }
  /** Puts the test between the page and its sockets. Counts for documents that load after this. */
  async routeWebSocket(match: UrlMatch, handler: SocketEntry['handler']) {
    this.socketRoutes.push({ match, handler })
    if (!this.scripts.includes(socketScript)) this.scripts.push(socketScript)
    await this._listenIn()
    await this._syncScripts()
  }
  /** @internal */ async _listenIn() { if (!this.bound) { this.bound = true; await this.driver.addBinding('__bonkerCall').catch(() => {}) } }
  async unroute(match: UrlMatch, handler?: RouteHandler) { for (const entry of [...this.routes]) if (String(entry.match) === String(match) && (!handler || entry.handler === handler)) this.routes.splice(this.routes.indexOf(entry), 1); await this._syncRouting() }
  async unrouteAll({ behavior }: { behavior?: StopBehavior } = {}) { const ended = await stopRoutes(this.routes, behavior); await ended(); await this._syncRouting() }
  /** Answers from a recording instead of the network, or makes that recording with `update`. */
  async routeFromHAR(path: string, options: RouteFromHar = {}) { await this._context._fromHar(path, options, this) }
  async bringToFront() { await this.driver.bringToFront() }
  /** Playwright opens its inspector here. Without a window there is nothing to open, and both go on. */
  async pause() { if (this._context.browser()?._headed) throw new Error("page.pause: Bonker has no inspector window. Use bonker open --headed to look at the page and drive it by hand") }
  async consoleMessages({ filter = 'since-navigation' }: { filter?: 'all' | 'since-navigation' } = {}): Promise<ConsoleMessage[]> { return this.said.filter(({ visit }) => filter === 'all' || visit === this.visit).map(({ message }) => message) }
  async clearConsoleMessages() { this.said.length = 0 }
  async pageErrors({ filter = 'since-navigation' }: { filter?: 'all' | 'since-navigation' } = {}): Promise<Error[]> { return this.thrown.filter(({ visit }) => filter === 'all' || visit === this.visit).map(({ error }) => error) }
  async clearPageErrors() { this.thrown.length = 0 }
  /** The last hundred requests the page made. */
  async requests(): Promise<Request[]> { return [...this.network.values()].slice(-100) }
  opener(): Promise<Page | null> { return Promise.resolve(this.driver.openerId ? this._context.pages().find((page) => (page.driver as any).targetId === this.driver.openerId || (page.driver as any).id === this.driver.openerId) ?? null : null) }
  workers(): Worker[] { return [...this.crew.values()] }
  video() { return this._context._videos.get(this) ?? null }
  async requestGC() { await this.driver.collectGarbage() }
  async hideHighlight() { await Promise.all(this.frames().map((frame) => frame.evaluate(() => { for (const box of document.querySelectorAll('bonker-highlight')) box.remove() }).catch(() => {}))) }
  isClosed() { return this.isGone || this.closing }
  async close({ runBeforeUnload = false, reason }: { runBeforeUnload?: boolean; reason?: string } = {}) {
    if (this.isGone) return
    if (!runBeforeUnload) await this._context._videos.get(this)?._stop()
    if (reason && !runBeforeUnload) this._endWith(reason)
    await going(this.driver.close(runBeforeUnload))
    if (!runBeforeUnload) { this.closing = true; await atMost(this.left, 2000) }
  }
  async [Symbol.asyncDispose]() { await this.close() }

  // ---- pictures

  async screenshot(options: ScreenshotOptions = {}): Promise<Buffer> { return this._shoot(options, Boolean(options.fullPage)) }
  /** @internal */ async _shoot(options: ScreenshotOptions, wholePage: boolean): Promise<Buffer> {
    await this.main._arrived()
    const type = options.type ?? (/\.jpe?g$/i.test(options.path ?? '') ? 'jpeg' : /\.webp$/i.test(options.path ?? '') ? 'webp' : 'png')
    const still = options.animations === 'disabled'
    const limit = deadline(options.timeout, this._timeout() || 30_000)
    const frames = this.frames()
    const dress = (on: boolean) => Promise.all(frames.map((frame) => frame._call('function(on, css, caret, still) { this.dress(on, css, caret, still); return on ? this.painted() : true }', [{ value: on }, { value: options.style ?? '' }, { value: options.caret !== 'initial' }, { value: still }], true, deadline(5000, 5000)).catch(() => {})))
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
/** How the reload connections of Next, webpack and Vite can be told from an app's own. */
const reloads = /[/_-](?:hmr|webpack-dev-server|livereload|sockjs-node)\b|\/__webpack_hmr/
const viteHello = /^\{"type":"connected"\}$/
const outlasting = new Set(['fetch', 'beacon', 'ping'])
const codeTypes = new Set(['script', 'stylesheet', 'fetch', 'xhr'])
const bindingScript = (name: string) => `(() => { if (!window[${JSON.stringify(name)}]) { window.__bonkerCalls ??= new Map(); window[${JSON.stringify(name)}] = (...args) => new Promise((resolve, reject) => { const id = Math.random().toString(36).slice(2) + window.__bonkerCalls.size; window.__bonkerCalls.set(id, [resolve, reject]); window.__bonkerCall(JSON.stringify({ name: ${JSON.stringify(name)}, id, args: args.map((arg) => arg === undefined ? { $b: 'u' } : arg) })) }) } })()`

