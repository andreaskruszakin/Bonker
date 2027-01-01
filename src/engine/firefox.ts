// Firefox over Juggler, the protocol inside Playwright's Firefox builds.
import { Hub, ProtocolError, type Json, type Pipe } from './pipe.ts'
import { preview } from './chromium.ts'
import { Line } from './webkit.ts'
import type { LaunchOptions } from './launch.ts'
import { ownWorld } from './driver.ts'
import type {
  BrowserDriver, ConsoleInfo, ContextDriver, ContextDriverOptions, ContextHost, ContinueInfo, Cookie, Emulation, FulfillInfo, Header, KeyStroke, MouseButton,
  PageDriver, PageHost, Paused, Remote, RemoteArg, ResponseTiming, ShotOptions, Size, WorkerDriver,
} from './driver.ts'

/** Firefox keeps a moved pointer to itself until the next frame, so every click and hover waited for one. */
const prefs = { 'dom.events.coalesce.mousemove': false }

export class FirefoxBrowser implements BrowserDriver {
  version = ''
  onclose = () => {}
  private readonly contexts = new Map<string, FirefoxContext>()
  private readonly pages = new Map<string, FirefoxPage>()
  private readonly sessions = new Map<string, FirefoxPage>()
  private readonly downloads = new Map<string, FirefoxContext>()

  constructor(readonly pipe: Pipe) {
    pipe.onclose = () => this.onclose()
    pipe.onmessage = ({ sessionId, method, params }) => {
      if (sessionId) this.sessions.get(sessionId)?.events.emit(method, params)
      else if (method === 'Browser.attachedToTarget') this.attached(params.sessionId, params.targetInfo)
      else if (method === 'Browser.detachedFromTarget') this.detached(params.sessionId, params.targetId)
      else if (method === 'Browser.downloadCreated') this.downloadCreated(params)
      else if (method === 'Browser.downloadFinished') this.downloads.get(params.uuid)?.host.downloadFinished(params.uuid, params.canceled ? 'canceled' : params.error || undefined)
    }
  }
  static async open(pipe: Pipe, { proxy, firefoxUserPrefs = {} }: LaunchOptions = {}) {
    const browser = new FirefoxBrowser(pipe)
    const [, info] = await Promise.all([
      pipe.send('Browser.enable', { attachToDefaultContext: false, userPrefs: Object.entries({ ...prefs, ...firefoxUserPrefs }).map(([name, value]) => ({ name, value })) }),
      pipe.send('Browser.getInfo'),
      proxy && pipe.send('Browser.setBrowserProxy', proxyOptions(proxy)),
    ])
    browser.version = info.version.slice(info.version.indexOf('/') + 1)
    return browser
  }
  page(targetId: string) { return this.pages.get(targetId) }

  private attached(sessionId: string, { targetId, browserContextId, openerId }: Json) {
    const context = this.contexts.get(browserContextId)
    if (!context) return
    const { heir } = context
    context.heir = undefined
    const page = new FirefoxPage(this, context, sessionId, targetId, heir ? undefined : openerId)
    this.pages.set(targetId, page)
    this.sessions.set(sessionId, page)
    page.host = context.host.pageCreated(page)
    heir?.(page)
  }
  private detached(sessionId: string, targetId: string) {
    const page = this.pages.get(targetId)
    this.pages.delete(targetId)
    this.sessions.delete(sessionId)
    this.pipe.abandon(sessionId)
    page?.destroyed()
  }
  /** Closes a page without waiting for it to say so. */
  drop(page: FirefoxPage) { void page.close(false); this.detached(page.sessionId, page.id) }
  private downloadCreated({ uuid, pageTargetId, frameId, url, suggestedFileName }: Json) {
    const page = this.pages.get(pageTargetId)
    if (!page) return
    this.downloads.set(uuid, page.context)
    page.becameDownload(frameId)
    // A window that opens only to download never becomes a page. Its opener asked for the file.
    const owner = page.started ? page : this.pages.get(page.openerId ?? '') ?? page
    page.context.host.downloadStarted({ pageDriver: owner, id: uuid, url, name: suggestedFileName })
  }

  async newContext(options: ContextDriverOptions) {
    const { browserContextId } = await this.pipe.send('Browser.createBrowserContext', { removeOnDetach: true })
    const context = new FirefoxContext(this, browserContextId, options)
    this.contexts.set(browserContextId, context)
    await context.setUp()
    return context
  }
  /** Tabs that open in its browser context from now on are its own. Gives the last page of the owner before. */
  adopt(context: FirefoxContext) {
    this.contexts.set(context.id, context)
    return [...this.pages.values()].find((page) => page.context.id === context.id)
  }
  forget(id: string) { this.contexts.delete(id) }
  async close() { await this.pipe.kill() }
  kill() { void this.pipe.kill() }
}

function proxyOptions({ server, bypass, username, password }: NonNullable<LaunchOptions['proxy']>) {
  const url = new URL(server.includes('://') ? server : `http://${server}`)
  const type = ({ 'socks5:': 'socks', 'socks4:': 'socks4', 'https:': 'https' } as Record<string, string>)[url.protocol] ?? 'http'
  return { type, host: url.hostname, port: Number(url.port) || (type === 'https' ? 443 : 80), bypass: bypass?.split(',').map((domain) => domain.trim()) ?? [], username, password }
}

const permissionNames: Record<string, string[]> = {
  geolocation: ['geo'], notifications: ['desktop-notification'], push: ['push'], 'persistent-storage': ['persistent-storage'], 'screen-wake-lock': ['screen-wake-lock'],
  'local-network-access': ['local-network', 'loopback-network'],
}

class FirefoxContext implements ContextDriver {
  host!: ContextHost
  /** Scripts every page of the context runs, which the browser itself hands to new pages. */
  scripts: string[] = []
  private bound = false
  private routing = false
  private headers?: Record<string, string>
  readonly clearsByPage = true
  /** The last page of the owner before, until it has opened our first. */
  private before?: FirefoxPage
  /** Takes the tab that opens next, which the page before opens for us. */
  heir?: (page: FirefoxPage) => void
  constructor(readonly browser: FirefoxBrowser, readonly id: string, readonly options: ContextDriverOptions) {}
  send(method: string, params: Json = {}) { return this.browser.pipe.send(`Browser.${method}`, { ...params, browserContextId: this.id }) }

  /** Settings live on the context, so a popup has them before its first document. */
  async setUp() {
    const { emulation, proxy, login } = this.options
    const { viewport, screen, deviceScaleFactor, isMobile, hasTouch, userAgent, bypassCSP, ignoreHTTPSErrors, javaScriptEnabled, locale, timezoneId, headers, credentials, offline } = emulation
    const { colorScheme, reducedMotion, forcedColors, contrast } = emulation
    const jobs = [this.setDownloads()]
    if (viewport) jobs.push(this.send('setDefaultViewport', { viewport: { viewportSize: viewport, screenSize: screen ?? viewport, deviceScaleFactor: deviceScaleFactor ?? 1, isMobile: Boolean(isMobile) } }))
    if (hasTouch) jobs.push(this.send('setTouchOverride', { hasTouch: true }))
    if (userAgent) jobs.push(this.send('setUserAgentOverride', { userAgent }))
    if (bypassCSP) jobs.push(this.send('setBypassCSP', { bypassCSP: true }))
    if (ignoreHTTPSErrors) jobs.push(this.send('setIgnoreHTTPSErrors', { ignoreHTTPSErrors: true }))
    if (javaScriptEnabled === false) jobs.push(this.send('setJavaScriptDisabled', { javaScriptDisabled: true }), this.send('setInitScripts', { scripts: this.inWorld([]) }))
    if (locale) jobs.push(this.send('setLocaleOverride', { locale }))
    if (timezoneId) jobs.push(this.send('setTimezoneOverride', { timezoneId }))
    if (headers) { this.headers = headers; jobs.push(this.send('setExtraHTTPHeaders', { headers: headerList(headers) })) }
    if (credentials) jobs.push(this.setCredentials(credentials))
    if (offline) jobs.push(this.setOffline(true))
    if (proxy) jobs.push(this.send('setContextProxy', proxyOptions({ ...proxy, ...login })))
    if (colorScheme !== null) jobs.push(this.send('setColorScheme', { colorScheme: colorScheme ?? 'light' }))
    jobs.push(this.send('setReducedMotion', { reducedMotion: reducedMotion ?? 'no-preference' }), this.send('setForcedColors', { forcedColors: forcedColors ?? 'none' }), this.send('setContrast', { contrast: contrast ?? 'no-preference' }))
    await Promise.all(jobs)
  }
  private setDownloads() { return this.send('setDownloadOptions', { downloadOptions: { behavior: this.options.acceptDownloads ? 'saveToDisk' : 'cancel', downloadsDir: this.options.downloadsPath } }) }
  setCredentials(credentials: Emulation['credentials']) { return this.send('setHTTPCredentials', { credentials: credentials?.length ? credentials.map(({ username, password, origin }) => ({ username, password, origin })) : null }) }
  setOffline(offline: boolean) { return this.send('setOnlineOverride', { override: offline ? 'offline' : 'online' }) }

  get world() { return this.options.emulation.javaScriptEnabled === false ? ownWorld : '' }
  private inWorld(scripts: string[]) { return this.world ? [{ script: '', worldName: this.world }] : scripts.map((script) => ({ script })) }

  async preparePages({ scripts, binding, routing, headers }: { scripts: string[]; binding?: string; routing: boolean; headers?: Record<string, string> }) {
    const jobs: Promise<any>[] = []
    if (headers !== this.headers) { this.headers = headers; jobs.push(this.send('setExtraHTTPHeaders', { headers: headerList(headers ?? {}) })) }
    if (scripts.length !== this.scripts.length || scripts.some((source, index) => source !== this.scripts[index])) {
      this.scripts = [...scripts]
      jobs.push(this.send('setInitScripts', { scripts: this.inWorld(scripts) }))
    }
    if (binding && !this.bound) { this.bound = true; jobs.push(this.send('addBinding', { name: binding, script: '' })) }
    if (routing !== this.routing) {
      this.routing = routing
      jobs.push(this.send('setRequestInterception', { enabled: routing }), this.send('setCacheDisabled', { cacheDisabled: routing }))
    }
    await Promise.all(jobs)
  }
  async passOn(options: ContextDriverOptions) {
    const next = new FirefoxContext(this.browser, this.id, options)
    // The browser can't be asked what it holds, and it never gives up a binding.
    next.scripts = this.scripts
    next.bound = this.bound
    next.routing = this.routing
    next.headers = this.headers
    next.before = this.browser.adopt(next)
    await Promise.all([next.setDownloads(), next.setGeolocation()])
    return next
  }
  /** Firefox has one cache for all contexts. The others only lose time by that. */
  async sweep() { await Promise.all([this.clearCookies(), this.browser.pipe.send('Browser.clearCache')]) }
  /** A tab that a page opens is there in a third of the time, because a new one gets a window of its own. */
  private async inherit(before: FirefoxPage) {
    const opened = new Promise<FirefoxPage>((resolve) => { this.heir = resolve })
    await before.open()
    return opened
  }
  async newPage() {
    const { before } = this
    this.before = undefined
    const page = before ? await this.inherit(before) : this.browser.page((await this.send('newPage')).targetId)!
    try { await page.ready; return page } catch (error) { if (page.crashed) this.browser.drop(page); throw error }
  }
  async cookies() {
    const { cookies } = await this.send('getCookies')
    return cookies.map(({ name, value, domain, path, expires, httpOnly, secure, sameSite }: Json): Cookie => ({ name, value, domain, path, expires, httpOnly, secure, sameSite }))
  }
  async setCookies(cookies: Cookie[]) {
    await this.send('setCookies', { cookies: cookies.map(({ name, value, domain, path, expires, httpOnly, secure, sameSite }) => ({ name, value, domain, path, expires: expires === -1 ? undefined : expires, httpOnly, secure, sameSite })) })
  }
  async clearCookies() { await this.send('clearCookies') }
  async grantPermissions(origin: string | undefined, permissions: string[]) {
    const mapped = permissions.flatMap((name) => {
      if (!permissionNames[name]) throw new Error(`Unknown permission: ${name}`)
      return permissionNames[name]
    })
    await this.send('grantPermissions', { origin: origin ?? '*', permissions: mapped })
  }
  async clearPermissions() { await this.send('resetPermissions') }
  async setGeolocation(position?: { latitude: number; longitude: number; accuracy?: number }) { await this.send('setGeolocationOverride', { geolocation: position ? { accuracy: 0, ...position } : null }) }
  async cancelDownload(uuid: string) { await this.browser.pipe.send('Browser.cancelDownload', { uuid }) }
  async close() {
    this.browser.forget(this.id)
    await this.send('removeBrowserContext').catch(() => {})
  }
}

/** One document's or worker's JavaScript world. Juggler counts its ids again in every process, so `serial` tells them apart. */
type Realm = { id: string; serial: number; frameId: string }
let realms = 0

const params = {
  evaluate: (expression: string) => ({ expression, returnByValue: false }),
  // Juggler calls plain functions, so the object that is `this` goes in as the first argument. Its name must not hide one of the page's.
  call: (objectId: string, declaration: string, args: RemoteArg[], returnByValue: boolean) => ({
    functionDeclaration: `(__bonkerThis, ...__bonkerRest) => (${declaration}).apply(__bonkerThis, __bonkerRest)`, returnByValue,
    args: [{ objectId: idOf(objectId) }, ...args.map((arg) => (arg.objectId ? { objectId: idOf(arg.objectId) } : { value: arg.value }))],
  }),
}
/** Object ids carry their world's serial in front. */
const idOf = (objectId: string) => objectId.slice(objectId.indexOf('|') + 1)

async function answerOf(realm: Realm, sent: Promise<any>): Promise<Remote> {
  const { result, exceptionDetails } = await sent.catch((error: Error) => {
    if (error.message.includes('not serializable')) throw new Error('Object is not serializable')
    if (error.message.includes(gone)) throw error
    // What is left are the ways to say that the document went away while it was working.
    throw new Error(destroyed)
  })
  if (exceptionDetails) throw asThrown(exceptionDetails)
  return toRemote(realm, result)
}
const said = (realm: Realm | undefined, { args, type, location }: Json): ConsoleInfo => {
  const remotes = realm ? args.map((arg: Json) => toRemote(realm, arg)) : []
  return { type: type === 'warn' ? 'warning' : type, args: remotes, text: remotes.map(preview).join(' '), location: { url: location.url ?? '', lineNumber: location.lineNumber, columnNumber: location.columnNumber } }
}

class FirefoxWorker implements WorkerDriver {
  readonly ready: Promise<void>
  private readonly world: Promise<Realm>
  constructor(readonly client: Line, readonly url: string, readonly frameId: string, heard: (message: ConsoleInfo) => void) {
    let realm: Realm | undefined
    this.world = new Promise((resolve) => {
      client.on('Runtime.executionContextCreated', ({ executionContextId }) => resolve(realm = { id: executionContextId, serial: ++realms, frameId }))
    })
    this.ready = this.world.then(() => {})
    client.on('Runtime.console', (event) => heard({ ...said(realm, event), worker: this }))
  }
  private async run(method: string, params: Json) {
    const realm = await this.world
    return answerOf(realm, this.client.send(method, { ...params, executionContextId: realm.id }))
  }
  evaluate(expression: string) { return this.run('Runtime.evaluate', params.evaluate(expression)) }
  /** A promise that a debugger call settles in a worker is only noticed once the worker wakes up by itself,
   *  five seconds later. A timer wakes it at once. */
  call(objectId: string, declaration: string, args: RemoteArg[], byValue: boolean) {
    return this.run('Runtime.callFunction', params.call(objectId, `function(...given) { setTimeout(() => {}); return (${declaration}).apply(this, given) }`, args, byValue))
  }
  release(objectId: string) { void this.world.then((realm) => this.client.post('Runtime.disposeObject', { executionContextId: realm.id, objectId: idOf(objectId) })) }
}

class FirefoxPage implements PageDriver {
  host!: PageHost
  readonly ready: Promise<void>
  /** The page is past its first document, so it counts as one. */
  started = false
  crashed = false
  readonly events = new Hub()
  private settle!: { resolve: () => void; reject: (error: Error) => void }
  private mainFrameId = ''
  /** Navigations on their way in each frame, oldest first. */
  private readonly leaving = new Map<string, string[]>()
  /** The navigation behind each frame's last document request. */
  private readonly asked = new Map<string, string>()
  /** The requests that a navigation made, and per frame the navigation that has its answer but is not reported as
   *  committed yet. The browser process reports requests and the page's process reports the commit, so the first
   *  requests of a page can be here before the page is. */
  private readonly documents = new Map<string, { frameId: string; navigationId: string }>()
  private readonly answered = new Map<string, string>()
  private readonly downloaded = new Set<string>()
  private readonly errorPages = new Map<string, () => void>()
  private readonly realms = new Map<string, Realm>()
  private readonly bySerial = new Map<string, Realm>()
  private readonly urls = new Map<string, string>()
  private readonly icons = new Set<string>()
  private readonly crew = new Map<string, FirefoxWorker>()
  private scripts: string[] = []
  private clockOffset?: number

  constructor(readonly browser: FirefoxBrowser, readonly context: FirefoxContext, readonly sessionId: string, readonly id: string, readonly openerId?: string) {
    this.ready = new Promise((resolve, reject) => { this.settle = { resolve, reject } })
    this.ready.catch(() => {})
    this.listen()
  }
  private send(method: string, params: Json = {}): Promise<any> { return this.browser.pipe.send(method, params, { sessionId: this.sessionId }, this.sessionId) }
  private post(method: string, params: Json = {}) { this.send(method, params).catch(() => {}) }

  private listen() {
    const on = (name: string, handler: (event: Json) => void) => this.events.on(name, handler)
    let loaded = false
    const begin = () => { if (this.started && (loaded || this.openerId)) this.settle.resolve() }
    on('Page.ready', () => { this.started = true; begin() })
    on('Page.frameAttached', ({ frameId, parentFrameId }) => {
      const first = !parentFrameId && !this.mainFrameId
      if (!parentFrameId) this.mainFrameId = frameId
      this.host.frameAttached(frameId, parentFrameId)
      if (first) this.host.frameNavigated({ id: frameId, url: 'about:blank' }, true)
    })
    on('Page.frameDetached', ({ frameId }) => { this.leaving.delete(frameId); this.asked.delete(frameId); this.answered.delete(frameId); this.errorPages.get(frameId)?.(); this.host.frameDetached(frameId) })
    on('Page.navigationStarted', ({ frameId, navigationId }) => {
      if (this.downloaded.delete(navigationId)) return
      this.leaving.set(frameId, [...this.leaving.get(frameId) ?? [], navigationId])
      // An error page replaces nothing: the goto it belongs to has already failed.
      if (!this.errorPages.has(frameId)) this.host.navigationStarted(frameId, navigationId)
    })
    on('Page.navigationCommitted', ({ frameId, navigationId, url, name }) => {
      this.answered.delete(frameId)
      this.host.frameNavigated({ id: frameId, url, name, loaderId: navigationId || undefined }, !navigationId && url === 'about:blank')
      // A blocked port gets an error page under a new id, and nothing more is heard about the first one.
      const left = this.leaving.get(frameId) ?? []
      const at = left.indexOf(navigationId)
      this.leaving.set(frameId, left.slice(at + 1))
      this.errorPages.get(frameId)?.()
      // Firefox says so late, or not at all, when the page that made a worker is gone.
      for (const [id, worker] of this.crew) if (worker.frameId === frameId) this.workerGone(id)
      for (const older of left.slice(0, Math.max(0, at))) this.host.navigationFailed(frameId, older, 'Navigation is interrupted by another navigation')
    })
    on('Page.navigationAborted', ({ frameId, navigationId, errorText }) => {
      this.leaving.set(frameId, (this.leaving.get(frameId) ?? []).filter((id) => id !== navigationId))
      const report = () => this.host.navigationFailed(frameId, navigationId, errorText)
      if (/^NS_(BINDING_ABORTED|ERROR_ABORT|ERROR_FAILURE)$/.test(errorText)) return report()
      // Firefox now puts an error page there, which would cut off a goto that follows too soon.
      const timer = setTimeout(() => this.errorPages.get(frameId)?.(), 1000)
      this.errorPages.set(frameId, () => { clearTimeout(timer); this.errorPages.delete(frameId); report() })
    })
    on('Page.sameDocumentNavigation', ({ frameId, url }) => this.host.frameMovedWithin(frameId, url))
    on('Page.eventFired', ({ frameId, name }) => {
      this.host.frameLifecycle(frameId, name === 'load' ? 'load' : 'domcontentloaded')
      if (name === 'load' && frameId === this.mainFrameId) { loaded = true; begin() }
    })
    on('Runtime.executionContextCreated', ({ executionContextId, auxData }) => {
      if ((auxData.name ?? '') !== this.context.world) return
      const realm: Realm = { id: executionContextId, serial: ++realms, frameId: auxData.frameId }
      this.realms.set(executionContextId, realm)
      this.bySerial.set(String(realm.serial), realm)
      this.host.contextCreated(realm.frameId, realm, this)
    })
    const drop = (realm: Realm | undefined) => {
      if (!realm) return
      this.realms.delete(realm.id)
      this.bySerial.delete(String(realm.serial))
      this.host.contextDestroyed(realm, this)
    }
    on('Runtime.executionContextDestroyed', ({ executionContextId }) => drop(this.realms.get(executionContextId)))
    on('Runtime.executionContextsCleared', () => { for (const realm of [...this.realms.values()]) drop(realm) })
    on('Runtime.console', (event) => {
      const realm = this.realms.get(event.executionContextId)
      this.host.consoleMessage({ ...said(realm, event), contextId: realm })
    })
    on('Page.workerCreated', ({ workerId, frameId, url }) => {
      const line = new Line(workerId, (message) => this.send('Page.sendMessageToWorker', { frameId, workerId, message }))
      const worker = new FirefoxWorker(line, url, frameId, (message) => this.host.consoleMessage(message))
      this.crew.set(workerId, worker)
      this.host.workerStarted(worker)
    })
    on('Page.workerDestroyed', ({ workerId }) => this.workerGone(workerId))
    on('Page.dispatchMessageFromWorker', ({ workerId, message }) => this.crew.get(workerId)?.client.receive(message))
    on('Page.uncaughtError', ({ message, stack }) => {
      const match = /^(?:uncaught exception: )?([A-Za-z]\w*(?:Error|Exception)?): ([\s\S]*)$/.exec(message)
      this.host.pageError({ name: match?.[1] ?? 'Error', message: match?.[2] ?? message.replace(/^uncaught exception: /, ''), stack: `${message}\n${stackLines(stack)}` })
    })
    on('Page.dialogOpened', ({ dialogId, type, message, defaultValue }) => this.host.dialogOpened({
      type, message, defaultValue: defaultValue ?? '', answer: async (accept, promptText) => { await this.send('Page.handleDialog', { dialogId, accept, promptText }) },
    }))
    on('Page.bindingCalled', ({ executionContextId, name, payload }) => this.host.bindingCalled(name, payload, this.realms.get(executionContextId)))
    on('Page.fileChooserOpened', ({ executionContextId, element }) => {
      const realm = this.realms.get(executionContextId)
      if (realm) this.host.fileChooserOpened(realm.frameId, { objectId: toRemote(realm, element).objectId }, false)
    })
    on('Page.crashed', () => { this.crashed = true; this.settle.reject(new Error('Page crashed')); this.host.crashed() })
    on('Page.screencastFrame', ({ data, timestamp }) => {
      this.post('Page.screencastFrameAck')
      // Firefox counts from its own start. The first frame ties that to the time of day.
      this.clockOffset ??= Date.now() / 1000 - timestamp
      this.host.screencastFrame(Buffer.from(data, 'base64'), timestamp + this.clockOffset)
    })
    const socket = ({ frameId, wsid }: Json) => `${frameId} ${wsid}`
    const payload = ({ opcode, data }: Json) => (opcode === 2 ? Buffer.from(data, 'base64') : data as string)
    on('Page.webSocketCreated', (event) => this.host.socketOpened(socket(event), event.requestURL))
    on('Page.webSocketFrameSent', (event) => this.host.socketFrame(socket(event), 'sent', payload(event)))
    on('Page.webSocketFrameReceived', (event) => this.host.socketFrame(socket(event), 'received', payload(event)))
    on('Page.webSocketClosed', (event) => this.host.socketClosed(socket(event)))
    on('Network.requestWillBeSent', (event) => this.requestSent(event))
    on('Network.responseReceived', ({ requestId, status, statusText, headers, fromCache, fromServiceWorker, remoteIPAddress, remotePort, timing, securityDetails }) => {
      const url = this.urls.get(requestId)
      if (url === undefined) return
      const document = this.documents.get(requestId)
      if (document) this.answered.set(document.frameId, document.navigationId)
      this.host.responseReceived({
        id: requestId, url, status, statusText, headers: flat(headers), fromCache, fromServiceWorker, timing: sinceStart(timing), raw: true, certificate: securityDetails ?? undefined,
        remoteAddress: remoteIPAddress ? { ipAddress: remoteIPAddress, port: remotePort } : undefined,
      })
      this.host.rawHeaders(requestId, 'response', headers.flatMap(({ name, value }: Header) => (name.toLowerCase() === 'set-cookie' ? value.split('\n') : [value]).map((one) => ({ name, value: one }))))
    })
    on('Network.requestFinished', ({ requestId, encodedBodySize, protocolVersion }) => { if (this.icons.delete(requestId)) return; this.forget(requestId); this.host.requestFinished(requestId, { bodySize: encodedBodySize, protocol: protocolVersion }) })
    on('Network.requestFailed', ({ requestId, errorCode }) => { if (this.icons.delete(requestId)) return; this.forget(requestId); this.host.requestFailed(requestId, errorCode) })
  }
  private requestSent({ requestId, frameId, redirectedFrom, url, method, headers, postData, navigationId, cause, internalCause, isIntercepted }: Json) {
    // The other engines keep a preflight to themselves, and report a socket through its own events.
    if ((method === 'OPTIONS' && !isIntercepted) || cause === 'TYPE_WEBSOCKET') return
    // The other engines don't fetch a tab icon without a window, so a test never expects one.
    if (url.endsWith('/favicon.ico')) { this.icons.add(requestId); if (isIntercepted) this.post('Network.abortInterceptedRequest', { requestId, errorCode: 'aborted' }); return }
    const info = {
      frameId, url, method, headers: flat(headers), postData: postData ? Buffer.from(postData, 'base64') : undefined,
      resourceType: internalCause === 'TYPE_INTERNAL_EVENTSOURCE' ? 'eventsource' : resourceTypes[cause] ?? 'other',
    }
    this.urls.set(requestId, url)
    if (navigationId) this.documents.set(requestId, { frameId, navigationId })
    this.host.requestSent({ id: requestId, documentId: navigationId, redirectedFrom, time: Date.now(), upcoming: navigationId ? undefined : this.answered.get(frameId), ...info })
    this.host.rawHeaders(requestId, 'request', headers)
    if (navigationId) this.asked.set(frameId, navigationId)
    if (isIntercepted) this.host.requestPaused({ id: requestId, requestId, ...info })
  }
  private forget(requestId: string) { this.urls.delete(requestId); this.documents.delete(requestId) }
  /** The browser process reports a download and the request before it. The page's process reports the
   *  navigation, so on a busy machine that news can come last. */
  becameDownload(frameId: string) {
    const id = this.asked.get(frameId)
    const left = this.leaving.get(frameId) ?? []
    if (id && !left.includes(id)) this.downloaded.add(id)
    this.leaving.set(frameId, left.filter((other) => other !== id))
    this.host.navigationFailed(frameId, id, 'Download is starting')
  }
  private workerGone(id: string) {
    const worker = this.crew.get(id)
    if (!worker) return
    this.crew.delete(id)
    worker.client.end()
    this.host.workerEnded(worker)
  }
  destroyed() {
    for (const id of [...this.crew.keys()]) this.workerGone(id)
    for (const report of [...this.errorPages.values()]) report()
    // A window that closed before it was a page is never announced as one.
    if (!this.openerId) this.settle.reject(new Error(gone))
    this.host.closed()
  }

  private realmOf(objectId: string) {
    const realm = this.bySerial.get(objectId.split('|')[0]!)
    if (!realm) throw new Error(destroyed)
    return { realm, id: idOf(objectId) }
  }
  async evaluate(realm: Realm, expression: string) { return answerOf(realm, this.send('Runtime.evaluate', { ...params.evaluate(expression), executionContextId: realm.id })) }
  async call(...given: Parameters<PageDriver['call']>) {
    // An argument may belong to a document that is gone by now, which is the same news.
    for (const { objectId } of given[2]) if (objectId) this.realmOf(objectId)
    const { realm } = this.realmOf(given[0])
    return answerOf(realm, this.send('Runtime.callFunction', { ...params.call(...given), executionContextId: realm.id }))
  }
  release(objectId: string) {
    const realm = this.bySerial.get(objectId.split('|')[0]!)
    if (realm) this.post('Runtime.disposeObject', { executionContextId: realm.id, objectId: idOf(objectId) })
  }

  /** Opens a tab that knows nothing of this page. */
  async open() {
    const main = [...this.realms.values()].find((realm) => realm.frameId === this.mainFrameId)
    if (!main) throw new Error(destroyed)
    await this.evaluate(main, `window.open('about:blank', '_blank', 'noopener')`)
  }

  async navigate(frameId: string, url: string, referer?: string) {
    try {
      const { navigationId } = await this.send('Page.navigate', { frameId, url, referer })
      return { loaderId: (navigationId as string | null) ?? undefined }
    } catch (error) {
      if (error instanceof ProtocolError && !error.message.includes(gone)) return { error: error.message.replace(/^Page\.navigate: /, '') }
      throw error
    }
  }
  async reload() { await this.send('Page.reload') }
  async history(delta: number) { return (await this.send(delta < 0 ? 'Page.goBack' : 'Page.goForward', { frameId: this.mainFrameId })).success as boolean }

  async emulate(next: Emulation, changed: (keyof Emulation)[] = []) {
    const has = (...keys: (keyof Emulation)[]) => keys.some((key) => changed.includes(key))
    const jobs: Promise<any>[] = []
    if (has('viewport', 'deviceScaleFactor', 'isMobile')) jobs.push(this.send('Page.setViewportSize', { viewportSize: next.viewport, screenSize: next.screen ?? next.viewport ?? undefined, deviceScaleFactor: next.deviceScaleFactor, isMobile: Boolean(next.isMobile) }))
    if (has('media', 'colorScheme', 'reducedMotion', 'forcedColors', 'contrast')) {
      const { media, colorScheme, reducedMotion, forcedColors, contrast } = next
      jobs.push(this.send('Page.setEmulatedMedia', { type: media ?? '', colorScheme: colorScheme ?? undefined, reducedMotion: reducedMotion ?? undefined, forcedColors: forcedColors ?? undefined, contrast: contrast ?? undefined }))
    }
    if (has('headers')) jobs.push(this.send('Network.setExtraHTTPHeaders', { headers: headerList(next.headers ?? {}) }))
    if (has('offline')) jobs.push(this.context.setOffline(Boolean(next.offline)))
    if (has('userAgent')) jobs.push(this.context.send('setUserAgentOverride', { userAgent: next.userAgent ?? null }))
    if (has('credentials')) jobs.push(this.context.setCredentials(next.credentials))
    await Promise.all(jobs)
  }

  async mouse(type: 'move' | 'down' | 'up', x: number, y: number, button: MouseButton | 'none', buttons: number, modifiers: number, clickCount: number) {
    await this.send('Page.dispatchMouseEvent', {
      type: `mouse${type}`, x: Math.floor(x), y: Math.floor(y), button: type === 'move' ? 0 : button === 'middle' ? 1 : button === 'right' ? 2 : 0, buttons, modifiers: keyModifiers(modifiers),
      ...(type !== 'move' && { clickCount }),
    })
  }
  async wheel(x: number, y: number, deltaX: number, deltaY: number, modifiers: number) {
    // The compositor takes the wheel, and hears about a new scroller one frame later.
    const main = [...this.realms.values()].find((realm) => realm.frameId === this.mainFrameId)
    if (main) await this.evaluate(main, 'new Promise((done) => { const real = window.__bonkerClock?.real ?? window; real.requestAnimationFrame(() => done()); real.setTimeout(done, 500) })').catch(() => {})
    await this.send('Page.dispatchWheelEvent', { x: Math.floor(x), y: Math.floor(y), deltaX, deltaY, deltaZ: 0, modifiers: keyModifiers(modifiers) })
  }
  async tap(x: number, y: number, modifiers: number) { await this.send('Page.dispatchTapEvent', { x, y, modifiers: keyModifiers(modifiers) }) }
  async key({ type, key, code, keyCode, location, text, repeat }: KeyStroke) {
    // Firefox works out the line break of Enter by itself.
    await this.send('Page.dispatchKeyEvent', type === 'up' ? { type: 'keyup', key, code, keyCode, location, repeat: false } : { type: 'keydown', key, code, keyCode, location, repeat, text: text === '\r' ? '' : text })
  }
  async insertText(text: string) { await this.send('Page.insertText', { text }) }

  async screenshot({ rect, type, quality, transparent, cssScale }: ShotOptions) {
    if (transparent) throw new Error('Firefox always draws a page on white, so omitBackground needs Chromium or WebKit')
    const { data } = await this.send('Page.screenshot', { mimeType: `image/${type}`, clip: rect, omitDeviceScaleFactor: cssScale, ...(type !== 'png' && { quality: quality ?? 80 }) })
    return Buffer.from(data, 'base64')
  }
  async startScreencast(size: Size, quality: number) { this.clockOffset = undefined; await this.send('Page.startScreencast', { ...size, quality }) }
  async stopScreencast() { await this.send('Page.stopScreencast') }

  async setRouting(on: boolean) { await Promise.all([this.send('Network.setRequestInterception', { enabled: on }), this.send('Page.setCacheDisabled', { cacheDisabled: on })]) }
  async fulfill({ id }: Paused, { status, headers, body, fallbackType }: FulfillInfo) {
    const typed = headers.some(({ name }) => name.toLowerCase() === 'content-type') ? headers : [...headers, { name: 'content-type', value: fallbackType }]
    await this.send('Network.fulfillInterceptedRequest', { requestId: id, status, statusText: '', headers: typed, base64body: body.toString('base64') }).catch(released)
  }
  async proceed({ id }: Paused, { url, method, headers, postData }: ContinueInfo) {
    await this.send('Network.resumeInterceptedRequest', { requestId: id, url, method, headers: headers && headerList(headers), postData: postData?.toString('base64') }).catch(released)
  }
  async abort({ id }: Paused, reason: string) { await this.send('Network.abortInterceptedRequest', { requestId: id, errorCode: reason }).catch(released) }
  async body(requestId: string) {
    const { base64body, evicted } = await this.send('Network.getResponseBody', { requestId })
    if (evicted) throw new Error('Firefox no longer holds the body of this response')
    return Buffer.from(base64body, 'base64')
  }

  async setInitScripts(sources: string[]) {
    // The list starts with the context's own scripts, which the browser already adds.
    const own = sources.slice(this.context.scripts.length)
    if (own.length === this.scripts.length && own.every((source, index) => source === this.scripts[index])) return
    this.scripts = own
    await this.send('Page.setInitScripts', { scripts: own.map((script) => ({ script })) })
  }
  async addBinding(name: string) { await this.send('Page.addBinding', { name, script: '' }) }
  async setFileChooser(on: boolean) { await this.send('Page.setInterceptFileChooserDialog', { enabled: on }) }
  async contentFrameId(objectId: string) {
    const { realm, id } = this.realmOf(objectId)
    return (await this.send('Page.describeNode', { frameId: realm.frameId, objectId: id })).contentFrameId as string | undefined
  }
  async setFiles(objectId: string, files: string[]) {
    const { realm, id } = this.realmOf(objectId)
    await this.send('Page.setFileInputFiles', { frameId: realm.frameId, objectId: id, files })
  }
  async adoptNode(): Promise<Remote> { throw new Error('Firefox hands over elements directly') }
  async collectGarbage() { await this.send('Heap.collectGarbage') }
  async pdf(): Promise<Buffer> { throw new Error('page.pdf needs Chromium') }
  async bringToFront() { await this.send('Page.bringToFront') }
  async session(): Promise<never> { throw new Error('CDP session is only available in Chromium') }
  async close(runBeforeUnload: boolean) { await this.send('Page.close', { runBeforeUnload }).catch(() => {}) }
}

const gone = 'Target page, context or browser has been closed'
const destroyed = 'Execution context was destroyed, most likely because of a navigation'
/** Turning interception off lets every held request go, and a page that left takes its requests along.
 * The last two are what Firefox says while it is still taking the request away. */
const released = (error: Error) => { if (!/Cannot find request|has been closed|NS_BINDING_ABORTED|_interceptedChannel is undefined/.test(error.message)) throw error }

const headerList = (headers: Record<string, string>): Header[] => Object.entries(headers).map(([name, value]) => ({ name, value }))
const flat = (headers: Header[]) => {
  const out: Record<string, string> = {}
  for (const { name, value } of headers) {
    const key = name.toLowerCase()
    out[key] = key in out ? `${out[key]}${key === 'set-cookie' ? '\n' : ', '}${value}` : value
  }
  return out
}
/** Juggler counts in microseconds, and zero is a step that did not happen. */
function sinceStart(timing: Json) {
  const at = (time: number) => (time ? (time - timing.startTime) / 1000 : -1)
  const { startTime: _, ...steps } = timing
  return Object.fromEntries(Object.entries(steps).map(([name, time]) => [name, at(time as number)])) as ResponseTiming
}
const resourceTypes: Record<string, string> = {
  TYPE_DOCUMENT: 'document', TYPE_SUBDOCUMENT: 'document', TYPE_REFRESH: 'document', TYPE_SCRIPT: 'script', TYPE_STYLESHEET: 'stylesheet', TYPE_IMAGE: 'image', TYPE_IMAGESET: 'image', TYPE_FONT: 'font', TYPE_MEDIA: 'media',
  TYPE_XMLHTTPREQUEST: 'xhr', TYPE_FETCH: 'fetch', TYPE_BEACON: 'beacon', TYPE_CSP_REPORT: 'cspreport', TYPE_WEB_MANIFEST: 'manifest',
}

/** Shared modifier bits are Chromium's: alt 1, control 2, meta 4, shift 8. Firefox has shift 4 and meta 8. */
const keyModifiers = (bits: number) => (bits & 3) | (bits & 8 ? 4 : 0) | (bits & 4 ? 8 : 0)

function toRemote(realm: Realm, { objectId, type, subtype, value, unserializableValue }: Json): Remote {
  if (objectId) return { type, subtype, objectId: `${realm.serial}|${objectId}`, description: subtype ? subtype[0].toUpperCase() + subtype.slice(1) : type === 'object' ? 'Object' : undefined }
  if (unserializableValue) return { type: 'number', value: Number(unserializableValue), description: unserializableValue }
  return value === null ? { type: 'object', subtype: 'null', value } : { type: typeof value, value }
}
/** `name@url:line:column` in the form every other engine and our own reports use. */
const stackLines = (stack: string) => stack.split('\n').filter(Boolean).map((line) => line.replace(/^([^@]*)@(.*)$/, (_, name, at) => `    at ${name || 'unknown'} (${at})`)).join('\n')
function asThrown({ text, stack, value }: Json) {
  const error = new Error(text ?? (typeof value === 'string' ? value : JSON.stringify(value)))
  if (stack) error.stack = `${error.message}\n${stackLines(stack)}`
  return error
}
