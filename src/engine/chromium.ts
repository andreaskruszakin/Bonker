// Chromium over the DevTools protocol.
import { Hub, ProtocolError, type Json, type Pipe } from './pipe.ts'
import type {
  BrowserDriver, ContextDriver, ContextDriverOptions, ContextHost, ContinueInfo, Cookie, Emulation, FulfillInfo, KeyStroke, MouseButton,
  PageDriver, PageHost, Paused, Remote, RemoteArg, ShotOptions, Size,
} from './driver.ts'

class Session extends Hub {
  detached = false
  constructor(private readonly pipe: Pipe, readonly id?: string) { super() }
  send(method: string, params: Json = {}, now?: (value: any) => void): Promise<any> {
    if (this.detached) return Promise.reject(new ProtocolError(method, 'Target page, context or browser has been closed'))
    return this.pipe.send(method, params, this.id ? { sessionId: this.id } : {}, this.id, now)
  }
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

  constructor(readonly pipe: Pipe) {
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
      const context = page?.context ?? [...this.contexts.values()][0]
      context?.host.downloadStarted({ pageDriver: page, id: event.guid, url: event.url, name: event.suggestedFilename })
    })
    this.root.on('Browser.downloadProgress', (event) => {
      if (event.state === 'inProgress') return
      for (const context of this.contexts.values()) context.host.downloadFinished(event.guid, event.state === 'canceled' ? 'canceled' : undefined)
    })
  }

  static async open(pipe: Pipe) {
    const browser = new ChromiumBrowser(pipe)
    const [{ product }] = await Promise.all([
      browser.root.send('Browser.getVersion'),
      browser.root.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }),
    ])
    browser.version = String(product).split('/')[1] ?? product
    return browser
  }

  private attached({ sessionId, targetInfo, waitingForDebugger }: Json) {
    const session = new Session(this.pipe, sessionId)
    this.sessions.set(sessionId, session)
    const context = this.contexts.get(targetInfo.browserContextId)
    if (targetInfo.type !== 'page' || !context) {
      // Workers and browser tabs we didn't open: let them run, and stay out of the way. Leave only once the
      // target has answered: a service worker whose session goes first can stay paused for good.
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

  private detached(sessionId: string) {
    const session = this.sessions.get(sessionId)
    this.sessions.delete(sessionId)
    if (session) { session.detached = true; this.pipe.abandon(sessionId) }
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
    const context = new ChromiumContext(this, browserContextId, options)
    this.contexts.set(browserContextId, context)
    this.root.post('Browser.setDownloadBehavior', { behavior: options.acceptDownloads ? 'allowAndName' : 'deny', browserContextId, downloadPath: options.downloadsPath, eventsEnabled: true })
    return context
  }
  forget(id: string) { this.contexts.delete(id) }
  async close() {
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
  constructor(readonly browser: ChromiumBrowser, readonly id: string, readonly options: ContextDriverOptions) {}
  async newPage() {
    const { targetId } = await this.browser.send('Target.createTarget', { url: 'about:blank', browserContextId: this.id })
    const page = this.browser.page(targetId)!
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
  async clearPermissions() { await this.browser.send('Browser.resetPermissions', { browserContextId: this.id }) }
  async setGeolocation() { /* applied per page through emulate() */ }
  async close() {
    this.browser.forget(this.id)
    await this.browser.send('Target.disposeBrowserContext', { browserContextId: this.id }).catch(() => {})
  }
}

const abortReasons: Record<string, string> = {
  aborted: 'Aborted', accessdenied: 'AccessDenied', addressunreachable: 'AddressUnreachable', blockedbyclient: 'BlockedByClient', blockedbyresponse: 'BlockedByResponse',
  connectionaborted: 'ConnectionAborted', connectionclosed: 'ConnectionClosed', connectionfailed: 'ConnectionFailed', connectionrefused: 'ConnectionRefused',
  connectionreset: 'ConnectionReset', internetdisconnected: 'InternetDisconnected', namenotresolved: 'NameNotResolved', timedout: 'TimedOut', failed: 'Failed',
}

const requestBody = (request: Json): Buffer | undefined => {
  if (request.postDataEntries?.length) return Buffer.concat(request.postDataEntries.map((entry: Json) => Buffer.from(entry.bytes ?? '', 'base64')))
  return request.postData === undefined ? undefined : Buffer.from(request.postData)
}

class ChromiumPage implements PageDriver {
  host!: PageHost
  ready!: Promise<void>
  private readonly frames = new Set<string>()
  private started = false
  private scripts: string[] = []
  private readonly scriptIds: Promise<string>[] = []
  private routing = false
  private emulation: Emulation
  private metrics?: Json

  constructor(readonly browser: ChromiumBrowser, readonly context: ChromiumContext, readonly client: Session, readonly targetId: string, readonly openerId?: string) {
    this.emulation = { ...context.options.emulation }
  }
  hasFrame(id: string) { return this.frames.has(id) }

  /** Everything is sent in one burst: the browser handles commands in order, so nothing waits. */
  start() {
    const { client } = this
    this.listen()
    const frameTree = client.send('Page.getFrameTree', {}, ({ frameTree }) => this.adoptTree(frameTree))
    const { routing } = this
    this.scriptIds.push(...this.scripts.map((source) => this.addScript(source)))
    this.started = true
    const steps = [
      client.send('Page.enable'), frameTree,
      client.send('Page.setLifecycleEventsEnabled', { enabled: true }), client.send('Runtime.enable'), client.send('Network.enable'), client.send('Log.enable'),
      client.send('Emulation.setFocusEmulationEnabled', { enabled: true }), this.emulate(this.emulation),
      ...this.scriptIds,
      ...(routing ? [this.setRouting(true)] : []),
      client.send('Runtime.runIfWaitingForDebugger'),
    ]
    this.ready = Promise.all(steps).then(() => {})
    this.ready.catch(() => {})
  }

  private adoptTree(tree: Json) {
    const { frame } = tree
    this.frames.add(frame.id)
    this.host.frameAttached(frame.id, frame.parentId)
    this.host.frameNavigated({ id: frame.id, parentId: frame.parentId, url: frame.url + (frame.urlFragment ?? ''), name: frame.name, loaderId: frame.loaderId }, true)
    for (const child of tree.childFrames ?? []) this.adoptTree(child)
  }

  private listen() {
    const { client } = this
    const on = (name: string, handler: (event: Json) => void) => client.on(name, handler)
    on('Page.frameAttached', ({ frameId, parentFrameId }) => { this.frames.add(frameId); this.host.frameAttached(frameId, parentFrameId) })
    on('Page.frameDetached', ({ frameId, reason }) => { if (reason !== 'swap') { this.frames.delete(frameId); this.host.frameDetached(frameId) } })
    on('Page.frameNavigated', ({ frame }) => {
      this.frames.add(frame.id)
      this.host.frameNavigated({ id: frame.id, parentId: frame.parentId, url: frame.url + (frame.urlFragment ?? ''), name: frame.name, loaderId: frame.loaderId }, false)
    })
    on('Page.navigatedWithinDocument', ({ frameId, url }) => this.host.frameMovedWithin(frameId, url))
    on('Page.frameRequestedNavigation', ({ frameId, disposition }) => { if (disposition === 'currentTab') this.host.navigationStarted(frameId) })
    on('Page.frameStartedNavigating', ({ frameId, loaderId, navigationType }) => { if (!/sameDocument/i.test(navigationType)) this.host.navigationStarted(frameId, loaderId) })
    on('Page.lifecycleEvent', ({ frameId, name }) => {
      if (name === 'load') this.host.frameLifecycle(frameId, 'load')
      else if (name === 'DOMContentLoaded') this.host.frameLifecycle(frameId, 'domcontentloaded')
    })
    on('Runtime.executionContextCreated', ({ context }) => { if (context.auxData?.isDefault) this.host.contextCreated(context.auxData.frameId, context.id, client) })
    on('Runtime.executionContextDestroyed', ({ executionContextId }) => this.host.contextDestroyed(executionContextId, client))
    on('Runtime.executionContextsCleared', () => this.host.contextsCleared(client))
    on('Runtime.consoleAPICalled', (event) => {
      const frame = event.stackTrace?.callFrames[0]
      this.host.consoleMessage({
        type: event.type, args: event.args, contextId: event.executionContextId, text: event.args.map(preview).join(' '),
        location: { url: frame?.url ?? '', lineNumber: frame?.lineNumber ?? 0, columnNumber: frame?.columnNumber ?? 0 },
      })
    })
    on('Log.entryAdded', ({ entry }) => {
      if (entry.args) for (const arg of entry.args) if (arg.objectId) this.release(arg.objectId)
      if (entry.source !== 'worker') this.host.consoleMessage({ type: entry.level === 'verbose' ? 'debug' : entry.level, text: entry.text, args: [], location: { url: entry.url ?? '', lineNumber: entry.lineNumber ?? 0, columnNumber: 0 } })
    })
    on('Runtime.exceptionThrown', ({ exceptionDetails }) => this.host.pageError(toError(exceptionDetails)))
    on('Runtime.bindingCalled', ({ name, payload, executionContextId }) => this.host.bindingCalled(name, payload, executionContextId))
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
    on('Network.requestWillBeSent', (event) => {
      if (event.request.url.startsWith('data:')) return
      if (event.redirectResponse) this.response(event.requestId, event.redirectResponse)
      const { request } = event
      this.host.requestSent({
        id: event.requestId, frameId: event.frameId, documentId: event.requestId === event.loaderId && event.type === 'Document' ? event.loaderId : undefined,
        url: request.url + (request.urlFragment ?? ''), method: request.method, headers: lower(request.headers), postData: requestBody(request),
        resourceType: (event.type ?? 'other').toLowerCase(), redirectedFrom: event.redirectResponse ? event.requestId : undefined, time: event.wallTime * 1000,
      })
    })
    on('Network.responseReceived', ({ requestId, response }) => this.response(requestId, response))
    on('Network.loadingFinished', ({ requestId }) => this.host.requestFinished(requestId))
    on('Network.loadingFailed', ({ requestId, errorText, blockedReason }) => this.host.requestFailed(requestId, errorText || blockedReason || 'net::ERR_FAILED'))
    on('Network.webSocketCreated', ({ requestId, url }) => this.host.socketOpened(requestId, url))
    on('Network.webSocketFrameSent', ({ requestId, response }) => this.host.socketFrame(requestId, 'sent', socketPayload(response)))
    on('Network.webSocketFrameReceived', ({ requestId, response }) => this.host.socketFrame(requestId, 'received', socketPayload(response)))
    on('Network.webSocketClosed', ({ requestId }) => this.host.socketClosed(requestId))
    on('Fetch.requestPaused', (event) => {
      if (event.request.method === 'OPTIONS' && this.routing) return void this.answerPreflight(event)
      this.host.requestPaused({
        id: event.requestId, requestId: event.networkId, frameId: event.frameId, url: event.request.url + (event.request.urlFragment ?? ''), method: event.request.method,
        headers: lower(event.request.headers), postData: requestBody(event.request), resourceType: (event.resourceType ?? 'other').toLowerCase(),
      })
    })
    on('Fetch.authRequired', ({ requestId, authChallenge }) => {
      const login = this.emulation.credentials
      client.post('Fetch.continueWithAuth', { requestId, authChallengeResponse: login && authChallenge.source !== 'Proxy' ? { response: 'ProvideCredentials', ...login } : { response: 'Default' } })
    })
  }

  /** A mocked cross-origin call still has to pass the browser's own preflight. */
  private answerPreflight(event: Json) {
    const headers = lower(event.request.headers)
    this.client.post('Fetch.fulfillRequest', {
      requestId: event.requestId, responseCode: 204, responsePhrase: 'No Content',
      responseHeaders: [
        { name: 'Access-Control-Allow-Origin', value: headers.origin ?? '*' },
        { name: 'Access-Control-Allow-Methods', value: headers['access-control-request-method'] ?? 'GET, POST, OPTIONS, DELETE' },
        { name: 'Access-Control-Allow-Headers', value: headers['access-control-request-headers'] ?? '*' },
        { name: 'Access-Control-Allow-Credentials', value: 'true' },
      ],
    })
  }

  private response(id: string, response: Json) {
    this.host.responseReceived({
      id, url: response.url + (response.urlFragment ?? ''), status: response.status, statusText: response.statusText, headers: lower(response.headers), fromCache: response.fromDiskCache,
      fromServiceWorker: response.fromServiceWorker, timing: response.timing,
      remoteAddress: response.remoteIPAddress ? { ipAddress: response.remoteIPAddress, port: response.remotePort } : undefined,
    })
  }

  async evaluate(contextId: number, expression: string): Promise<Remote> {
    const { result, exceptionDetails } = await this.client.send('Runtime.evaluate', { expression, contextId, returnByValue: false, awaitPromise: false, userGesture: true })
    if (exceptionDetails) throw asThrown(exceptionDetails)
    return result
  }
  async call(objectId: string, functionDeclaration: string, args: RemoteArg[], returnByValue: boolean): Promise<Remote> {
    const { result, exceptionDetails } = await this.client.send('Runtime.callFunctionOn', { objectId, functionDeclaration, arguments: args, returnByValue, awaitPromise: true, userGesture: true })
    if (exceptionDetails) throw asThrown(exceptionDetails)
    return result
  }
  release(objectId: string) { this.client.post('Runtime.releaseObject', { objectId }) }

  async navigate(frameId: string, url: string, referrer?: string) {
    const { loaderId, errorText, isDownload } = await this.client.send('Page.navigate', { url, frameId, referrer, referrerPolicy: 'unsafeUrl' })
    return { loaderId, error: isDownload ? 'Download is starting' : errorText }
  }
  async reload() { await this.client.send('Page.reload') }
  async history(delta: number) {
    const { currentIndex, entries } = await this.client.send('Page.getNavigationHistory')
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
      jobs.push(client.send('Emulation.setDeviceMetricsOverride', this.metrics))
    }
    if (touches('hasTouch') && next.hasTouch) jobs.push(client.send('Emulation.setTouchEmulationEnabled', { enabled: true }))
    if (touches('userAgent', 'locale') && (next.userAgent || next.locale)) jobs.push(client.send('Emulation.setUserAgentOverride', { userAgent: next.userAgent ?? '', acceptLanguage: next.locale, userAgentMetadata: next.userAgent ? metadata(next.userAgent, next.isMobile) : undefined }))
    if (touches('locale') && next.locale) jobs.push(client.send('Emulation.setLocaleOverride', { locale: next.locale }).catch(() => {}))
    if (touches('timezoneId') && next.timezoneId) jobs.push(client.send('Emulation.setTimezoneOverride', { timezoneId: next.timezoneId }).catch((error) => { if (!/already in effect/.test(error.message)) throw error }))
    if (touches('javaScriptEnabled') && next.javaScriptEnabled === false) jobs.push(client.send('Emulation.setScriptExecutionDisabled', { value: true }))
    if (touches('bypassCSP') && next.bypassCSP) jobs.push(client.send('Page.setBypassCSP', { enabled: true }))
    if (touches('ignoreHTTPSErrors') && next.ignoreHTTPSErrors) jobs.push(client.send('Security.setIgnoreCertificateErrors', { ignore: true }))
    if (touches('headers') && next.headers) jobs.push(client.send('Network.setExtraHTTPHeaders', { headers: next.headers }))
    if (touches('offline') && next.offline !== undefined) jobs.push(client.send('Network.emulateNetworkConditions', { offline: next.offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }))
    if (touches('credentials') && next.credentials && !this.routing) jobs.push(client.send('Fetch.enable', { handleAuthRequests: true }))
    if (touches('media', 'colorScheme', 'reducedMotion', 'forcedColors', 'contrast')) {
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
    await Promise.all(jobs)
  }

  /** An HTML drag leaves the page in Chromium: the browser takes the pointer over and hands the
   *  data back as an event. From then on moves and the release are drag events. */
  private dragging?: unknown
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
      : { type: text ? 'keyDown' : 'rawKeyDown', modifiers, windowsVirtualKeyCode: keyCode, code, key, text, unmodifiedText: text, autoRepeat: repeat, location, isKeypad: location === 3 })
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

  async setRouting(on: boolean) {
    this.routing = on
    if (!this.started) return
    await Promise.all([
      this.client.send('Network.setCacheDisabled', { cacheDisabled: on }),
      on || this.emulation.credentials
        ? this.client.send('Fetch.enable', { handleAuthRequests: Boolean(this.emulation.credentials), patterns: on ? [{ urlPattern: '*', requestStage: 'Request' }] : [] })
        : this.client.send('Fetch.disable'),
    ])
  }
  async fulfill({ id }: Paused, { status, headers, body }: FulfillInfo) {
    await this.client.send('Fetch.fulfillRequest', { requestId: id, responseCode: status, responseHeaders: headers, body: body.toString('base64') }).catch(released)
  }
  async proceed({ id }: Paused, { url, method, headers, postData }: ContinueInfo) {
    await this.client.send('Fetch.continueRequest', { requestId: id, url, method, headers: headers && Object.entries(headers).map(([name, value]) => ({ name, value: String(value) })), postData: postData?.toString('base64') }).catch(released)
  }
  async abort({ id }: Paused, reason: string) { await this.client.send('Fetch.failRequest', { requestId: id, errorReason: abortReasons[reason] ?? 'Failed' }).catch(released) }
  async body(requestId: string) {
    const { body, base64Encoded } = await this.client.send('Network.getResponseBody', { requestId })
    return Buffer.from(body, base64Encoded ? 'base64' : 'utf8')
  }

  private async addScript(source: string) { return (await this.client.send('Page.addScriptToEvaluateOnNewDocument', { source })).identifier as string }
  async setInitScripts(sources: string[]) {
    const before = this.scripts
    this.scripts = [...sources]
    if (!this.started) return
    // Scripts run in the order they were added, so everything after the first change is added again.
    let same = 0
    while (same < before.length && before[same] === sources[same]) same++
    const stale = this.scriptIds.splice(same)
    const added = sources.slice(same).map((source) => this.addScript(source))
    this.scriptIds.push(...added)
    await Promise.all([...stale.map(async (id) => this.client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: await id })), ...added])
  }
  async addBinding(name: string) { await this.client.send('Runtime.addBinding', { name }) }
  async setFileChooser(on: boolean) { await this.client.send('Page.setInterceptFileChooserDialog', { enabled: on }) }
  async contentFrameId(objectId: string) {
    const { node } = await this.client.send('DOM.describeNode', { objectId })
    return node.frameId as string | undefined
  }
  async setFiles(objectId: string, files: string[]) { await this.client.send('DOM.setFileInputFiles', { objectId, files }) }
  async adoptNode(executionContextId: number, backendNodeId: number) { return (await this.client.send('DOM.resolveNode', { backendNodeId, executionContextId })).object as Remote }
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
    const { sessionId } = await this.browser.send('Target.attachToTarget', { targetId: this.targetId, flatten: true })
    const session = this.browser.addSession(sessionId)
    return {
      send: (method: string, params?: Json) => session.send(method, params),
      on: (name: string, handler: (params: any) => void) => session.on(name, handler),
      detach: async () => { await this.browser.send('Target.detachFromTarget', { sessionId }).catch(() => {}); this.browser.dropSession(sessionId) },
    }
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
