// WebKit over the inspector protocol of Playwright's WebKit builds.
import { Hub, ProtocolError, type Json, type Pipe } from './pipe.ts'
import { counted, gotAnswer, uncounted } from './alone.ts'
import { macCommands } from './mac.ts'
import { lower, preview } from './chromium.ts'
import { ownWorld } from './driver.ts'
import type {
  BrowserDriver, ConsoleInfo, ContextDriver, ContextDriverOptions, ContextHost, ContinueInfo, Cookie, Emulation, FulfillInfo, KeyStroke, MouseButton,
  PageDriver, PageHost, Paused, Remote, RemoteArg, ShotOptions, Size, WorkerDriver,
} from './driver.ts'

const gone = 'Target page, context or browser has been closed'

/** A line to something inside the browser, whose messages travel in the envelopes of another line. */
export class Line extends Hub {
  private readonly pending = counted(new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void; method: string; now?: (value: any) => void }>())
  private nextId = 0
  dead = false
  /** `carry` puts a message in the envelope that reaches the other end. */
  constructor(readonly id: string, private readonly carry: (message: string) => Promise<unknown>) { super() }
  /** `now` runs before the next message is read, see Pipe.send. */
  send(method: string, params: Json = {}, now?: (value: any) => void): Promise<any> {
    if (this.dead) return Promise.reject(new ProtocolError(method, gone))
    const id = ++this.nextId
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method, now })
      // The outer envelope only answers when the target itself is missing.
      this.carry(JSON.stringify({ id, method, params })).catch((error) => {
        if (this.pending.delete(id)) reject(error)
      })
    })
  }
  post(method: string, params: Json = {}) { this.send(method, params).catch(() => {}) }
  receive(text: string) {
    const message = JSON.parse(text) as Json
    if (message.id === undefined) return this.emit(message.method, message.params)
    const entry = this.pending.get(message.id)
    this.pending.delete(message.id)
    gotAnswer()
    if (message.error) entry?.reject(new ProtocolError(entry.method, message.error.message))
    else { entry?.now?.(message.result); entry?.resolve(message.result) }
  }
  end() {
    this.dead = true
    for (const { reject, method } of this.pending.values()) reject(new ProtocolError(method, gone))
    this.pending.clear()
    uncounted(this.pending)
  }
}

/** One page process. A cross-site navigation starts in a second one and swaps over when it commits. Its workers are reached through it. */
class Target extends Line {
  readonly crew = new Map<string, WebKitWorker>()
  override end() {
    super.end()
    for (const worker of this.crew.values()) worker.client.end()
  }
}

const run = async (line: Line, method: 'Runtime.evaluate' | 'Runtime.callFunctionOn', params: Json): Promise<Remote> => {
  const { result, wasThrown } = await line.send(method, params)
  if (wasThrown) throw asThrown(result)
  return result
}

const kinds: Record<string, string> = { warning: 'warning', error: 'error', info: 'info', debug: 'debug' }
const said = ({ level, text, parameters = [], type, stackTrace, url, line, column }: Json): ConsoleInfo => {
  const [frame] = stackTrace?.callFrames ?? stackTrace ?? []
  return {
    type: type === 'log' || !type ? kinds[level] ?? 'log' : type === 'timing' ? 'timeEnd' : type, args: parameters, text: parameters.length ? parameters.map(preview).join(' ') : text,
    location: { url: frame?.url ?? url ?? '', lineNumber: (frame?.lineNumber ?? line ?? 1) - 1, columnNumber: (frame?.columnNumber ?? column ?? 1) - 1 },
  }
}

class WebKitWorker implements WorkerDriver {
  readonly ready = Promise.resolve()
  readonly client: Line
  /** Settles once the worker runs its own code, or is gone. */
  readonly started: Promise<unknown>
  constructor(target: Target, readonly id: string, readonly url: string, heard: (message: ConsoleInfo) => void) {
    this.client = new Line(id, (message) => target.send('Worker.sendMessageToWorker', { workerId: id, message }))
    this.client.on('Console.messageAdded', ({ message }) => heard({ ...said(message), worker: this }))
    this.client.post('Runtime.enable')
    this.client.post('Console.enable')
    target.post('Worker.initialized', { workerId: id })
    this.started = this.client.send('Runtime.evaluate', { expression: '0' }).catch(() => {})
  }
  evaluate(expression: string) { return run(this.client, 'Runtime.evaluate', { expression, returnByValue: false }) }
  call(objectId: string, functionDeclaration: string, args: RemoteArg[], returnByValue: boolean) { return run(this.client, 'Runtime.callFunctionOn', { objectId, functionDeclaration, arguments: args, returnByValue, awaitPromise: true }) }
  release(objectId: string) { this.client.post('Runtime.releaseObject', { objectId }) }
}

export class WebKitBrowser implements BrowserDriver {
  version = '26.5'
  onclose = () => {}
  private readonly pages = new Map<string, WebKitPage>()
  private readonly contexts = new Map<string, WebKitContext>()
  private readonly downloads = new Map<string, WebKitContext>()

  constructor(readonly pipe: Pipe) {
    pipe.onclose = () => this.onclose()
    pipe.onmessage = (message) => {
      if (message.pageProxyId) return void this.pages.get(message.pageProxyId)?.receive(message)
      const { method, params } = message
      if (method === 'Playwright.pageProxyCreated') this.created(params.pageProxyInfo ?? params)
      else if (method === 'Playwright.pageProxyDestroyed') {
        const page = this.pages.get(params.pageProxyId)
        this.pages.delete(params.pageProxyId)
        page?.destroyed()
      } else if (method === 'Playwright.provisionalLoadFailed') this.pages.get(params.pageProxyId)?.loadFailed(params.loaderId, params.error)
      else if (method === 'Playwright.downloadCreated') {
        const page = this.pages.get(params.pageProxyId)
        if (!page) return
        this.downloads.set(params.uuid, page.context)
        page.becameDownload()
        page.context.host.downloadStarted({ pageDriver: page, id: params.uuid, url: params.url })
      } else if (method === 'Playwright.downloadFilenameSuggested') this.downloads.get(params.uuid)?.host.downloadNamed(params.uuid, params.suggestedFilename)
      else if (method === 'Playwright.downloadFinished') this.downloads.get(params.uuid)?.host.downloadFinished(params.uuid, params.error || undefined)
    }
  }
  static async open(pipe: Pipe) {
    const browser = new WebKitBrowser(pipe)
    await pipe.send('Playwright.enable')
    return browser
  }
  private created({ pageProxyId, browserContextId, openerId }: Json) {
    const context = this.contexts.get(browserContextId)
    if (!context) return
    const { heir } = context
    context.heir = undefined
    const page = new WebKitPage(this, context, pageProxyId, heir ? undefined : openerId)
    this.pages.set(pageProxyId, page)
    page.host = context.host.pageCreated(page)
    page.start()
    heir?.(page)
  }
  page(id: string) { return this.pages.get(id) }
  async newContext(options: ContextDriverOptions) {
    if (options.login?.username) throw new Error('browser.newContext: a proxy that asks for a username works in Chromium only')
    const { browserContextId } = await this.pipe.send('Playwright.createContext', options.proxy ? { proxyServer: options.proxy.server, proxyBypassList: options.proxy.bypass } : {})
    return this.owned(browserContextId, options)
  }
  /** Tabs that open in the browser's context from now on belong to a context of ours made here. */
  owned(browserContextId: string, options: ContextDriverOptions) {
    const context = new WebKitContext(this, browserContextId, options)
    this.contexts.set(browserContextId, context)
    const { ignoreHTTPSErrors, locale } = options.emulation
    const post = (method: string, params: Json) => this.pipe.send(method, { ...params, browserContextId }).catch(() => {})
    void post('Playwright.setDownloadBehavior', { behavior: options.acceptDownloads ? 'allow' : 'deny', downloadPath: options.downloadsPath })
    if (ignoreHTTPSErrors) void post('Playwright.setIgnoreCertificateErrors', { ignore: true })
    if (locale) void post('Playwright.setLanguages', { languages: [locale] })
    return context
  }
  forget(id: string) { this.contexts.delete(id) }
  async close() { await this.pipe.kill() }
  kill() { void this.pipe.kill() }
}

class WebKitContext implements ContextDriver {
  host!: ContextHost
  permissions = new Map<string, string[]>()
  constructor(readonly browser: WebKitBrowser, readonly id: string, readonly options: ContextDriverOptions) {}
  private send(method: string, params: Json = {}) { return this.browser.pipe.send(`Playwright.${method}`, { ...params, browserContextId: this.id }) }
  readonly clearsByPage = true
  /** The last page of the owner before, until it has opened our first. */
  private before?: WebKitPage
  /** Takes the tab that opens next, which the page before opens for us. */
  heir?: (page: WebKitPage) => void
  async passOn(options: ContextDriverOptions) {
    const next = this.browser.owned(this.id, options)
    next.before = [...this.own][0]
    await next.setGeolocation()
    return next
  }
  async sweep() {
    // The browser tells every process at once and then waits 3 s for one that is on its way out. A process still
    // empties its cache before it opens the next page, because it gets the two messages in that order.
    this.browser.pipe.tell('Playwright.clearMemoryCache', { browserContextId: this.id })
    await this.clearCookies()
  }
  async newPage() {
    const { before } = this
    this.before = undefined
    const page = before ? await this.inherit(before) : this.browser.page((await this.send('createPage')).pageProxyId)!
    await page.ready
    return page
  }
  private async inherit(before: WebKitPage) {
    const opened = new Promise<WebKitPage>((resolve) => { this.heir = resolve })
    await before.open()
    return opened
  }
  async cookies() {
    const { cookies } = await this.send('getAllCookies')
    return cookies.map((cookie: Json): Cookie => ({
      name: cookie.name, value: cookie.value, domain: cookie.domain, path: cookie.path, expires: cookie.session || cookie.expires === -1 ? -1 : cookie.expires / 1000,
      httpOnly: cookie.httpOnly, secure: cookie.secure, sameSite: cookie.sameSite ?? 'None',
    }))
  }
  async setCookies(cookies: Cookie[]) {
    await this.send('setCookies', { cookies: cookies.map((cookie) => ({ ...cookie, session: cookie.expires === -1 || cookie.expires === undefined, expires: cookie.expires > 0 ? cookie.expires * 1000 : cookie.expires })) })
  }
  async clearCookies() { await this.send('deleteAllCookies') }
  async grantPermissions(origin: string | undefined, permissions: string[]) {
    this.permissions.set(origin ?? '*', permissions)
    await Promise.all(this.browserPages().map((page) => page.applyPermissions()))
  }
  async cancelDownload(uuid: string) { await this.browser.pipe.send('Playwright.cancelDownload', { uuid }) }
  async clearPermissions() {
    this.permissions.clear()
    await Promise.all(this.browserPages().map((page) => page.proxy('Emulation.resetPermissions')))
  }
  private browserPages() { return [...this.own] }
  readonly own = new Set<WebKitPage>()
  async setGeolocation(position?: { latitude: number; longitude: number; accuracy?: number }) {
    await this.send('setGeolocationOverride', { geolocation: position && { ...position, accuracy: position.accuracy ?? 0, timestamp: Date.now() } })
  }
  async close() {
    this.browser.forget(this.id)
    await this.send('deleteContext').catch(() => {})
  }
}

class WebKitPage implements PageDriver {
  host!: PageHost
  ready!: Promise<void>
  private target!: Target
  private readonly targets = new Map<string, Target>()
  private markReady!: () => void
  private scripts: string[] = []
  private bindings: string[] = []
  private routing = false
  private fileChooser = false
  private emulation: Emulation

  constructor(readonly browser: WebKitBrowser, readonly context: WebKitContext, readonly id: string, readonly openerId?: string) {
    this.emulation = { ...context.options.emulation }
    context.own.add(this)
  }
  proxy(method: string, params: Json = {}) { return this.browser.pipe.send(method, params, { pageProxyId: this.id }) }
  private post(method: string, params: Json = {}) { this.proxy(method, params).catch(() => {}) }

  start() {
    this.ready = new Promise((resolve) => { this.markReady = resolve })
    const next = this.emulation
    this.post('Dialog.enable')
    this.post('Emulation.setActiveAndFocused', { active: true })
    this.applyViewport()
    // Always, also with none: without an answer WebKit puts up its own login box, and the page waits for that for ever.
    this.post('Emulation.setAuthCredentials', { credentials: next.credentials ?? [] })
    if (next.javaScriptEnabled === false) this.post('Emulation.setJavaScriptEnabled', { enabled: false })
    void this.applyPermissions()
  }
  async applyPermissions() {
    for (const [origin, permissions] of this.context.permissions) await this.proxy('Emulation.grantPermissions', { origin, permissions }).catch(() => {})
  }
  private applyViewport() {
    const { viewport, isMobile, deviceScaleFactor } = this.emulation
    if (!viewport) return Promise.resolve()
    const jobs = [this.proxy('Emulation.setDeviceMetricsOverride', { ...viewport, fixedLayout: Boolean(isMobile), deviceScaleFactor: deviceScaleFactor ?? 1 })]
    if (isMobile) jobs.push(this.proxy('Emulation.setOrientationOverride', { angle: viewport.width > viewport.height ? 90 : 0 }))
    return Promise.all(jobs)
  }

  receive({ method, params }: Json) {
    if (method === 'Target.dispatchMessageFromTarget') this.targets.get(params.targetId)?.receive(params.message)
    else if (method === 'Target.targetCreated') this.targetCreated(params.targetInfo)
    else if (method === 'Target.didCommitProvisionalTarget') this.swap(params.oldTargetId, params.newTargetId)
    else if (method === 'Target.targetDestroyed') {
      const target = this.targets.get(params.targetId)
      this.targets.delete(params.targetId)
      target?.end()
      if (target === this.target && params.crashed) this.host.crashed()
    } else if (method === 'Dialog.javascriptDialogOpening') {
      this.host.dialogOpened({ type: params.type, message: params.message, defaultValue: params.defaultPrompt ?? '', answer: async (accept, promptText) => { await this.proxy('Dialog.handleJavaScriptDialog', { accept, promptText }) } })
    } else if (method === 'Screencast.screencastFrame') {
      this.post('Screencast.screencastFrameAck', { generation: this.generation })
      this.host.screencastFrame(Buffer.from(params.data, 'base64'), params.timestamp ?? Date.now() / 1000)
    }
  }

  private targetCreated(info: Json) {
    if (info.type !== 'page') return
    const target = new Target(info.targetId, (message) => this.proxy('Target.sendMessageToTarget', { targetId: info.targetId, message }))
    this.targets.set(info.targetId, target)
    const provisional = Boolean(info.isProvisional)
    if (!provisional) this.target = target
    // Page events of a provisional target only count once it commits, its network counts at once.
    const network = new Set(['Network.requestWillBeSent', 'Network.requestIntercepted', 'Network.responseReceived', 'Network.loadingFinished', 'Network.loadingFailed'])
    this.listen(target, (name) => target === this.target || network.has(name))
    const done = this.initialize(target)
    if (info.isPaused) this.post('Target.resume', { targetId: info.targetId })
    if (!provisional) void done.then(() => this.markReady(), () => this.markReady())
  }

  private swap(oldId: string, newId: string) {
    const next = this.targets.get(newId)
    if (!next) return
    const old = this.targets.get(oldId)
    if (old) { this.host.contextsCleared(old); for (const id of [...old.crew.keys()]) this.workerGone(old, id); this.targets.delete(oldId); old.end() }
    this.target = next
    for (const [name, params] of this.held.splice(0)) next.emit(name, params)
  }
  private readonly held: [string, any][] = []

  private initialize(target: Target) {
    const next = this.emulation
    const jobs = [
      target.send('Page.enable'),
      target.send('Page.getResourceTree', {}, ({ frameTree }) => { if (target === this.target) this.adoptTree(frameTree) }),
      target.send('Runtime.enable'), target.send('Console.enable'), target.send('Network.enable'), target.send('Worker.enable'),
      ...this.bindings.map((name) => target.send('Runtime.addBinding', { name })),
      ...this.mediaJobs(target),
      target.send('Page.setBootstrapScript', { source: this.bootstrap() }),
    ]
    if (next.javaScriptEnabled === false) jobs.push(target.send('Page.createUserWorld', { name: ownWorld }))
    const { viewport, screen, isMobile } = next
    if (viewport) jobs.push(target.send('Page.setScreenSizeOverride', screen ?? viewport))
    if (this.routing) jobs.push(...this.routingJobs(target, true))
    if (next.userAgent) jobs.push(target.send('Page.overrideUserAgent', { value: next.userAgent }))
    if (next.bypassCSP) jobs.push(target.send('Page.setBypassCSP', { enabled: true }))
    if (next.hasTouch) jobs.push(target.send('Page.setTouchEmulationEnabled', { enabled: true }))
    if (next.timezoneId) jobs.push(target.send('Page.setTimeZone', { timeZone: next.timezoneId }))
    if (next.headers || next.locale) jobs.push(target.send('Network.setExtraHTTPHeaders', { headers: this.extraHeaders() }))
    if (next.offline) jobs.push(target.send('Network.setEmulateOfflineState', { offline: true }))
    if (this.fileChooser) jobs.push(target.send('Page.setInterceptFileChooserDialog', { enabled: true }))
    const settings: [string, boolean][] = [
      ['DeviceOrientationEventEnabled', Boolean(isMobile)], ['FullScreenEnabled', !isMobile], ['NotificationsEnabled', !isMobile], ['PointerLockEnabled', !isMobile],
      ['InputTypeMonthEnabled', Boolean(isMobile)], ['InputTypeWeekEnabled', Boolean(isMobile)], ['FixedBackgroundsPaintRelativeToDocument', Boolean(isMobile)],
    ]
    for (const [setting, value] of settings) target.post('Page.overrideSetting', { setting, value })
    return Promise.all(jobs)
  }
  private extraHeaders() { return { ...(this.emulation.locale && { 'Accept-Language': this.emulation.locale }), ...this.emulation.headers } }
  private mediaJobs(target: Target) {
    const { media, colorScheme, reducedMotion, forcedColors, contrast } = this.emulation
    const pick = (value: string | null | undefined, names: Record<string, string>) => (value ? names[value] : undefined)
    return [
      target.send('Page.setEmulatedMedia', { media: media ?? '' }),
      target.send('Page.overrideUserPreference', { name: 'PrefersColorScheme', value: pick(colorScheme === undefined ? 'light' : colorScheme, { light: 'Light', dark: 'Dark' }) }),
      target.send('Page.overrideUserPreference', { name: 'PrefersReducedMotion', value: pick(reducedMotion ?? 'no-preference', { reduce: 'Reduce', 'no-preference': 'NoPreference' }) }),
      target.send('Page.setForcedColors', { forcedColors: pick(forcedColors ?? 'none', { active: 'Active', none: 'None' }) }),
      target.send('Page.overrideUserPreference', { name: 'PrefersContrast', value: pick(contrast ?? 'no-preference', { more: 'More', 'no-preference': 'NoPreference' }) }),
    ]
  }
  private routingJobs(target: Target, on: boolean) {
    return [
      target.send('Network.setInterceptionEnabled', { enabled: on }),
      target.send('Network.setResourceCachingDisabled', { disabled: on }),
      target.send(on ? 'Network.addInterception' : 'Network.removeInterception', { url: '.*', stage: 'request', isRegex: true }),
    ]
  }
  private bootstrap() {
    // WebKit builds lack a few globals that Safari itself has.
    return this.scripts.map((source) => `(() => {${source}\n})();`).join('\n')
  }

  private adoptTree(tree: Json) {
    const { frame } = tree
    this.host.frameAttached(frame.id, frame.parentId)
    this.host.frameNavigated({ id: frame.id, parentId: frame.parentId, url: frame.url, name: frame.name, loaderId: frame.loaderId }, true)
    for (const child of tree.childFrames ?? []) this.adoptTree(child)
  }

  private listen(target: Target, live: (name: string) => boolean) {
    const on = (name: string, handler: (event: Json) => void) => target.on(name, (event) => {
      if (live(name)) handler(event)
      else if (this.targets.has(target.id)) this.held.push([name, event])
    })
    on('Page.frameAttached', ({ frameId, parentFrameId }) => this.host.frameAttached(frameId, parentFrameId))
    on('Page.frameDetached', ({ frameId }) => this.host.frameDetached(frameId))
    on('Page.frameNavigated', ({ frame }) => {
        this.host.contextsCleared(target, frame.id)
      this.host.frameNavigated({ id: frame.id, parentId: frame.parentId, url: frame.url, name: frame.name, loaderId: frame.loaderId }, false)
    })
    on('Page.navigatedWithinDocument', ({ frameId, url }) => this.host.frameMovedWithin(frameId, url))
    on('Page.willCheckNavigationPolicy', ({ frameId }) => this.host.navigationStarted(frameId))
    on('Page.didCheckNavigationPolicy', ({ frameId, cancel }) => { if (cancel) this.host.navigationFailed(frameId, undefined, 'Navigation canceled by policy check') })
    on('Page.loadEventFired', ({ frameId }) => this.host.frameLifecycle(frameId, 'load'))
    on('Page.domContentEventFired', ({ frameId }) => this.host.frameLifecycle(frameId, 'domcontentloaded'))
    on('Runtime.executionContextCreated', ({ context }) => { if (this.emulation.javaScriptEnabled === false ? context.name === ownWorld : context.type === 'normal') this.host.contextCreated(context.frameId, context.id, target) })
    on('Runtime.bindingCalled', ({ name, argument, contextId }) => this.host.bindingCalled(name, argument, contextId))
    on('Console.messageAdded', ({ message }) => {
      const { level, text, source } = message
      if (level === 'error' && source === 'javascript') {
        const match = /^(Unhandled Promise Rejection|[A-Z]\w*(?:Error|Exception)?): ([\s\S]*)$/.exec(text)
        const lines = (message.stackTrace?.callFrames ?? []).map((entry: Json) => `    at ${entry.functionName || 'unknown'} (${entry.url}:${entry.lineNumber}:${entry.columnNumber})`)
        return this.host.pageError({ name: match?.[1] ?? 'Error', message: match?.[2] ?? text, stack: [text, ...lines].join('\n') })
      }
      this.host.consoleMessage(said(message))
    })
    on('Worker.workerCreated', ({ workerId, url }) => {
      const worker = new WebKitWorker(target, workerId, url, (message) => this.host.consoleMessage(message))
      target.crew.set(workerId, worker)
      this.host.workerStarted(worker)
    })
    on('Worker.dispatchMessageFromWorker', ({ workerId, message }) => target.crew.get(workerId)?.client.receive(message))
    on('Worker.workerTerminated', ({ workerId }) => this.workerGone(target, workerId))
    on('Page.fileChooserOpened', ({ frameId, element }) => this.host.fileChooserOpened(frameId, { objectId: element.objectId }, /multiple/.test(element.description ?? '')))
    on('Network.requestWillBeSent', (event) => {
      const { request, requestId } = event
      if (request.url.startsWith('data:')) return
      if (event.redirectResponse) this.response(requestId, event.redirectResponse)
      this.host.requestSent({
        id: requestId, frameId: event.frameId, documentId: event.type === 'Document' ? event.loaderId : undefined, url: request.url, method: request.method, headers: lower(request.headers),
        postData: request.postData === undefined ? undefined : Buffer.from(request.postData, 'base64'), resourceType: event.type ? resourceType(event.type) : 'other',
        redirectedFrom: event.redirectResponse ? requestId : undefined, time: event.walltime * 1000,
      })
      this.sent.set(requestId, event)
    })
    on('Network.requestIntercepted', (event) => {
      const sent = this.sent.get(event.requestId)
      if (sent) this.pause(target, event, sent)
      // A page that reads a file or a blob asks for it like this. WebKit announces no request for those, and holds them all the same.
      else void target.send('Network.interceptWithRequest', { requestId: event.requestId }).catch(() => {})
    })
    on('Network.responseReceived', ({ requestId, response }) => this.response(requestId, response))
    on('Network.loadingFinished', ({ requestId, metrics }) => {
      this.sent.delete(requestId)
      const [, ipAddress, port] = /^(.*)[:.](\d+)$/.exec(metrics?.remoteAddress ?? '') ?? []
      const seen = this.certificates.get(requestId)
      this.certificates.delete(requestId)
      this.host.requestFinished(requestId, metrics && {
        protocol: metrics.protocol, headersSize: metrics.responseHeaderBytesReceived, bodySize: metrics.responseBodyBytesReceived, remoteAddress: ipAddress ? { ipAddress: ipAddress.replace(/^\[|\]$/g, ''), port: Number(port) } : undefined,
        certificate: seen && { protocol: metrics.securityConnection?.protocol, subjectName: seen.subject, validFrom: seen.validFrom, validTo: seen.validUntil },
      })
    })
    on('Network.loadingFailed', ({ requestId, errorText, canceled }) => { this.sent.delete(requestId); this.host.requestFailed(requestId, errorText || (canceled ? 'Load request cancelled' : 'Load failed')) })
    on('Network.webSocketCreated', ({ requestId, url }) => this.host.socketOpened(requestId, url))
    on('Network.webSocketFrameSent', ({ requestId, response }) => this.host.socketFrame(requestId, 'sent', response.payloadData))
    on('Network.webSocketFrameReceived', ({ requestId, response }) => this.host.socketFrame(requestId, 'received', response.payloadData))
    on('Network.webSocketClosed', ({ requestId }) => this.host.socketClosed(requestId))
  }
  private workerGone(target: Target, id: string) {
    const worker = target.crew.get(id)
    if (!worker) return
    target.crew.delete(id)
    worker.client.end()
    this.host.workerEnded(worker)
  }
  private readonly sent = new Map<string, Json>()
  private readonly pausedOn = new Map<string, Target>()
  private pause(target: Target, { requestId, request }: Json, sent: Json) {
    this.pausedOn.set(requestId, target)
    this.host.requestPaused({
      id: requestId, requestId, frameId: sent.frameId, url: request.url, method: request.method, headers: lower(request.headers),
      postData: request.postData === undefined ? undefined : Buffer.from(request.postData, 'base64'), resourceType: resourceType(sent.type ?? 'Other'),
    })
  }
  private readonly certificates = new Map<string, Json>()
  private response(id: string, response: Json) {
    const { requestHeaders } = response
    if (requestHeaders && Object.keys(requestHeaders).length) this.host.rawHeaders(id, 'request', [...Object.entries(requestHeaders).map(([name, value]) => ({ name, value: String(value) })), ...('host' in lower(requestHeaders) ? [] : [{ name: 'Host', value: new URL(response.url).host }])])
    if (response.security?.certificate) this.certificates.set(id, response.security.certificate)
    // Several cookies arrive as one value with this word between them, on a Mac with a comma. A date has
    // a comma too, so there only one that comes before the next cookie's name counts.
    const headers = lower(response.headers)
    if (headers['set-cookie']) headers['set-cookie'] = headers['set-cookie'].replace(process.platform === 'darwin' ? /,\s*(?=[^\s=;,]+=)/g : /playwright-set-cookie-separator/g, '\n')
    this.host.responseReceived({ id, url: response.url, status: response.status, statusText: response.statusText, headers, fromCache: response.source === 'memory-cache' || response.source === 'disk-cache', timing: response.timing && timingOf(response.timing) })
  }
  private interrupted?: { loaderId: string; timer: NodeJS.Timeout }
  private downloadAt = -Infinity
  /** A download is a load that breaks off. WebKit sends the two as separate news in either order, and the
   *  download names a frame of a process that is already gone, so only the load says which `goto` it was. */
  loadFailed(loaderId: string, error: string) {
    const report = (reason: string) => { this.interrupted = undefined; this.host.navigationFailed(undefined, loaderId, reason) }
    if (error !== 'Frame load interrupted') return report(error)
    if (performance.now() - this.downloadAt < 1000) return report('Download is starting')
    this.interrupted = { loaderId, timer: setTimeout(report, 250, error) }
  }
  becameDownload() {
    this.downloadAt = performance.now()
    if (!this.interrupted) return
    clearTimeout(this.interrupted.timer)
    this.loadFailed(this.interrupted.loaderId, 'Frame load interrupted')
  }
  destroyed() {
    this.context.own.delete(this)
    for (const target of this.targets.values()) target.end()
    this.markReady?.()
    this.host.closed()
    // WebKit forgets a navigation that the tab was closed right behind.
    this.browser.pipe.abandon(this.id)
  }

  async evaluate(contextId: number, expression: string): Promise<Remote> {
    return run(this.target, 'Runtime.evaluate', { expression, contextId, returnByValue: false, emulateUserGesture: true })
  }
  async call(objectId: string, functionDeclaration: string, args: RemoteArg[], returnByValue: boolean): Promise<Remote> {
    return run(this.target, 'Runtime.callFunctionOn', { objectId, functionDeclaration, arguments: args, returnByValue, emulateUserGesture: true, awaitPromise: true })
  }
  release(objectId: string) { this.target.post('Runtime.releaseObject', { objectId }) }
  /** Opens a tab that shares this page's process. */
  async open() {
    const { subtype } = await run(this.target, 'Runtime.evaluate', { expression: `window.open('about:blank')`, returnByValue: false, emulateUserGesture: true })
    if (subtype === 'null') throw new Error('The page may not open a tab')
  }

  /** WebKit crashes about once in 50 times when a page leaves while a worker is still starting, so that is waited for. A worker with no script yet gets half a second. */
  private async workersUp() {
    const { crew } = this.target
    if (crew.size) await Promise.race([Promise.all([...crew.values()].map((worker) => worker.started)), new Promise((resolve) => setTimeout(resolve, 500).unref())])
  }
  async navigate(frameId: string, url: string, referrer?: string) {
    await this.workersUp()
    try {
      const { loaderId } = await this.browser.pipe.send('Playwright.navigate', { url, pageProxyId: this.id, frameId, referrer }, {}, this.id)
      return { loaderId: loaderId || undefined }
    } catch (error) { return { error: (error as Error).message.replace(/^Playwright\.navigate: /, '') } }
  }
  async reload() { await this.workersUp(); await this.target.send('Page.reload') }
  async history(delta: number) {
    await this.workersUp()
    try { await this.target.send(delta < 0 ? 'Page.goBack' : 'Page.goForward'); return true } catch (error) {
      if (/Failed to go/.test((error as Error).message)) return false
      throw error
    }
  }
  async emulate(next: Emulation, changed: (keyof Emulation)[] = []) {
    this.emulation = next
    const { target } = this
    const has = (...keys: (keyof Emulation)[]) => keys.some((key) => changed.includes(key))
    const jobs: Promise<any>[] = []
    if (has('viewport', 'deviceScaleFactor', 'isMobile') && next.viewport) jobs.push(this.applyViewport(), target.send('Page.setScreenSizeOverride', next.screen ?? next.viewport))
    if (has('media', 'colorScheme', 'reducedMotion', 'forcedColors', 'contrast')) jobs.push(...this.mediaJobs(target))
    if (has('headers')) jobs.push(target.send('Network.setExtraHTTPHeaders', { headers: this.extraHeaders() }))
    if (has('offline')) jobs.push(target.send('Network.setEmulateOfflineState', { offline: Boolean(next.offline) }))
    if (has('userAgent')) jobs.push(target.send('Page.overrideUserAgent', { value: next.userAgent }))
    if (has('credentials')) jobs.push(this.proxy('Emulation.setAuthCredentials', { credentials: next.credentials ?? [] }))
    await Promise.all(jobs)
  }

  async mouse(type: 'move' | 'down' | 'up', x: number, y: number, button: MouseButton | 'none', buttons: number, modifiers: number, clickCount: number) {
    await this.proxy('Input.dispatchMouseEvent', { type, x, y, button, buttons, modifiers: keyModifiers(modifiers), ...(type !== 'move' && { clickCount }) })
  }
  async wheel(x: number, y: number, deltaX: number, deltaY: number, modifiers: number) {
    if (this.emulation.isMobile) throw new Error('Mouse wheel is not supported in mobile WebKit')
    await this.target.send('Page.updateScrollingState')
    // The scrolling thread takes the wheel, and hears about a new scroller or listener once a frame has been drawn. The
    // first callback runs before that frame is drawn, the second after.
    const { objectId } = await run(this.target, 'Runtime.evaluate', { expression: 'window.__bonkerClock?.real ?? window', returnByValue: false })
    await run(this.target, 'Runtime.callFunctionOn', { objectId, functionDeclaration: 'function() { return new Promise((done) => { this.requestAnimationFrame(() => this.requestAnimationFrame(() => done())); this.setTimeout(done, 500) }) }', returnByValue: true, awaitPromise: true }).catch(() => {})
    this.release(objectId!)
    await this.proxy('Input.dispatchWheelEvent', { x, y, deltaX, deltaY, modifiers: keyModifiers(modifiers) })
  }
  async tap(x: number, y: number, modifiers: number) { await this.proxy('Input.dispatchTapEvent', { x, y, modifiers: keyModifiers(modifiers) }) }
  async key({ type, key, code, keyCode, location, text, modifiers, repeat }: KeyStroke) {
    await this.proxy('Input.dispatchKeyEvent', type === 'up'
      ? { type: 'keyUp', modifiers: keyModifiers(modifiers), key, windowsVirtualKeyCode: keyCode, code, isKeypad: location === 3 }
      : { type: 'keyDown', modifiers: keyModifiers(modifiers), windowsVirtualKeyCode: keyCode, code, key, text, unmodifiedText: text, autoRepeat: repeat, macCommands: macCommands(code, modifiers).map((name) => `${name}:`), isKeypad: location === 3 })
  }
  async insertText(text: string) { await this.target.send('Page.insertText', { text }) }

  async screenshot({ rect, type, quality, wholePage, transparent, cssScale }: ShotOptions) {
    if (transparent) await this.target.send('Page.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
    // macOS has no WebP writer. An older WebKit answers with nothing at all there, a newer one refuses.
    const { dataURL } = await this.target.send('Page.snapshotRect', { ...rect, coordinateSystem: wholePage ? 'Page' : 'Viewport', omitDeviceScaleFactor: cssScale, ...(type !== 'png' && { format: type, quality: quality ?? 80 }) })
      .catch((error: Error) => { if (/Image format is not supported/.test(error.message)) return { dataURL: '' }; throw error })
    if (transparent) await this.target.send('Page.setDefaultBackgroundColorOverride', {})
    const picture = Buffer.from(dataURL.slice(dataURL.indexOf(',') + 1), 'base64')
    if (!picture.length) throw new Error(`WebKit can't write a ${type} picture on this system. Take a png or a jpeg, or use Chromium.`)
    return picture
  }
  private generation = 0
  async startScreencast(size: Size, quality: number) { this.generation = (await this.proxy('Screencast.startScreencast', { ...size, toolbarHeight: 0, quality })).generation }
  async stopScreencast() { await this.proxy('Screencast.stopScreencast') }

  async setRouting(on: boolean) {
    this.routing = on
    if (this.target) await Promise.all(this.routingJobs(this.target, on))
  }
  private holder(id: string) {
    const target = this.pausedOn.get(id) ?? this.target
    this.pausedOn.delete(id)
    return target
  }
  async fulfill({ id }: Paused, { status, headers, body, fallbackType }: FulfillInfo) {
    const flat = Object.fromEntries(headers.map(({ name, value }) => [name, value]))
    const type = headers.find(({ name }) => name.toLowerCase() === 'content-type')?.value ?? fallbackType
    await this.holder(id).send('Network.interceptRequestWithResponse', { requestId: id, status, statusText: '', mimeType: type.split(';')[0]!.trim(), headers: flat, base64Encoded: true, content: body.toString('base64') })
  }
  async proceed({ id }: Paused, { url, method, headers, postData }: ContinueInfo) {
    await this.holder(id).send('Network.interceptWithRequest', { requestId: id, url, method, headers, postData: postData?.toString('base64') })
  }
  async abort({ id }: Paused, reason: string) {
    const errorType = reason === 'aborted' ? 'Cancellation' : reason === 'accessdenied' ? 'AccessControl' : reason === 'timedout' ? 'Timeout' : 'General'
    await this.holder(id).send('Network.interceptRequestWithError', { requestId: id, errorType })
  }
  async body(requestId: string) {
    const { body, base64Encoded } = await this.target.send('Network.getResponseBody', { requestId })
    return Buffer.from(body, base64Encoded ? 'base64' : 'utf8')
  }
  async setInitScripts(sources: string[]) {
    this.scripts = [...sources]
    if (this.target) await this.target.send('Page.setBootstrapScript', { source: this.bootstrap() })
  }
  async addBinding(name: string) {
    this.bindings.push(name)
    if (this.target) await this.target.send('Runtime.addBinding', { name })
  }
  async setFileChooser(on: boolean) { this.fileChooser = on; await this.target.send('Page.setInterceptFileChooserDialog', { enabled: on }) }
  async contentFrameId(objectId: string) { return (await this.target.send('DOM.describeNode', { objectId })).contentFrameId as string | undefined }
  async setFiles(objectId: string, paths: string[]) {
    await this.browser.pipe.send('Playwright.grantFileReadAccess', { pageProxyId: this.id, paths })
    await this.target.send('DOM.setInputFiles', { objectId, paths })
  }
  async adoptNode(): Promise<Remote> { throw new Error('WebKit hands over elements directly') }
  async collectGarbage() { await this.target.send('Heap.gc') }
  async pdf(): Promise<Buffer> { throw new Error('page.pdf needs Chromium') }
  async bringToFront() { this.post('Target.activate', { targetId: this.target.id }) }
  async session(): Promise<never> { throw new Error('CDP session is only available in Chromium') }
  async close(runBeforeUnload: boolean) { await this.browser.pipe.send('Playwright.closePage', { pageProxyId: this.id, runBeforeUnload }).catch(() => {}) }
}

const timingOf = (timing: Json) => ({ domainLookupStart: timing.domainLookupStart, domainLookupEnd: timing.domainLookupEnd, connectStart: timing.connectStart, secureConnectionStart: timing.secureConnectionStart, connectEnd: timing.connectEnd, requestStart: timing.requestStart, responseStart: timing.responseStart })
const resourceType = (type: string) => ({ Document: 'document', StyleSheet: 'stylesheet', Image: 'image', Font: 'font', Script: 'script', XHR: 'xhr', Fetch: 'fetch', Ping: 'ping', Beacon: 'beacon', WebSocket: 'websocket', EventSource: 'eventsource' } as Record<string, string>)[type] ?? 'other'

/** Shared modifier bits are Chromium's: alt 1, control 2, meta 4, shift 8. WebKit counts shift 1, control 2, alt 4, meta 8. */
const keyModifiers = (bits: number) => (bits & 8 ? 1 : 0) | (bits & 2 ? 2 : 0) | (bits & 1 ? 4 : 0) | (bits & 4 ? 8 : 0)

function asThrown(result: Json) {
  const text: string = result.description ?? String(result.value)
  const match = /^([A-Z]\w*Error): ([\s\S]*)$/.exec(text)
  const error = new Error(match?.[2] ?? text)
  if (match) error.name = match[1]!
  return error
}
