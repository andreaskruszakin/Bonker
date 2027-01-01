// Chromium over the DevTools protocol.
import { Hub, ProtocolError, type Json } from './pipe.ts'
import type { Wire } from './attach.ts'
import { macCommands } from './mac.ts'
import { ownWorld } from './driver.ts'
import type {
  BrowserDriver, ConsoleInfo, ContextDriver, ContextDriverOptions, ContextHost, ContinueInfo, Cookie, Emulation, FulfillInfo, KeyStroke, MouseButton,
  PageDriver, PageHost, Paused, RouteRules, RawSession, Remote, RemoteArg, ShotOptions, Size, WorkerDriver,
} from './driver.ts'

class Session extends Hub {
  detached = false
  onclose = () => {}
  constructor(private readonly pipe: Wire, readonly id?: string) { super() }
  send(method: string, params: Json = {}, now?: (value: any) => void): Promise<any> {
    if (this.detached) return Promise.reject(new ProtocolError(method, 'Target page, context or browser has been closed'))
    return this.pipe.send(method, params, this.id ? { sessionId: this.id } : {}, this.id, now)
  }
  /** Ids are only unique within a session, so outside the page's own one they carry its name. */
  mark<T extends string | number>(id: T): T | string { return this.guest ? `${this.id}|${id}` : id }
  own(remote: Remote): Remote { return this.guest && remote.objectId ? { ...remote, objectId: this.mark(remote.objectId) } : remote }
  /** Set for a frame that lives in another process than its page. */
  guest = false
  /** Fire and forget, for settings whose failure only means the page is gone. */
  post(method: string, params: Json = {}) { this.send(method, params).catch(() => {}) }
}

export class ChromiumBrowser implements BrowserDriver {
  version = ''
  onclose = () => {}
  private readonly root: Session
  private readonly sessions = new Map<string, Session>()
  private readonly contexts = new Map<string, ChromiumContext>()
  private readonly pages = new Map<string, ChromiumPage>()
  private readonly targets = new Map<string, string>()

  /** The context that was there before us, and its id once it is known. */
  private own?: ChromiumContext
  private ownId?: string

  /** `borrowed` is a browser somebody else started: it stays open when we leave, and its tabs stay as they are. */
  constructor(readonly pipe: Wire, readonly borrowed = false) {
    this.root = new Session(pipe)
    pipe.onclose = () => this.onclose()
    pipe.onmessage = (message) => {
      const session = message.sessionId ? this.sessions.get(message.sessionId) : this.root
      session?.emit(message.method, message.params)
    }
    this.root.on('Target.attachedToTarget', (event) => this.attached(event))
    this.root.on('Target.detachedFromTarget', ({ sessionId }) => this.detached(sessionId))
    this.root.on('Browser.downloadWillBegin', (event) => {
      const page = [...this.pages.values()].find((entry) => entry.hasFrame(event.frameId))
      const context = page?.context ?? this.own ?? [...this.contexts.values()][0]
      context?.host.downloadStarted({ pageDriver: page, id: event.guid, url: event.url, name: event.suggestedFilename })
    })
    this.root.on('Browser.downloadProgress', (event) => {
      if (event.state === 'inProgress') return
      for (const context of [...this.contexts.values(), ...(this.own ? [this.own] : [])]) context.host.downloadFinished(event.guid, event.state === 'canceled' ? 'canceled' : undefined, this.borrowed && context === this.own ? event.filePath : undefined)
    })
  }

  static async open(pipe: Wire, borrowed = false) {
    const browser = new ChromiumBrowser(pipe, borrowed)
    // Someone else's tabs are taken in once there is a context to put them in.
    const [{ product, userAgent }] = await Promise.all([browser.root.send('Browser.getVersion'), borrowed ? undefined : browser.watch()])
    browser.version = String(product).split('/')[1] ?? product
    browser.whole = !/headless/i.test(product)
    browser.headed = !/headless/i.test(userAgent)
    return browser
  }

  headed = false
  /** The Chrome people use, whose windows have a frame even when nobody sees them. The headless shell has none. */
  whole = false
  /** The whole Chrome has pages of its own, such as the list under the address bar. They are no part of a test, so
   *  they start without waiting for us, and a context that has one can go on to the next test. */
  private watch() { return this.root.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [...['browser', 'tab', 'browser_ui'].map((type) => ({ type, exclude: true })), {}] }) }
  async ownContext(options: ContextDriverOptions) {
    const [{ defaultBrowserContextId, browserContextIds }, { targetInfos }] = await Promise.all([this.root.send('Target.getBrowserContexts'), this.root.send('Target.getTargets')])
    this.ownId = defaultBrowserContextId ?? targetInfos.find(({ type, browserContextId }: Json) => type === 'page' && !browserContextIds.includes(browserContextId))?.browserContextId
    this.own = new ChromiumContext(this, undefined, options)
    // The person's downloads keep going where they always went. We only hear about them.
    this.root.post('Browser.setDownloadBehavior', this.borrowed ? { behavior: 'default', eventsEnabled: true } : { behavior: options.acceptDownloads ? 'allowAndName' : 'deny', downloadPath: options.downloadsPath, eventsEnabled: true })
    return this.own
  }
  /** Tabs that sleep to save memory never answer, so nobody waits for them. */
  async join() {
    await this.watch()
    await Promise.all([...this.pages.values()].filter(({ context }) => context === this.own).map((page) => Promise.race([page.ready.catch(() => {}), new Promise((resolve) => { setTimeout(resolve, 5000).unref() })])))
  }

  private attached({ sessionId, targetInfo, waitingForDebugger }: Json) {
    // A second session with something we already have was asked for, through `session()`.
    if (targetInfo.type === 'browser' || this.pages.has(targetInfo.targetId)) return
    const session = new Session(this.pipe, sessionId)
    this.sessions.set(sessionId, session)
    const context = this.contexts.get(targetInfo.browserContextId) ?? (this.own && (this.ownId ?? targetInfo.browserContextId) === targetInfo.browserContextId ? this.own : undefined)
    if (targetInfo.type === 'service_worker' && context && !context.borrowed) {
      const worker: ChromiumWorker = new ChromiumWorker(session, targetInfo.url, waitingForDebugger, (message) => context.host.serviceWorkerSaid(message))
      session.onclose = () => context.host.serviceWorkerEnded(worker)
      context.host.serviceWorkerStarted(worker)
      worker.start()
      return
    }
    if (targetInfo.type !== 'page' || !context || targetInfo.url.startsWith('devtools://')) {
      context?.host.guestSeen(targetInfo.type)
      // Browser tabs we didn't open, and whatever else there is: let them run, and stay out of the way. Leave
      // only once the target has answered: a service worker whose session goes first can stay paused for good.
      const running = waitingForDebugger ? session.send('Runtime.runIfWaitingForDebugger').catch(() => {}) : Promise.resolve()
      void running.then(() => this.root.post('Target.detachFromTarget', { sessionId }))
      return
    }
    const page = new ChromiumPage(this, context, session, targetInfo.targetId, targetInfo.openerId)
    this.pages.set(targetInfo.targetId, page)
    this.targets.set(sessionId, targetInfo.targetId)
    page.host = context.host.pageCreated(page)
    page.start()
  }

  detached(sessionId: string) {
    const session = this.sessions.get(sessionId)
    this.sessions.delete(sessionId)
    if (session) { session.detached = true; this.pipe.abandon(sessionId); session.onclose() }
    const targetId = this.targets.get(sessionId)
    if (!targetId) return
    this.targets.delete(sessionId)
    const page = this.pages.get(targetId)
    this.pages.delete(targetId)
    page?.host.closed()
  }

  addSession(id: string) {
    const session = new Session(this.pipe, id)
    this.sessions.set(id, session)
    return session
  }
  dropSession(id: string) { this.sessions.delete(id) }
  page(targetId: string) { return this.pages.get(targetId) }
  send(method: string, params: Json = {}) { return this.root.send(method, params) }

  async newContext(options: ContextDriverOptions) {
    const { browserContextId } = await this.root.send('Target.createBrowserContext', {
      disposeOnDetach: true,
      ...(options.proxy && { proxyServer: options.proxy.server, proxyBypassList: ['<-loopback>', options.proxy.bypass].filter(Boolean).join(',') }),
    })
    return this.owned(browserContextId, options)
  }
  /** Tabs that open in the browser's context from now on belong to a context of ours made here. */
  owned(browserContextId: string, options: ContextDriverOptions) {
    const context = new ChromiumContext(this, browserContextId, options)
    this.contexts.set(browserContextId, context)
    this.root.post('Browser.setDownloadBehavior', { behavior: options.acceptDownloads ? 'allowAndName' : 'deny', browserContextId, downloadPath: options.downloadsPath, eventsEnabled: true })
    return context
  }
  pagesOf(context: ChromiumContext) { return [...this.pages.values()].filter((page) => page.context === context) }
  forget(id?: string) { if (id) this.contexts.delete(id) }
  /** Every message of a session made here is the caller's. */
  raw(sessionId: string): RawSession {
    const session = this.addSession(sessionId)
    const raw: RawSession = {
      send: (method, params) => session.send(method, params), onevent: () => {}, onclose: () => {},
      detach: async () => { await this.root.send('Target.detachFromTarget', { sessionId }).catch(() => {}); this.dropSession(sessionId) },
    }
    session.emit = (name, params) => raw.onevent(name, params)
    session.onclose = () => raw.onclose()
    return raw
  }
  async session() { return this.raw((await this.root.send('Target.attachToBrowserTarget')).sessionId) }
  async close() {
    if (this.borrowed) await Promise.all([...this.contexts.values()].map((context) => context.close()))
    // A profile folder is written while the browser says goodbye, so it gets the time for that.
    else if (this.own) await Promise.race([this.root.send('Browser.close').then(() => new Promise<void>((resolve) => { const { onclose } = this; this.onclose = () => { onclose(); resolve() } })).catch(() => {}), new Promise((resolve) => { setTimeout(resolve, 5000).unref() })])
    await this.pipe.kill()
  }
  kill() { void this.pipe.kill() }
}

const permissionNames: Record<string, string> = {
  geolocation: 'geolocation', midi: 'midi', notifications: 'notifications', camera: 'videoCapture', microphone: 'audioCapture', 'background-sync': 'backgroundSync',
  'ambient-light-sensor': 'sensors', accelerometer: 'sensors', gyroscope: 'sensors', magnetometer: 'sensors', 'clipboard-read': 'clipboardReadWrite',
  'clipboard-write': 'clipboardSanitizedWrite', 'payment-handler': 'paymentHandler', 'midi-sysex': 'midiSysex', 'storage-access': 'storageAccess', 'local-fonts': 'localFonts', 'local-network-access': 'localNetworkAccess',
}

class ChromiumContext implements ContextDriver {
  host!: ContextHost
  /** Without an id it is the context the browser came with. */
  constructor(readonly browser: ChromiumBrowser, readonly id: string | undefined, readonly options: ContextDriverOptions) {}
  /** True when the tabs in here belong to a person. */
  get borrowed() { return this.browser.borrowed && !this.id }
  join() { return this.browser.join() }
  async newPage() {
    const { targetId } = await this.browser.send('Target.createTarget', { url: 'about:blank', browserContextId: this.id })
    const page = this.browser.page(targetId)!
    page.ours = true
    if (this.borrowed) await page.use()
    await page.ready
    return page
  }
  async cookies() {
    const { cookies } = await this.browser.send('Storage.getCookies', { browserContextId: this.id })
    return cookies.map((cookie: Json): Cookie => ({
      name: cookie.name, value: cookie.value, domain: cookie.domain, path: cookie.path, expires: cookie.session ? -1 : cookie.expires,
      httpOnly: cookie.httpOnly, secure: cookie.secure, sameSite: cookie.sameSite ?? 'Lax',
    }))
  }
  async setCookies(cookies: Cookie[]) {
    await this.browser.send('Storage.setCookies', { cookies: cookies.map(({ expires, ...rest }) => (expires === -1 || expires === undefined ? rest : { ...rest, expires })), browserContextId: this.id })
  }
  async clearCookies() { await this.browser.send('Storage.clearCookies', { browserContextId: this.id }) }
  async grantPermissions(origin: string | undefined, permissions: string[]) {
    const mapped = permissions.map((name) => {
      if (!permissionNames[name]) throw new Error(`Unknown permission: ${name}`)
      return permissionNames[name]
    })
    await this.browser.send('Browser.grantPermissions', { origin, browserContextId: this.id, permissions: mapped })
  }
  async cancelDownload(guid: string) { await this.browser.send('Browser.cancelDownload', { guid, browserContextId: this.id }) }
  async clearPermissions() { await this.browser.send('Browser.resetPermissions', { browserContextId: this.id }) }
  async setGeolocation() { /* applied per page through emulate() */ }
  async passOn(options: ContextDriverOptions) {
    await Promise.all(this.browser.pagesOf(this).map((page) => page.halt()))
    return this.browser.owned(this.id!, options)
  }
  async sweep({ client }: ChromiumPage, origins: string[]) {
    await Promise.all([
      this.clearCookies(),
      ...origins.map((origin) => client.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' })),
      // Turning the cache off and on empties what the process keeps in memory, and the second call the rest.
      client.send('Network.setCacheDisabled', { cacheDisabled: true }), client.send('Network.setCacheDisabled', { cacheDisabled: false }), client.send('Network.clearBrowserCache'),
    ])
  }
  async close() {
    if (!this.id) return
    this.browser.forget(this.id)
    await this.browser.send('Target.disposeBrowserContext', { browserContextId: this.id }).catch(() => {})
  }
}

/** What a page keeps in memory and hands out again without asking. Its own calls (fetch, XHR) always ask, and may read the header we would change. */
const remembered = new Set(['script', 'stylesheet', 'image', 'font', 'texttrack', 'manifest', 'prefetch', 'other'])
const abortReasons: Record<string, string> = {
  aborted: 'Aborted', accessdenied: 'AccessDenied', addressunreachable: 'AddressUnreachable', blockedbyclient: 'BlockedByClient', blockedbyresponse: 'BlockedByResponse',
  connectionaborted: 'ConnectionAborted', connectionclosed: 'ConnectionClosed', connectionfailed: 'ConnectionFailed', connectionrefused: 'ConnectionRefused',
  connectionreset: 'ConnectionReset', internetdisconnected: 'InternetDisconnected', namenotresolved: 'NameNotResolved', timedout: 'TimedOut', failed: 'Failed',
}

const conditions = (offline: boolean) => ({ offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
const requestBody = (request: Json): Buffer | undefined => {
  if (request.postDataEntries?.length) return Buffer.concat(request.postDataEntries.map((entry: Json) => Buffer.from(entry.bytes ?? '', 'base64')))
  return request.postData === undefined ? undefined : Buffer.from(request.postData)
}

async function run(client: Session, method: 'Runtime.evaluate' | 'Runtime.callFunctionOn', params: Json): Promise<Remote> {
  const { result, exceptionDetails } = await client.send(method, params)
  if (exceptionDetails) throw asThrown(exceptionDetails)
  return result
}
const said = (event: Json, client?: Session): ConsoleInfo => {
  const frame = event.stackTrace?.callFrames[0]
  return {
    type: event.type, args: client?.guest ? event.args.map((arg: Remote) => client.own(arg)) : event.args, contextId: client ? client.mark(event.executionContextId) : event.executionContextId, text: event.args.map(preview).join(' '),
    location: { url: frame?.url ?? '', lineNumber: frame?.lineNumber ?? 0, columnNumber: frame?.columnNumber ?? 0 },
  }
}

class ChromiumWorker implements WorkerDriver {
  readonly ready: Promise<void>
  constructor(readonly client: Session, readonly url: string, private readonly held: boolean, heard: (message: ConsoleInfo) => void) {
    // A worker that was already running when we came has run its script. Older browsers never say so.
    this.ready = held ? new Promise((resolve) => { client.on('Inspector.workerScriptLoaded', () => resolve()); setTimeout(resolve, 5000).unref() }) : Promise.resolve()
    client.on('Runtime.consoleAPICalled', (event) => heard({ ...said(event), worker: this }))
  }
  start() { this.client.post('Runtime.enable'); if (this.held) this.client.post('Runtime.runIfWaitingForDebugger') }
  evaluate(expression: string) { return run(this.client, 'Runtime.evaluate', { expression }) }
  call(objectId: string, functionDeclaration: string, args: RemoteArg[], returnByValue: boolean) { return run(this.client, 'Runtime.callFunctionOn', { objectId, functionDeclaration, arguments: args, returnByValue, awaitPromise: true }) }
  release(objectId: string) { this.client.post('Runtime.releaseObject', { objectId }) }
}

class ChromiumPage implements PageDriver {
  host!: PageHost
  ready!: Promise<void>
  /** Which session speaks for each frame. */
  private readonly frames = new Map<string, Session>()
  private started = false
  private scripts: string[] = []
  private readonly scriptIds = new Map<Session, Promise<string>[]>()
  private routing = false
  private readonly asked = new Set<string>()
  private get logins() { return Boolean(this.emulation.credentials?.length || this.context.options.login?.username) }
  private emulation: Emulation
  private metrics?: Json

  constructor(readonly browser: ChromiumBrowser, readonly context: ChromiumContext, readonly client: Session, readonly targetId: string, readonly openerId?: string) {
    this.emulation = { ...context.options.emulation }
  }
  /** Set on tabs we opened. In a borrowed browser every other tab is somebody's. */
  ours = false
  private used = false
  /** A person's tab that nobody has touched yet. It keeps its own dialogs. */
  get untouched() { return this.context.borrowed && !this.used }
  /** From the first action on, the tab has to believe it has the focus, or keys go nowhere. */
  async use() { if (this.untouched) { this.used = true; await this.client.send('Emulation.setFocusEmulationEnabled', { enabled: true }) } }
  hasFrame(id: string) { return this.frames.has(id) }

  /** Everything is sent in one burst: the browser handles commands in order, so nothing waits. */
  start() {
    const { client } = this
    this.listen()
    const frameTree = client.send('Page.getFrameTree', {}, ({ frameTree }) => this.adoptTree(client, frameTree))
    const { routing } = this
    const scripts = this.addScripts(client, this.scripts)
    this.started = true
    const steps = [
      client.send('Page.enable'), frameTree,
      client.send('Page.setLifecycleEventsEnabled', { enabled: true }), client.send('Runtime.enable'), client.send('Network.enable'), client.send('Log.enable'),
      ...this.bindings.map((name) => client.send('Runtime.addBinding', { name })),
      ...(this.context.borrowed ? [] : [client.send('Emulation.setFocusEmulationEnabled', { enabled: true })]), this.emulate(this.emulation),
      ...scripts,
      ...(routing || this.logins ? [this.setRouting(routing)] : []),
      // A tab that was already open can hold frames of other sites. They live in processes of their own,
      // so on a busy machine one can answer before its parent is known, and it would belong to nobody.
      this.context.borrowed ? frameTree.then(() => this.watchTargets(client)) : this.watchTargets(client),
      client.send('Runtime.runIfWaitingForDebugger'),
    ]
    // Those frames have introduced themselves by now, and each may bring in more.
    this.ready = Promise.all(steps).then(async () => { for (let known = -1; known !== this.rooms.size;) { known = this.rooms.size; await Promise.all(this.rooms.values()) } })
    this.ready.catch(() => {})
  }

  private adoptTree(client: Session, tree: Json, parentId = tree.frame.parentId) {
    const { frame } = tree
    this.frames.set(frame.id, client)
    this.host.frameAttached(frame.id, parentId)
    // A frame that is only just moving in has nothing to show yet.
    if (!client.guest || frame.url) this.host.frameNavigated({ id: frame.id, parentId, url: frame.url + (frame.urlFragment ?? ''), name: frame.name, loaderId: frame.loaderId }, true)
    for (const child of tree.childFrames ?? []) this.adoptTree(client, child)
  }

  private listen(client = this.client) {
    const on = (name: string, handler: (event: Json) => void) => client.on(name, handler)
    on('Page.frameAttached', ({ frameId, parentFrameId }) => { this.frames.set(frameId, client); this.host.frameAttached(frameId, parentFrameId) })
    on('Page.frameDetached', ({ frameId, reason }) => { if (reason !== 'swap') { this.frames.delete(frameId); this.host.frameDetached(frameId) } })
    on('Page.frameNavigated', ({ frame }) => {
      this.frames.set(frame.id, client)
      this.host.frameNavigated({ id: frame.id, parentId: frame.parentId, url: frame.url + (frame.urlFragment ?? ''), name: frame.name, loaderId: frame.loaderId }, false)
    })
    on('Page.navigatedWithinDocument', ({ frameId, url }) => this.host.frameMovedWithin(frameId, url))
    on('Page.frameRequestedNavigation', ({ frameId, disposition }) => { if (disposition === 'currentTab') this.host.navigationStarted(frameId) })
    on('Page.frameStartedNavigating', ({ frameId, loaderId, navigationType }) => { if (!/sameDocument/i.test(navigationType)) this.host.navigationStarted(frameId, loaderId) })
    on('Page.lifecycleEvent', ({ frameId, name }) => {
      if (name === 'load') this.host.frameLifecycle(frameId, 'load')
      else if (name === 'DOMContentLoaded') this.host.frameLifecycle(frameId, 'domcontentloaded')
    })
    on('Runtime.executionContextCreated', ({ context }) => { if (this.emulation.javaScriptEnabled === false ? context.name === ownWorld : context.auxData?.isDefault) this.host.contextCreated(context.auxData.frameId, client.mark(context.id), client) })
    on('Runtime.executionContextDestroyed', ({ executionContextId }) => this.host.contextDestroyed(client.mark(executionContextId), client))
    on('Runtime.executionContextsCleared', () => this.host.contextsCleared(client))
    on('Runtime.consoleAPICalled', (event) => this.host.consoleMessage(said(event, client)))
    on('Log.entryAdded', ({ entry }) => {
      if (entry.args) for (const arg of entry.args) if (arg.objectId) client.post('Runtime.releaseObject', { objectId: arg.objectId })
      if (entry.source !== 'worker') this.host.consoleMessage({ type: entry.level === 'verbose' ? 'debug' : entry.level, text: entry.text, args: [], location: { url: entry.url ?? '', lineNumber: entry.lineNumber ?? 0, columnNumber: 0 } })
    })
    on('Runtime.exceptionThrown', ({ exceptionDetails }) => this.host.pageError(toError(exceptionDetails)))
    on('Runtime.bindingCalled', ({ name, payload, executionContextId }) => this.host.bindingCalled(name, payload, client.mark(executionContextId)))
    on('Page.javascriptDialogOpening', ({ type, message, defaultPrompt }) => this.host.dialogOpened({
      type, message, defaultValue: defaultPrompt ?? '', answer: (accept, promptText) => client.send('Page.handleJavaScriptDialog', { accept, promptText }),
    }))
    on('Input.dragIntercepted', ({ data }) => this.dragStarted?.(data))
    on('Page.fileChooserOpened', ({ frameId, backendNodeId, mode }) => this.host.fileChooserOpened(frameId, { backendNodeId }, mode === 'selectMultiple'))
    on('Inspector.targetCrashed', () => this.host.crashed())
    on('Page.screencastFrame', ({ data, sessionId, metadata }) => {
      client.post('Page.screencastFrameAck', { sessionId })
      this.host.screencastFrame(Buffer.from(data, 'base64'), metadata.timestamp ?? Date.now() / 1000)
    })
    this.listenToNetwork(client)
  }

  /** Frames that live in another process, because they belong to another site. Settles when each can be used. */
  private readonly rooms = new Map<Session, Promise<unknown>>()
  private get documents() { return [this.client, ...this.rooms.keys()] }
  private moveIn(session: Session, frameId: string, parentId: string | undefined, held: boolean) {
    session.guest = true
    this.listen(session)
    this.frames.set(frameId, session)
    const tree = session.send('Page.getFrameTree', {}, ({ frameTree }) => { if (this.frames.get(frameId) === session) this.adoptTree(session, frameTree, parentId) })
    this.rooms.set(session, Promise.all([
      session.send('Page.enable'), tree, session.send('Page.setLifecycleEventsEnabled', { enabled: true }), session.send('Runtime.enable'), session.send('Network.enable'), session.send('Log.enable'),
      ...this.bindings.map((name) => session.send('Runtime.addBinding', { name })),
      ...this.settings(session), ...this.addScripts(session, this.scripts),
      ...(this.emulation.headers ? [session.send('Network.setExtraHTTPHeaders', { headers: this.emulation.headers })] : []),
      ...(this.emulation.offline ? [session.send('Network.emulateNetworkConditions', conditions(true))] : []),
      ...(this.chooser ? [session.send('Page.setInterceptFileChooserDialog', { enabled: true })] : []),
      ...(this.routing || this.logins ? [this.intercept(session), ...this.forget(session)] : []),
      held ? this.watchTargets(session, frameId) : tree.then(() => this.watchTargets(session, frameId)),
      ...(held ? [session.send('Runtime.runIfWaitingForDebugger')] : []),
    ]).catch(() => {}))
    session.onclose = () => {
      this.rooms.delete(session)
      this.scriptIds.delete(session)
      this.host.contextsCleared(session)
      // It went home to its parent's process, or it is gone. The parent tells of the first, if we give it a moment.
      void this.client.send('Page.enable').catch(() => {}).then(() => { if (this.frames.get(frameId) === session) { this.frames.delete(frameId); this.host.frameDetached(frameId) } })
    }
  }

  /** Workers have a line of their own, and what they ask the network for is only told there. */
  private readonly crew = new Map<Session, string>()
  private watchTargets(client: Session, frameId?: string) {
    client.on('Target.attachedToTarget', ({ sessionId, targetInfo, waitingForDebugger }) => {
      const session = this.browser.addSession(sessionId)
      if (targetInfo.type === 'iframe') return this.moveIn(session, targetInfo.targetId, targetInfo.parentFrameId, waitingForDebugger)
      if (targetInfo.type !== 'worker') {
        if (waitingForDebugger) session.post('Runtime.runIfWaitingForDebugger')
        client.post('Target.detachFromTarget', { sessionId })
        return
      }
      const worker = new ChromiumWorker(session, targetInfo.url, waitingForDebugger, (message) => this.host.consoleMessage(message))
      const owner = targetInfo.parentFrameId ?? frameId ?? this.targetId
      this.crew.set(session, owner)
      session.onclose = () => { this.crew.delete(session); this.host.workerEnded(worker) }
      session.on('Runtime.exceptionThrown', ({ exceptionDetails }) => this.host.pageError(toError(exceptionDetails)))
      this.listenToNetwork(session, owner)
      this.host.workerStarted(worker)
      session.post('Network.enable')
      const { headers, offline } = this.emulation
      if (headers) session.post('Network.setExtraHTTPHeaders', { headers })
      if (offline) session.post('Network.emulateNetworkConditions', conditions(offline))
      if (this.routing || this.logins) this.intercept(session).catch(() => {})
      this.watchTargets(session, owner).catch(() => {})
      worker.start()
    })
    client.on('Target.detachedFromTarget', ({ sessionId }) => this.browser.detached(sessionId))
    // In somebody's own browser nothing is held up on our account.
    return client.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: !this.context.borrowed, flatten: true })
  }

  private listenToNetwork(client: Session, owner?: string) {
    const on = (name: string, handler: (event: Json) => void) => client.on(name, handler)
    on('Network.requestWillBeSent', (event) => {
      if (event.request.url.startsWith('data:')) return
      // The whole Chrome looks for a tab icon by itself, which is no request of the page.
      if (event.request.url.endsWith('/favicon.ico') || this.icons.has(event.requestId)) { this.icons.add(event.requestId); return }
      if (client !== this.client) this.askedBy.set(event.requestId, client)
      if (event.redirectResponse) this.response(event.requestId, event.redirectResponse, Boolean(event.redirectHasExtraInfo))
      const { request } = event
      this.host.requestSent({
        id: event.requestId, frameId: event.frameId ?? owner, documentId: event.requestId === event.loaderId && event.type === 'Document' ? event.loaderId : undefined,
        url: request.url + (request.urlFragment ?? ''), method: request.method, headers: lower(request.headers), postData: requestBody(request),
        resourceType: (event.type ?? 'other').toLowerCase(), redirectedFrom: event.redirectResponse ? event.requestId : undefined, time: event.wallTime * 1000,
      })
    })
    on('Network.responseReceived', ({ requestId, response, hasExtraInfo }) => { if (client !== this.client) this.askedBy.set(requestId, client); this.response(requestId, response, Boolean(hasExtraInfo)) })
    on('Network.requestWillBeSentExtraInfo', ({ requestId, headers }) => this.host.rawHeaders(requestId, 'request', headerList(headers)))
    on('Network.responseReceivedExtraInfo', ({ requestId, headers }) => this.host.rawHeaders(requestId, 'response', headerList(headers)))
    on('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
      const headersSize = this.headerBytes.get(requestId)
      this.headerBytes.delete(requestId)
      this.host.requestFinished(requestId, headersSize === undefined ? undefined : { bodySize: Math.max(0, encodedDataLength - headersSize), headersSize })
    })
    on('Network.loadingFailed', ({ requestId, errorText, blockedReason }) => this.host.requestFailed(requestId, errorText || blockedReason || 'net::ERR_FAILED'))
    on('Network.webSocketCreated', ({ requestId, url }) => this.host.socketOpened(requestId, url))
    on('Network.webSocketFrameSent', ({ requestId, response }) => this.host.socketFrame(requestId, 'sent', socketPayload(response)))
    on('Network.webSocketFrameReceived', ({ requestId, response }) => this.host.socketFrame(requestId, 'received', socketPayload(response)))
    on('Network.webSocketClosed', ({ requestId }) => this.host.socketClosed(requestId))
    on('Fetch.requestPaused', (event) => {
      if (event.responseStatusCode !== undefined || event.responseErrorReason) return this.answered(client, event)
      if (event.request.url.endsWith('/favicon.ico')) return client.post('Fetch.failRequest', { requestId: event.requestId, errorReason: 'Aborted' })
      if (event.request.method === 'OPTIONS' && this.routing) return void this.answerPreflight(client, event)
      this.host.requestPaused({
        from: client, id: event.requestId, requestId: event.networkId, frameId: event.frameId ?? owner, url: event.request.url + (event.request.urlFragment ?? ''), method: event.request.method,
        headers: lower(event.request.headers), postData: requestBody(event.request), resourceType: (event.resourceType ?? 'other').toLowerCase(),
      })
    })
    on('Fetch.authRequired', ({ requestId, authChallenge }) => {
      const { login: proxy } = this.context.options
      const found = authChallenge.source === 'Proxy' ? (proxy?.username ? { username: proxy.username, password: proxy.password ?? '' } : undefined) : this.emulation.credentials?.find(({ origin }) => !origin || new URL(origin).origin === new URL(authChallenge.origin).origin)
      // A login that was refused once is refused again, so the page gets to see the refusal.
      const known = `${client.id} ${requestId}`
      const again = this.asked.has(known)
      this.asked.add(known)
      client.post('Fetch.continueWithAuth', { requestId, authChallengeResponse: again ? { response: 'CancelAuth' } : found ? { response: 'ProvideCredentials', username: found.username, password: found.password } : { response: 'Default' } })
    })
  }

  /** A mocked cross-origin call still has to pass the browser's own preflight. */
  private answerPreflight(client: Session, event: Json) {
    const headers = lower(event.request.headers)
    client.post('Fetch.fulfillRequest', {
      requestId: event.requestId, responseCode: 204, responsePhrase: 'No Content',
      responseHeaders: [
        { name: 'Access-Control-Allow-Origin', value: headers.origin ?? '*' },
        { name: 'Access-Control-Allow-Methods', value: headers['access-control-request-method'] ?? 'GET, POST, OPTIONS, DELETE' },
        { name: 'Access-Control-Allow-Headers', value: headers['access-control-request-headers'] ?? '*' },
        { name: 'Access-Control-Allow-Credentials', value: 'true' },
      ],
    })
  }

  /** Requests for a tab icon. */
  private readonly icons = new Set<string>()
  /** What had arrived when the headers were read, which is the headers. */
  private readonly headerBytes = new Map<string, number>()
  private response(id: string, response: Json, raw: boolean) {
    if (!response.fromDiskCache && response.encodedDataLength > 0) this.headerBytes.set(id, response.encodedDataLength)
    const headers = lower(response.headers)
    if (this.said.has(id)) { const own = this.said.get(id); this.said.delete(id); if (own === undefined) delete headers['cache-control']; else headers['cache-control'] = own }
    this.host.responseReceived({
      id, url: response.url + (response.urlFragment ?? ''), status: response.status, statusText: response.statusText, headers, fromCache: response.fromDiskCache,
      fromServiceWorker: response.fromServiceWorker, timing: response.timing && timingOf(response.timing), raw, protocol: response.protocol,
      certificate: response.securityDetails && { protocol: response.securityDetails.protocol, subjectName: response.securityDetails.subjectName, issuer: response.securityDetails.issuer, validFrom: response.securityDetails.validFrom, validTo: response.securityDetails.validTo },
      remoteAddress: response.remoteIPAddress ? { ipAddress: response.remoteIPAddress, port: response.remotePort } : undefined,
    })
  }

  /** The session an id came from, and the id as that session knows it. */
  private at(id: string | number): [Session, string | number] {
    const split = typeof id === 'string' ? id.indexOf('|') : -1
    if (split < 0) return [this.client, id]
    const name = (id as string).slice(0, split)
    const session = [...this.rooms.keys()].find((entry) => entry.id === name)
    if (!session) throw new ProtocolError('Runtime.callFunctionOn', 'Cannot find context with specified id')
    return [session, (id as string).slice(split + 1)]
  }
  async evaluate(marked: number | string, expression: string): Promise<Remote> {
    const [client, contextId] = this.at(marked)
    return client.own(await run(client, 'Runtime.evaluate', { expression, contextId: Number(contextId), returnByValue: false, awaitPromise: false, userGesture: true }))
  }
  async call(marked: string, functionDeclaration: string, args: RemoteArg[], returnByValue: boolean): Promise<Remote> {
    const [client, objectId] = this.at(marked)
    if (client.guest || args.some((arg) => arg.objectId?.includes('|'))) {
      args = args.map((arg) => {
        if (!arg.objectId) return arg
        const [home, objectId] = this.at(arg.objectId)
        if (home !== client) throw new Error('JSHandles can be evaluated only in the context they were created!')
        return { objectId: objectId as string }
      })
    }
    return client.own(await run(client, 'Runtime.callFunctionOn', { objectId, functionDeclaration, arguments: args, returnByValue, awaitPromise: true, userGesture: true }))
  }
  release(marked: string) { try { const [client, objectId] = this.at(marked); client.post('Runtime.releaseObject', { objectId }) } catch { /* it went with its frame */ } }

  async navigate(frameId: string, url: string, referrer?: string) {
    await this.use()
    const { loaderId, errorText, isDownload } = await (this.frames.get(frameId) ?? this.client).send('Page.navigate', { url, frameId, referrer, referrerPolicy: 'unsafeUrl' })
    return { loaderId, error: isDownload ? 'Download is starting' : errorText }
  }
  async reload() { await this.client.send('Page.reload') }
  /** The page says it has moved a moment before the browser's list does, and a step from the old place would end one page off.
   * An error page never matches, so the wait has an end. */
  async history(delta: number) {
    const { frameTree: { frame } } = await this.client.send('Page.getFrameTree')
    let { currentIndex, entries } = await this.client.send('Page.getNavigationHistory')
    for (let wait = 1; wait < 64 && entries[currentIndex]?.url !== frame.url + (frame.urlFragment ?? ''); wait *= 2) {
      await new Promise((done) => setTimeout(done, wait))
      ;({ currentIndex, entries } = await this.client.send('Page.getNavigationHistory'))
    }
    const entry = entries[currentIndex + delta]
    if (!entry) return false
    await this.client.send('Page.navigateToHistoryEntry', { entryId: entry.id })
    return true
  }

  async emulate(next: Emulation, changed?: (keyof Emulation)[]) {
    const { client } = this
    this.emulation = next
    const touches = (...keys: (keyof Emulation)[]) => !changed || keys.some((key) => changed.includes(key))
    const jobs: Promise<any>[] = []
    if (touches('viewport', 'deviceScaleFactor', 'isMobile', 'screen') && next.viewport) {
      const { width, height } = next.viewport
      const landscape = width > height
      const screen = next.screen ?? next.viewport
      this.metrics = {
        mobile: Boolean(next.isMobile), width, height, screenWidth: screen.width, screenHeight: screen.height, deviceScaleFactor: next.deviceScaleFactor ?? 1,
        screenOrientation: next.isMobile ? (landscape ? { angle: 90, type: 'landscapePrimary' } : { angle: 0, type: 'portraitPrimary' }) : { angle: 0, type: 'landscapePrimary' },
        dontSetVisibleSize: false,
      }
      jobs.push(client.send('Emulation.setDeviceMetricsOverride', this.metrics), this.sizeWindow(width, height))
    }
    this.styled ||= Boolean(changed && touches('media', 'colorScheme', 'reducedMotion', 'forcedColors', 'contrast'))
    jobs.push(...this.documents.flatMap((session) => this.settings(session, changed)))
    if (touches('headers') && next.headers) jobs.push(...this.everyone.map((session) => session.send('Network.setExtraHTTPHeaders', { headers: next.headers })))
    if (touches('offline') && next.offline !== undefined) { const { offline } = next; jobs.push(...this.everyone.map((session) => session.send('Network.emulateNetworkConditions', conditions(offline)))) }
    if (changed?.includes('credentials')) jobs.push(this.setRouting(this.routing))
    await Promise.all(jobs)
  }
  /** Something asked for a look, so a borrowed tab no longer keeps its owner's. */
  private styled = false
  /** What each process has to be told, apart from the size, which belongs to the page. */
  private settings(client: Session, changed?: (keyof Emulation)[]) {
    const next = this.emulation
    const touches = (...keys: (keyof Emulation)[]) => !changed || keys.some((key) => changed.includes(key))
    const jobs: Promise<any>[] = []
    if (touches('hasTouch') && next.hasTouch) jobs.push(client.send('Emulation.setTouchEmulationEnabled', { enabled: true }))
    if (touches('userAgent', 'locale') && (next.userAgent || next.locale)) jobs.push(client.send('Emulation.setUserAgentOverride', { userAgent: next.userAgent ?? '', acceptLanguage: next.locale, userAgentMetadata: next.userAgent ? metadata(next.userAgent, next.isMobile) : undefined }))
    if (touches('locale') && next.locale) jobs.push(client.send('Emulation.setLocaleOverride', { locale: next.locale }).catch(() => {}))
    if (touches('timezoneId') && next.timezoneId) jobs.push(client.send('Emulation.setTimezoneOverride', { timezoneId: next.timezoneId }).catch((error) => { if (!/already in effect/.test(error.message)) throw error }))
    if (touches('javaScriptEnabled') && next.javaScriptEnabled === false) jobs.push(client.send('Emulation.setScriptExecutionDisabled', { value: true }), client.send('Page.addScriptToEvaluateOnNewDocument', { source: '', worldName: ownWorld, runImmediately: true }))
    if (touches('bypassCSP') && next.bypassCSP) jobs.push(client.send('Page.setBypassCSP', { enabled: true }))
    if (touches('ignoreHTTPSErrors') && next.ignoreHTTPSErrors) jobs.push(client.send('Security.setIgnoreCertificateErrors', { ignore: true }))
    // Before anything asks for it, a borrowed tab keeps the look its owner chose.
    if (this.styled || !this.context.borrowed ? touches('media', 'colorScheme', 'reducedMotion', 'forcedColors', 'contrast') : false) {
      jobs.push(client.send('Emulation.setEmulatedMedia', {
        media: next.media ?? '',
        features: [
          { name: 'prefers-color-scheme', value: next.colorScheme === null ? '' : next.colorScheme ?? 'light' },
          { name: 'prefers-reduced-motion', value: next.reducedMotion ?? '' },
          { name: 'forced-colors', value: next.forcedColors ?? '' },
          { name: 'prefers-contrast', value: next.contrast ?? '' },
        ],
      }))
    }
    return jobs
  }

  /** An HTML drag leaves the page in Chromium: the browser takes the pointer over and hands the
   *  data back as an event. From then on moves and the release are drag events. */
  private dragging?: unknown
  private window?: Promise<Json>
  /** The window follows the viewport, or the page reads an `outerWidth` of 800 at every size. */
  private async sizeWindow(width: number, height: number) {
    if (this.context.borrowed) return
    const first = !this.window
    this.window ??= this.client.send('Browser.getWindowForTarget')
    const { headed, whole } = this.browser
    const [across, down] = headed ? ({ win32: [16, 88], darwin: [2, 80] } as Record<string, [number, number]>)[process.platform] ?? [8, 85] : whole && process.platform === 'linux' ? [0, 87] : [0, 0]
    const size = { width: width + across, height: height + down }
    // A page that shares its window, such as one tab of several, may refuse.
    await this.window.then(async ({ windowId, bounds }) => {
      // The next test's tab opens in the window of the one before, which has its size.
      if (first && bounds.width === size.width && bounds.height === size.height) return
      await this.client.send('Browser.setWindowBounds', { windowId, bounds: size })
    }).catch(() => {})
  }
  private dragEntered = false
  private dragWatch = false
  async mouse(type: 'move' | 'down' | 'up', x: number, y: number, button: MouseButton | 'none', buttons: number, modifiers: number, clickCount: number) {
    if (this.dragging && type !== 'down') {
      const send = (type: string) => this.client.send('Input.dispatchDragEvent', { type, x, y, data: this.dragging, modifiers })
      // The drag may have been announced after the move that began it was answered.
      if (!this.dragEntered) { this.dragEntered = true; await send('dragEnter') }
      if (type === 'move') { await send('dragOver'); return }
      await send('dragOver')
      await send('drop')
      this.dragging = undefined
      this.dragEntered = false
      await this.client.send('Input.setInterceptDrags', { enabled: false })
      this.dragWatch = false
      return
    }
    if (type === 'move' && buttons & 1 && !this.dragWatch) { this.dragWatch = true; await this.client.send('Input.setInterceptDrags', { enabled: true }) }
    if (type === 'up' && this.dragWatch) { this.dragWatch = false; void this.client.send('Input.setInterceptDrags', { enabled: false }).catch(() => {}) }
    const taken = type === 'move' && buttons & 1 ? new Promise<void>((resolve) => { this.dragStarted = (data) => { this.dragging = data; resolve() } }) : undefined
    const sent = this.client.send('Input.dispatchMouseEvent', { type: type === 'move' ? 'mouseMoved' : type === 'down' ? 'mousePressed' : 'mouseReleased', x, y, button, buttons, modifiers, clickCount, force: type === 'move' ? (buttons ? 0.5 : 0) : 0.5 })
    // Chromium never answers a move that began a drag, so the drag itself is the answer.
    await (taken ? Promise.race([sent, taken]) : sent)
    if (this.dragging && !this.dragEntered) { this.dragEntered = true; await this.client.send('Input.dispatchDragEvent', { type: 'dragEnter', x, y, data: this.dragging, modifiers }) }
  }
  private dragStarted?: (data: unknown) => void
  async wheel(x: number, y: number, deltaX: number, deltaY: number, modifiers: number) {
    await this.client.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, modifiers, deltaX, deltaY })
  }
  async tap(x: number, y: number, modifiers: number) {
    await Promise.all([
      this.client.send('Input.dispatchTouchEvent', { type: 'touchStart', modifiers, touchPoints: [{ x, y }] }),
      this.client.send('Input.dispatchTouchEvent', { type: 'touchEnd', modifiers, touchPoints: [] }),
    ])
  }
  async key({ type, key, code, keyCode, location, text, modifiers, repeat }: KeyStroke) {
    await this.client.send('Input.dispatchKeyEvent', type === 'up'
      ? { type: 'keyUp', modifiers, key, windowsVirtualKeyCode: keyCode, code, location }
      : { type: text ? 'keyDown' : 'rawKeyDown', modifiers, windowsVirtualKeyCode: keyCode, code, key, text, unmodifiedText: text, autoRepeat: repeat, location, isKeypad: location === 3, commands: macCommands(code, modifiers).filter((name) => !name.startsWith('insert')) })
  }
  async insertText(text: string) { await this.client.send('Input.insertText', { text }) }

  async screenshot({ rect, type, quality, wholePage, transparent, cssScale, compact }: ShotOptions) {
    if (transparent) await this.client.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
    const scale = cssScale ? 1 / (this.emulation.deviceScaleFactor ?? 1) : 1
    // Speed over size: the same pixels in about a third of the encoding time.
    const { data } = await this.client.send('Page.captureScreenshot', { format: type, quality, clip: { ...rect, scale }, captureBeyondViewport: wholePage, optimizeForSpeed: !compact })
    if (transparent) await this.client.send('Emulation.setDefaultBackgroundColorOverride')
    return Buffer.from(data, 'base64')
  }
  async startScreencast({ width, height }: Size, quality: number) { await this.client.send('Page.startScreencast', { format: 'jpeg', quality, maxWidth: width, maxHeight: height }) }
  async stopScreencast() { await this.client.send('Page.stopScreencast') }

  // The cache on disk sits behind interception, so a route sees a request whether or not the answer is
  // on disk. The page's own memory sits in front of it: a script or a picture found there is never
  // asked for. So while routes are on, whatever they could want to see again is told not to stay in memory.
  readonly sorts = true
  private rules: RouteRules = { patterns: ['*'], alone: false }
  /** A redirect ends at an address the routes may not cover, and what came from there stays in memory. */
  private moved = false
  private get forgets() { return this.routing && this.rules.alone && !this.moved }
  async setRouting(on: boolean, rules = this.rules) {
    this.routing = on
    this.rules = rules
    if (!this.started) return
    await Promise.all([
      this.intercept(this.client), ...this.forget(this.client),
      // A worker or a frame may end while it is being told.
      ...[...this.crew.keys(), ...this.rooms.keys()].map((session) => this.intercept(session).catch(() => {})),
      ...[...this.rooms.keys()].flatMap((session) => this.forget(session)).map((job) => job.catch(() => {})),
    ])
  }
  /** Turning the cache off for a moment also empties the memory of what came before the route. */
  private forget(client: Session) {
    return [
      ...(this.routing ? [client.send('Network.setCacheDisabled', { cacheDisabled: true })] : []),
      ...(!this.routing || this.forgets ? [client.send('Network.setCacheDisabled', { cacheDisabled: false })] : []),
    ]
  }
  private intercept(client: Session) {
    if (!this.routing && !this.logins) return client.send('Fetch.disable')
    return client.send('Fetch.enable', { handleAuthRequests: this.logins, patterns: (this.logins ? ['*'] : this.rules.patterns).map((urlPattern) => ({ urlPattern, requestStage: 'Request' })) })
  }
  /** What the server really said about caching, for answers we changed on the way to the page. */
  private readonly said = new Map<string, string | undefined>()
  private keepOut(networkId: string | undefined, headers: { name: string; value: string }[]) {
    if (networkId) this.said.set(networkId, headers.find(({ name }) => /^cache-control$/i.test(name))?.value)
    return [...headers.filter(({ name }) => !/^cache-control$/i.test(name)), { name: 'cache-control', value: 'no-store' }]
  }
  /** The answer to a request a route let through. */
  private answered(client: Session, { requestId, networkId, responseStatusCode: status, responseStatusText, responseHeaders = [] }: Json) {
    if (status === undefined || (status >= 300 && status < 400 && status !== 304)) {
      if (status !== undefined && !this.moved) { this.moved = true; for (const session of this.documents) session.post('Network.setCacheDisabled', { cacheDisabled: true }) }
      return client.post('Fetch.continueRequest', { requestId })
    }
    client.post('Fetch.continueResponse', { requestId, responseCode: status, ...(responseStatusText && { responsePhrase: responseStatusText }), responseHeaders: this.keepOut(networkId, responseHeaders) })
  }
  async fulfill({ id, requestId, resourceType, from }: Paused, { status, headers, body }: FulfillInfo) {
    if (this.forgets && remembered.has(resourceType)) headers = this.keepOut(requestId, headers)
    await (from as Session).send('Fetch.fulfillRequest', { requestId: id, responseCode: status, responseHeaders: headers, body: body.toString('base64') }).catch(released)
  }
  async proceed({ id, resourceType, from, method: asked, headers: sent }: Paused, { url, method, headers, postData }: ContinueInfo) {
    // The cache is on, and a request that a test lets through still goes to the server. These two are what the
    // browser itself sends when its cache is off, and with them the cache doesn't answer.
    if (this.forgets && (method ?? asked) === 'GET') headers = { 'cache-control': 'no-cache', pragma: 'no-cache', ...(headers ?? sent) }
    await (from as Session).send('Fetch.continueRequest', { requestId: id, ...(this.forgets && remembered.has(resourceType) && { interceptResponse: true }), url, method, headers: headers && Object.entries(headers).map(([name, value]) => ({ name, value: String(value) })), postData: postData?.toString('base64') }).catch(released)
  }
  async abort({ id, from }: Paused, reason: string) { await (from as Session).send('Fetch.failRequest', { requestId: id, errorReason: abortReasons[reason] ?? 'Failed' }).catch(released) }
  async body(requestId: string) {
    const { body, base64Encoded } = await (this.askedBy.get(requestId) ?? this.client).send('Network.getResponseBody', { requestId })
    return Buffer.from(body, base64Encoded ? 'base64' : 'utf8')
  }

  private addScripts(client: Session, sources: string[]) {
    const added = sources.map(async (source) => (await client.send('Page.addScriptToEvaluateOnNewDocument', { source })).identifier as string)
    const known = this.scriptIds.get(client)
    if (known) known.push(...added)
    else this.scriptIds.set(client, added)
    return added
  }
  async setInitScripts(sources: string[]) {
    const before = this.scripts
    this.scripts = [...sources]
    if (!this.started) return
    // Scripts run in the order they were added, so everything after the first change is added again.
    let same = 0
    while (same < before.length && before[same] === sources[same]) same++
    await Promise.all(this.documents.map(async (client) => {
      const stale = this.scriptIds.get(client)?.splice(same) ?? []
      const work = Promise.all([...stale.map(async (id) => client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: await id })), ...this.addScripts(client, sources.slice(same))])
      await (client.guest ? work.catch(() => {}) : work)
    }))
  }
  /** The browser takes a binding once it reports contexts, so an earlier one waits for that. */
  private readonly bindings: string[] = []
  /** The page, its frames elsewhere and its workers. */
  private get everyone() { return [...this.documents, ...this.crew.keys()] }
  /** Requests that came from a worker, whose answers are read there. */
  private readonly askedBy = new Map<string, Session>()
  async addBinding(name: string) { this.bindings.push(name); if (this.started) await Promise.all(this.documents.map((client) => client.send('Runtime.addBinding', { name }))) }
  private chooser = false
  async setFileChooser(on: boolean) { this.chooser = on; await Promise.all(this.documents.map((client) => client.send('Page.setInterceptFileChooserDialog', { enabled: on }))) }
  async contentFrameId(marked: string) {
    const [client, objectId] = this.at(marked)
    const { node } = await client.send('DOM.describeNode', { objectId })
    return node.frameId as string | undefined
  }
  async setFiles(marked: string, files: string[]) { const [client, objectId] = this.at(marked); await client.send('DOM.setFileInputFiles', { objectId, files }) }
  async adoptNode(marked: number | string, backendNodeId: number) { const [client, contextId] = this.at(marked); return client.own((await client.send('DOM.resolveNode', { backendNodeId, executionContextId: Number(contextId) })).object) }
  async collectGarbage() { await this.client.send('HeapProfiler.collectGarbage') }
  async pdf(options: Json) {
    const { stream } = await this.client.send('Page.printToPDF', { transferMode: 'ReturnAsStream', ...options })
    const parts: Buffer[] = []
    for (;;) {
      const { data, base64Encoded, eof } = await this.client.send('IO.read', { handle: stream })
      parts.push(Buffer.from(data, base64Encoded ? 'base64' : 'utf8'))
      if (eof) break
    }
    this.client.post('IO.close', { handle: stream })
    return Buffer.concat(parts)
  }
  async bringToFront() { await this.client.send('Page.bringToFront') }
  async session() {
    return this.browser.raw((await this.browser.send('Target.attachToTarget', { targetId: this.targetId, flatten: true })).sessionId)
  }
  /** Ends the page's scripts, the ones for its goodbye included, and leaves an empty document. A closing tab gets
   *  its scripts back for a moment, and a timer that runs then would still write to the site's storage. */
  async halt() {
    await Promise.all(this.documents.map((client) => Promise.all([client.send('Emulation.setScriptExecutionDisabled', { value: true }), client.send('Runtime.evaluate', { expression: '0' })])))
    let empty = false
    const done = new Promise<void>((resolve) => {
      this.client.on('Page.frameNavigated', ({ frame }) => { if (!frame.parentId && frame.url === 'about:blank') empty = true })
      this.client.on('Page.frameStoppedLoading', ({ frameId }) => { if (empty && frameId === this.targetId) resolve() })
    })
    const { errorText } = await this.client.send('Page.navigate', { url: 'about:blank' })
    if (errorText) throw new Error(errorText)
    await done
  }
  async close(runBeforeUnload: boolean) {
    if (runBeforeUnload) await this.client.send('Page.close')
    else await this.browser.send('Target.closeTarget', { targetId: this.targetId }).catch(() => {})
  }
}

export const lower = (headers: Json = {}) => {
  const out: Record<string, string> = {}
  for (const name in headers) out[name.toLowerCase()] = String(headers[name])
  return out
}
const headerList = (headers: Json) => Object.entries(headers).flatMap(([name, value]) => String(value).split('\n').map((part) => ({ name, value: part })))
const timingOf = (timing: Json) => ({ domainLookupStart: timing.dnsStart, domainLookupEnd: timing.dnsEnd, connectStart: timing.connectStart, secureConnectionStart: timing.sslStart, connectEnd: timing.connectEnd, requestStart: timing.sendStart, responseStart: timing.receiveHeadersEnd })
const socketPayload = (response: Json) => (response.opcode === 2 ? Buffer.from(response.payloadData, 'base64') : (response.payloadData as string))

/** Text of a console argument, close to what the browser's own console prints. */
export function preview(arg: Json): string {
  if (arg.type === 'undefined') return 'undefined'
  if (arg.unserializableValue) return arg.unserializableValue
  if ('value' in arg && arg.type !== 'object') return String(arg.value)
  if (arg.subtype === 'null') return 'null'
  if (arg.preview?.properties && !arg.preview.overflow && arg.subtype !== 'error') {
    const items = arg.preview.properties.map((item: Json) => (arg.subtype === 'array' ? item.value : `${item.name}: ${item.value}`))
    return arg.subtype === 'array' ? `[${items.join(', ')}]` : `{${items.join(', ')}}`
  }
  return arg.description ?? arg.type
}

function toError(details: Json) {
  const description: string = details.exception?.description ?? (details.exception && 'value' in details.exception ? String(details.exception.value) : details.text)
  const [first] = description.replace(/^Uncaught (\(in promise\) )?/, '').split('\n')
  const match = /^([A-Z]\w*(?:Error|Exception)?): ([\s\S]*)$/.exec(description.replace(/^Uncaught (\(in promise\) )?/, '').split('\n    at ')[0]!)
  return { name: match?.[1] ?? 'Error', message: match?.[2] ?? first!, stack: description }
}
function asThrown(details: Json) {
  const { name, message, stack } = toError(details)
  const error = new Error(message)
  error.name = name
  error.stack = stack
  return error
}

function metadata(userAgent: string, mobile?: boolean) {
  const version = /Chrome\/(\d+)/.exec(userAgent)?.[1]
  if (!version) return
  const android = /Android ([\d.]+)(?:; ([^);]+))?/.exec(userAgent)
  const platform = android ? 'Android' : /Mac OS X/.test(userAgent) ? 'macOS' : /Windows/.test(userAgent) ? 'Windows' : 'Linux'
  const brands = [{ brand: 'Not=A?Brand', version: '99' }, { brand: 'Chromium', version }]
  return { brands, fullVersionList: brands, fullVersion: version, platform, platformVersion: android?.[1] ?? '', architecture: android ? '' : 'x86', model: android?.[2] ?? '', mobile: Boolean(mobile) }
}
/** Turning interception off lets every held request go, so an answer that arrives later has nothing to do. */
const released = (error: Error) => { if (!/Fetch domain is not enabled|Invalid InterceptionId/.test(error.message)) throw error }
