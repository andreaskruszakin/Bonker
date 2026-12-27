import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, extname } from 'node:path'
import type { Certificate, ContextDriver, Cookie, Header, Login, Paused, RequestInfo, ResponseEnd, ResponseInfo, ResponseTiming } from '../engine/driver.ts'
import { http } from './builtin.ts'
import { send, type Answer, type Identity, type Proxy, type Sending, type Timing } from './send.ts'
import { atMost, deadline, Emitter, resolveUrl, TimeoutError, urlMatches, within, type EventOptions, type UrlMatch } from './util.ts'
import type { Frame } from './frame.ts'
import type { Page } from './page.ts'

const mimes: Record<string, string> = {
  '.html': 'text/html', '.htm': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.txt': 'text/plain', '.md': 'text/markdown', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.xml': 'application/xml', '.csv': 'text/csv', '.zip': 'application/zip', '.wasm': 'application/wasm',
}
export const mimeOf = (path: string) => mimes[extname(path).toLowerCase()] ?? 'application/octet-stream'
/** The ending a file of this type gets. */
export const extensionOf = (type: string) => { const plain = type.split(';')[0]!.trim().toLowerCase(); return Object.entries(mimes).find(([, mime]) => mime === plain)?.[0] ?? (plain === 'application/javascript' ? '.js' : '.dat') }
const joined = (headers: Header[]) => { const out: Record<string, string> = {}; for (const { name, value } of headers) { const key = name.toLowerCase(); out[key] = key in out ? `${out[key]}${key === 'set-cookie' ? '\n' : ', '}${value}` : value } return out }
/** The size of a header block as HTTP/1.1 writes it: a first line, one line per header, an empty line. */
const blockSize = (first: string, headers: Header[]) => first.length + 4 + headers.reduce((sum, { name, value }) => sum + name.length + value.length + 4, 0)
const parseJson = (text: string) => { try { return JSON.parse(text) } catch (error) { throw new Error(`${(error as Error).message}\nBody: ${text.slice(0, 300)}`) } }

export class Request {
  /** @internal */ _response?: Response
  /** @internal */ _failure?: string
  /** @internal */ _from?: Request
  /** @internal */ _to?: Request
  /** @internal */ _finished = false
  /** @internal */ _announced = false
  /** @internal */ _end?: ResponseEnd
  /** @internal */ readonly _done: Promise<void>
  /** @internal */ _settle!: () => void
  /** @internal */ readonly _answered: Promise<void>
  /** @internal */ _answer!: () => void
  /** @internal */ constructor(readonly _page: Page, readonly _info: RequestInfo, private readonly _frame: Frame | undefined) {
    this._done = new Promise((resolve) => { this._settle = resolve })
    this._answered = new Promise((resolve) => { this._answer = resolve })
  }
  url() { return this._info.url }
  method() { return this._info.method }
  headers(): Record<string, string> { return { ...this._info.headers } }
  async allHeaders() { return joined(await this.headersArray()) }
  async headersArray(): Promise<Header[]> { return (await this._wire('request')) ?? Object.entries(this._info.headers).map(([name, value]) => ({ name, value })) }
  async headerValue(name: string) { return (await this.allHeaders())[name.toLowerCase()] ?? null }
  private readonly raw: { request?: Header[]; response?: Header[] } = {}
  private heard!: () => void
  private readonly complete = new Promise<void>((resolve) => { this.heard = resolve })
  /** @internal */ _setRaw(side: 'request' | 'response', headers: Header[]) { this.raw[side] = headers; if (this.raw.request && this.raw.response) this.heard() }
  /** Headers as they were sent. The browser reports them apart from the request, and a little later.
   * @internal */
  async _wire(side: 'request' | 'response'): Promise<Header[] | undefined> {
    if (!this.raw[side]) { const response = await this.response(); if (response?._info.raw && !this.raw[side]) await atMost(this.complete, 500) }
    return this.raw[side]
  }
  postData() { return this._info.postData?.toString('utf8') ?? null }
  postDataBuffer() { return this._info.postData ?? null }
  postDataJSON(): any {
    const text = this.postData()
    if (text === null) return null
    if ((this._info.headers['content-type'] ?? '').includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(text))
    try { return JSON.parse(text) } catch { throw new Error(`POST data is not a valid JSON object: ${text}`) }
  }
  resourceType() { return this._info.resourceType }
  isNavigationRequest() { return this._info.documentId !== undefined }
  frame(): Frame { if (!this._frame) throw new Error('Request has no frame'); return this._frame }
  failure() { return this._failure === undefined ? null : { errorText: this._failure } }
  redirectedFrom() { return this._from ?? null }
  redirectedTo() { return this._to ?? null }
  serviceWorker() { return null }
  existingResponse(): Response | null { return this._response ?? null }
  async response(): Promise<Response | null> { await Promise.race([this._answered, this._done, this._page._gone.promise]); return this._response ?? null }
  timing() {
    const none: ResponseTiming = { domainLookupStart: -1, domainLookupEnd: -1, connectStart: -1, secureConnectionStart: -1, connectEnd: -1, requestStart: -1, responseStart: -1 }
    return { startTime: this._info.time, ...none, ...this._response?._info.timing, responseEnd: this._ended }
  }
  /** @internal */ _ended = -1
  async sizes() {
    const response = await this.response()
    if (!response) throw new Error('Unable to fetch sizes for failed request')
    await response.finished()
    const body = this._end?.bodySize ?? (await response.body().catch(() => Buffer.alloc(0))).length
    return {
      requestBodySize: this._info.postData?.length ?? 0, requestHeadersSize: blockSize(`${this.method()} ${new URL(this.url()).pathname} HTTP/1.1`, await this.headersArray()),
      responseBodySize: body, responseHeadersSize: this._end?.headersSize ?? blockSize(`HTTP/1.1 ${response.status()} ${response.statusText()}`, await response.headersArray()),
    }
  }
}

export class Response {
  private stored?: Promise<Buffer>
  /** @internal */ constructor(readonly _request: Request, readonly _info: ResponseInfo) {}
  url() { return this._info.url }
  status() { return this._info.status }
  statusText() { return this._info.statusText || http().STATUS_CODES[this._info.status] || '' }
  ok() { return this._info.status === 0 || (this._info.status >= 200 && this._info.status <= 299) }
  headers(): Record<string, string> { return { ...this._info.headers } }
  async allHeaders() { return joined(await this.headersArray()) }
  async headersArray(): Promise<Header[]> { return (await this._request._wire('response')) ?? Object.entries(this._info.headers).flatMap(([name, value]) => value.split('\n').map((part) => ({ name, value: part }))) }
  async headerValue(name: string) { return (await this.allHeaders())[name.toLowerCase()] ?? null }
  async headerValues(name: string) { return (await this.headersArray()).filter((header) => header.name.toLowerCase() === name.toLowerCase()).map(({ value }) => value) }
  request() { return this._request }
  frame() { return this._request.frame() }
  fromServiceWorker() { return Boolean(this._info.fromServiceWorker) }
  /** Chromium says these with the answer, WebKit once the answer is complete. */
  private async late<K extends keyof ResponseEnd>(name: K): Promise<ResponseEnd[K] | null> { if (this._info[name as keyof ResponseInfo] === undefined) await this.finished(); return (this._info[name as keyof ResponseInfo] as ResponseEnd[K]) ?? this._request._end?.[name] ?? null }
  async serverAddr() { return this.late('remoteAddress') }
  async securityDetails(): Promise<Certificate | null> { return this.url().startsWith('https:') ? ((await this.late('certificate')) ?? null) : null }
  async httpVersion(): Promise<string> {
    const version = await this.late('protocol')
    return !version || /^http\/1\.1$/i.test(version) ? 'HTTP/1.1' : /^h2$/i.test(version) ? 'HTTP/2.0' : version
  }
  async finished(): Promise<null | Error> { await Promise.race([this._request._done, this._request._page._gone.promise]); return this._request._failure === undefined ? null : new Error(this._request._failure) }
  body(): Promise<Buffer> {
    this.stored ??= (async () => {
      if (this._info.status >= 300 && this._info.status <= 399) throw new Error('Response body is unavailable for redirect responses')
      await this.finished()
      return this._request._page.driver.body(this._info.id)
    })()
    return this.stored
  }
  async text() { return (await this.body()).toString('utf8') }
  async json(): Promise<any> { return parseJson(await this.text()) }
}

export type FulfillOptions = { status?: number; headers?: Record<string, string>; contentType?: string; body?: string | Buffer; json?: unknown; path?: string; response?: APIResponse }
export type ContinueOptions = { url?: string; method?: string; headers?: Record<string, string>; postData?: string | Buffer | unknown }

/** One intercepted request, waiting for the test to decide what happens to it. */
export class Route {
  /** @internal */ _handled?: (kind: 'done' | 'fallback') => void
  private answered = false
  private changes: ContinueOptions = {}
  /** @internal */ constructor(private readonly _page: Page, private readonly _request: Request, private readonly _paused: Paused) {}
  request() { return this._request }
  private claim() { if (this.answered) throw new Error('Route is already handled!'); this.answered = true }
  private async finish(work: Promise<void>) {
    // The page may leave before the answer arrives. That is not the test's mistake.
    try { await work } catch (error) { if (!/already been processed|closed|Invalid InterceptionId|Invalid state|not found|Missing|No request|resource/i.test((error as Error).message)) throw error } finally { this._handled?.('done') }
  }
  async fulfill({ status, headers = {}, contentType, body, json, path, response }: FulfillOptions = {}) {
    this.claim()
    let content = Buffer.alloc(0)
    let all: Record<string, string> = {}
    if (response) { all = { ...response.headers() }; delete all['content-encoding']; delete all['content-length']; status ??= response.status(); if (body === undefined && json === undefined && path === undefined) content = Buffer.from(await response.body()) }
    for (const [name, value] of Object.entries(headers)) all[name.toLowerCase()] = String(value)
    if (json !== undefined) { content = Buffer.from(JSON.stringify(json)); all['content-type'] ??= 'application/json' } else if (path !== undefined) { content = await readFile(path); all['content-type'] ??= mimeOf(path) } else if (body !== undefined) content = Buffer.from(body as string)
    if (contentType) all['content-type'] = contentType
    all['content-length'] = String(content.length)
    // A mocked answer to another origin would otherwise be refused by the page's own CORS check.
    const origin = this._paused.headers.origin
    if (origin && !all['access-control-allow-origin'] && !response) { try { if (new URL(this._paused.url).origin !== origin) { all['access-control-allow-origin'] = origin; all['access-control-allow-credentials'] = 'true'; all.vary = 'Origin' } } catch { /* no usable origin */ } }
    await this._page._inOrder()
    await this.finish(this._page.driver.fulfill(this._paused, { status: status ?? 200, headers: Object.entries(all).flatMap(([name, value]) => (name === 'set-cookie' ? value.split('\n') : [value]).map((part) => ({ name, value: part }))), body: content, fallbackType: Buffer.isBuffer(body) ? 'application/octet-stream' : 'text/plain' }))
  }
  /** A page that was on its way to one address goes to another, as if the server had sent it there.
   * @internal */
  async _redirect(url: string) {
    if (this._page.context().browser()!.browserType().name() === 'chromium') return this.fulfill({ status: 302, headers: { location: url } })
    this.claim()
    await this._page._moveOn(this._request, url)
    this._handled?.('done')
  }
  async abort(reason = 'failed') { this.claim(); await this._page._inOrder(); await this.finish(this._page.driver.abort(this._paused, reason)) }
  private merged(options: ContinueOptions) {
    const all = { ...this.changes, ...options }
    const postData = all.postData === undefined ? undefined : Buffer.isBuffer(all.postData) ? all.postData : Buffer.from(typeof all.postData === 'string' ? all.postData : JSON.stringify(all.postData))
    return { url: all.url, method: all.method, headers: all.headers, postData }
  }
  async continue(options: ContinueOptions = {}) { this.claim(); await this._page._inOrder(); await this.finish(this._page.driver.proceed(this._paused, this.merged(options))) }
  async fallback(options: ContinueOptions = {}) {
    if (this.answered) throw new Error('Route is already handled!')
    this.changes = { ...this.changes, ...options }
    if (options.headers) this._request._info.headers = Object.fromEntries(Object.entries(options.headers).map(([name, value]) => [name.toLowerCase(), value]))
    if (options.url) this._request._info.url = options.url
    if (options.method) this._request._info.method = options.method
    if (options.postData !== undefined) this._request._info.postData = this.merged({}).postData
    this._handled?.('fallback')
  }
  async fetch(options: ContinueOptions & { maxRedirects?: number; maxRetries?: number; timeout?: number } = {}): Promise<APIResponse> {
    const { url, method, headers, postData } = this.merged(options)
    return this._page.context().request.fetch(url ?? this._request.url(), { method: method ?? this._request.method(), headers: headers ?? this._request.headers(), data: postData ?? this._request.postDataBuffer() ?? undefined, maxRedirects: options.maxRedirects, maxRetries: options.maxRetries, timeout: options.timeout })
  }
  /** @internal */ get _answeredAlready() { return this.answered }
}

export type RouteHandler = (route: Route, request: Request) => unknown
export type RouteEntry = { match: UrlMatch; handler: RouteHandler; left: number; /** Calls to the handler that have not ended. */ busy: Set<Promise<unknown>>; /** Its errors no longer count. */ quiet?: boolean }
export const routeEntry = (match: UrlMatch, handler: RouteHandler, times = Infinity): RouteEntry => ({ match, handler, left: times, busy: new Set() })
export type StopBehavior = 'wait' | 'ignoreErrors' | 'default'
/** Takes every route off a list, and does what `behavior` says about the handlers still running. */
export async function stopRoutes(list: RouteEntry[], behavior: StopBehavior | undefined) {
  const gone = list.splice(0)
  if (behavior === 'ignoreErrors') for (const entry of gone) entry.quiet = true
  return () => (behavior === 'wait' ? Promise.allSettled(gone.flatMap((entry) => [...entry.busy])).then(() => {}) : Promise.resolve())
}
/** Runs the newest matching handler first, and moves on when one falls back. */
export async function runRoutes(route: Route, request: Request, entries: RouteEntry[][], baseURL: string | undefined): Promise<boolean> {
  for (const list of entries) {
    for (const entry of [...list].reverse()) {
      if (!list.includes(entry) || !urlMatches(baseURL, request.url(), entry.match)) continue
      if (--entry.left <= 0) list.splice(list.indexOf(entry), 1)
      const outcome = await new Promise<'done' | 'fallback'>((resolve, reject) => {
        route._handled = resolve
        const call = Promise.resolve().then(() => entry.handler(route, request))
        entry.busy.add(call)
        call.then(() => {}, (error) => { if (entry.quiet) resolve('fallback'); else reject(error) }).finally(() => entry.busy.delete(call))
      })
      if (outcome === 'done') return true
    }
  }
  return false
}

export class WebSocket extends Emitter {
  private closed = false
  /** @internal */ constructor(private readonly _url: string, readonly _page: Page) { super() }
  url() { return this._url }
  isClosed() { return this.closed }
  /** @internal */ _close() { this.closed = true; this.emit('close', this) }
  async waitForEvent(name: string, options?: EventOptions) { return this._page._waitForEvent(this, name, options) }
}

// ---- requests made from the test itself, sharing the browser's cookies

export type FetchOptions = {
  method?: string; headers?: Record<string, string>; data?: unknown; form?: Record<string, string | number | boolean> | FormData; multipart?: Record<string, unknown> | FormData; params?: Record<string, string | number | boolean> | URLSearchParams | string
  timeout?: number; failOnStatusCode?: boolean; ignoreHTTPSErrors?: boolean; maxRedirects?: number; maxRetries?: number
}
export type RequestContextOptions = { baseURL?: string; extraHTTPHeaders?: Record<string, string>; httpCredentials?: Login | Login[]; ignoreHTTPSErrors?: boolean; userAgent?: string; timeout?: number; storageState?: string | { cookies: Cookie[] }; failOnStatusCode?: boolean; maxRedirects?: number; proxy?: Proxy; clientCertificates?: ClientCertificate[] }
export type ClientCertificate = { origin: string; certPath?: string; cert?: Buffer; keyPath?: string; key?: Buffer; pfxPath?: string; pfx?: Buffer; passphrase?: string }
const identityOf = async ({ certPath, cert, keyPath, key, pfxPath, pfx, passphrase }: ClientCertificate): Promise<Identity> => ({ cert: cert ?? (certPath ? await readFile(certPath) : undefined), key: key ?? (keyPath ? await readFile(keyPath) : undefined), pfx: pfx ?? (pfxPath ? await readFile(pfxPath) : undefined), passphrase })
export const logins = (given: Login | Login[] | null | undefined): Login[] => (!given ? [] : Array.isArray(given) ? given : [given])
export const loginFor = (all: Login[] | undefined, origin: string) => all?.find((login) => !login.origin || login.origin.toLowerCase().replace(/\/$/, '') === origin.toLowerCase())

export class APIResponse {
  /** @internal */ constructor(private readonly _url: string, private readonly _answer: Answer) {}
  private get _headers() { return this._answer.headers }
  private get _status() { return this._answer.status }
  private get _body() { if (this.disposed) throw new Error('Response has been disposed'); return this._answer.body }
  private disposed = false
  url() { return this._url }
  status() { return this._status }
  statusText() { return this._answer.statusText }
  async serverAddr() { return this._answer.address ?? null }
  async securityDetails(): Promise<Certificate | null> { return this._answer.certificate ?? null }
  timing(): Timing { return this._answer.timing }
  ok() { return this._status >= 200 && this._status <= 299 }
  headers(): Record<string, string> { return joined(this._headers) }
  headersArray() { return this._headers }
  async body() { return this._body }
  async text() { return this._body.toString('utf8') }
  async json(): Promise<any> { return parseJson(await this.text()) }
  async dispose() { this.disposed = true }
  async [Symbol.asyncDispose]() { await this.dispose() }
}

const cookieFits = (cookie: Cookie, url: URL) => {
  const host = url.hostname
  const domain = cookie.domain.replace(/^\./, '')
  const local = host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1'
  return (host === domain || (cookie.domain.startsWith('.') && host.endsWith(`.${domain}`))) && (url.pathname === cookie.path || url.pathname.startsWith(cookie.path.endsWith('/') ? cookie.path : `${cookie.path}/`)) && (!cookie.secure || url.protocol === 'https:' || local) && (cookie.expires === -1 || cookie.expires * 1000 > Date.now())
}
export function parseCookie(line: string, url: URL): Cookie {
  const [pair = '', ...attributes] = line.split(';').map((part) => part.trim())
  const at = pair.indexOf('=')
  const slash = url.pathname.lastIndexOf('/')
  const cookie: Cookie = { name: pair.slice(0, at), value: pair.slice(at + 1), domain: url.hostname, path: slash > 0 ? url.pathname.slice(0, slash) : '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' }
  for (const attribute of attributes) {
    const [name = '', value = ''] = attribute.split(/=(.*)/s)
    switch (name.toLowerCase()) {
      case 'domain': if (value) cookie.domain = value.startsWith('.') ? value : `.${value}`; break
      case 'path': if (value.startsWith('/')) cookie.path = value; break
      case 'expires': if (cookie.expires === -1 && !Number.isNaN(Date.parse(value))) cookie.expires = Date.parse(value) / 1000; break
      case 'max-age': cookie.expires = Number(value) > 0 ? Date.now() / 1000 + Number(value) : 0; break
      case 'httponly': cookie.httpOnly = true; break
      case 'secure': cookie.secure = true; break
      case 'samesite': cookie.sameSite = (value[0]!.toUpperCase() + value.slice(1).toLowerCase()) as Cookie['sameSite']; break
    }
  }
  return cookie
}

export class APIRequestContext {
  private jar: Cookie[] = []
  private ended?: string
  /** Told about every request that was sent, for a HAR.
   * @internal */
  _sent?: (url: URL, sending: Sending, answer: Answer) => void
  /** @internal */ constructor(private readonly _options: () => RequestContextOptions, private readonly _browser?: ContextDriver) {
    const state = _options().storageState
    if (state && typeof state === 'object') this.jar = [...state.cookies]
  }
  private async cookies(url: URL) { return (this._browser ? await this._browser.cookies() : this.jar).filter((cookie) => cookieFits(cookie, url)) }
  private async store(cookies: Cookie[]) {
    if (!cookies.length) return
    if (this._browser) return this._browser.setCookies(cookies)
    for (const cookie of cookies) { this.jar = this.jar.filter((old) => !(old.name === cookie.name && old.domain === cookie.domain && old.path === cookie.path)); if (cookie.expires === -1 || cookie.expires * 1000 > Date.now()) this.jar.push(cookie) }
  }
  async fetch(target: string | Request, options: FetchOptions = {}): Promise<APIResponse> {
    if (this.ended !== undefined) throw new Error(`apiRequestContext.fetch: ${this.ended}`)
    const context = this._options()
    const from = typeof target === 'string' ? undefined : target
    let url = new URL(resolveUrl(context.baseURL, from ? from.url() : (target as string)))
    const { params } = options
    if (params) for (const [name, value] of typeof params === 'string' || params instanceof URLSearchParams ? new URLSearchParams(params) : Object.entries(params)) url.searchParams.append(name, String(value))
    let method = (options.method ?? from?.method() ?? 'GET').toUpperCase()
    const headers: Record<string, string> = { 'user-agent': context.userAgent ?? 'Bonker', accept: '*/*', 'accept-encoding': 'gzip, deflate, br' }
    for (const [name, value] of Object.entries({ ...context.extraHTTPHeaders, ...from?.headers(), ...options.headers })) if (value !== undefined) headers[name.toLowerCase()] = String(value)
    let body: Buffer | undefined
    if (options.data !== undefined) {
      const { data } = options
      if (Buffer.isBuffer(data)) { body = data; headers['content-type'] ??= 'application/octet-stream' } else if (typeof data === 'string' && !/json/.test(headers['content-type'] ?? '')) { body = Buffer.from(data); headers['content-type'] ??= /^\s*[[{"]/.test(data) ? 'application/json' : 'application/octet-stream' } else {
        body = Buffer.from(typeof data === 'string' && isJson(data) ? data : JSON.stringify(data))
        headers['content-type'] ??= 'application/json'
      }
    } else if (options.form) {
      body = Buffer.from(new URLSearchParams(options.form instanceof FormData ? ([...options.form] as [string, string][]) : Object.entries(options.form).map(([name, value]) => [name, String(value)])).toString())
      headers['content-type'] = 'application/x-www-form-urlencoded'
    } else if (options.multipart) {
      const form = options.multipart instanceof FormData ? options.multipart : new FormData()
      if (!(options.multipart instanceof FormData)) for (const [name, value] of Object.entries(options.multipart)) { const file = value as { name: string; mimeType: string; buffer: Buffer }; if (file && typeof file === 'object' && 'buffer' in file) form.append(name, new Blob([new Uint8Array(file.buffer)], { type: file.mimeType }), file.name); else form.append(name, String(value)) }
      const packed = new globalThis.Response(form)
      body = Buffer.from(await packed.arrayBuffer())
      headers['content-type'] = packed.headers.get('content-type')!
    } else if (from?.postDataBuffer()) body = from.postDataBuffer()!
    const limit = deadline(options.timeout, context.timeout ?? 30_000)
    const insecure = options.ignoreHTTPSErrors ?? context.ignoreHTTPSErrors
    const most = options.maxRedirects ?? context.maxRedirects ?? 20
    let retries = options.maxRetries ?? 0
    let asked = false
    for (let hops = most; ; hops--) {
      const cookies = await this.cookies(url)
      const sent = { ...headers }
      if (cookies.length && !sent.cookie) sent.cookie = cookies.map(({ name, value }) => `${name}=${value}`).join('; ')
      const login = loginFor(logins(context.httpCredentials), url.origin)
      if (login && !sent.authorization && (asked || login.send === 'always')) sent.authorization = `Basic ${Buffer.from(`${login.username}:${login.password}`).toString('base64')}`
      if (body) sent['content-length'] = String(body.length)
      const current = url
      const certificate = context.clientCertificates?.find(({ origin }) => new URL(origin).origin === current.origin)
      const stop = new AbortController()
      const sending: Sending = { method, headers: sent, body, insecure, proxy: context.proxy, identity: certificate && (await identityOf(certificate)), signal: stop.signal }
      let response: Answer
      try { response = await within(send(url, sending), limit, () => `apiRequestContext.fetch: Request timed out after ${limit.limit}ms`) } catch (error) {
        stop.abort()
        if (error instanceof TimeoutError) throw error
        if ((error as NodeJS.ErrnoException).code === 'ECONNRESET' && retries-- > 0) { hops++; continue }
        throw new Error(`apiRequestContext.fetch: ${(error as Error).message || (error as NodeJS.ErrnoException).code}`)
      }
      this._sent?.(url, sending, response)
      await this.store(response.headers.filter(({ name }) => name.toLowerCase() === 'set-cookie').map(({ value }) => parseCookie(value, current)))
      if (response.status === 401 && login && !asked && !sent.authorization && response.headers.some(({ name, value }) => name.toLowerCase() === 'www-authenticate' && /^\s*basic/i.test(value))) { asked = true; hops++; continue }
      const location = response.headers.find(({ name }) => name.toLowerCase() === 'location')?.value
      if ([301, 302, 303, 307, 308].includes(response.status) && location && most !== 0) {
        if (hops <= 0) throw new Error('apiRequestContext.fetch: Max redirect count exceeded')
        if (response.status === 303 || (response.status < 303 && method === 'POST')) { method = 'GET'; body = undefined; delete headers['content-type']; delete headers['content-length'] }
        const next = new URL(location, url)
        if (next.origin !== url.origin) { delete headers.authorization; asked = false }
        url = next
        continue
      }
      const result = new APIResponse(url.href, response)
      if ((options.failOnStatusCode ?? context.failOnStatusCode) && !result.ok()) throw new Error(`apiRequestContext.fetch: ${response.status} ${result.statusText()}\n${(await result.text()).slice(0, 1000)}`)
      return result
    }
  }
  get(url: string, options?: FetchOptions) { return this.fetch(url, { ...options, method: 'GET' }) }
  post(url: string, options?: FetchOptions) { return this.fetch(url, { ...options, method: 'POST' }) }
  put(url: string, options?: FetchOptions) { return this.fetch(url, { ...options, method: 'PUT' }) }
  patch(url: string, options?: FetchOptions) { return this.fetch(url, { ...options, method: 'PATCH' }) }
  delete(url: string, options?: FetchOptions) { return this.fetch(url, { ...options, method: 'DELETE' }) }
  head(url: string, options?: FetchOptions) { return this.fetch(url, { ...options, method: 'HEAD' }) }
  async storageState({ path }: { path?: string } = {}) {
    const state = { cookies: this._browser ? await this._browser.cookies() : this.jar, origins: [] }
    if (path) { await mkdir(dirname(path), { recursive: true }); await writeFile(path, JSON.stringify(state, null, 2)) }
    return state
  }
  async dispose({ reason }: { reason?: string } = {}) { this.ended = reason ?? 'Request context disposed.' }
  async [Symbol.asyncDispose]() { await this.dispose() }
}
const isJson = (text: string) => { try { JSON.parse(text); return true } catch { return false } }

export type FilePayload = { name: string; mimeType: string; buffer: Buffer }
export const payloadOf = async (path: string): Promise<FilePayload> => ({ name: basename(path), mimeType: mimeOf(path), buffer: await readFile(path) })
export { TimeoutError }
