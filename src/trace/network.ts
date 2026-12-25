// What a context sent and received, in the shape of a HAR file, which is what a trace keeps it in.
import type { BrowserContext } from '../api/context.ts'
import type { APIResponse, FetchOptions, Request } from '../api/network.ts'
import { sleep } from '../api/util.ts'
import { fromWall, idOf, type Bundle } from './bundle.ts'

type Pair = { name: string; value: string }
type Entry = { har: any; sent?: Buffer; body?: Buffer }
const pairs = (headers: Record<string, string>): Pair[] => Object.entries(headers).flatMap(([name, value]) => String(value).split('\n').map((part) => ({ name, value: part })))
const cookies = (header: string | undefined): Pair[] => (header ? header.split(';').map((part) => { const [name = '', value = ''] = part.trim().split(/=(.*)/s); return { name, value } }) : [])
const query = (url: string): Pair[] => { try { return [...new URL(url).searchParams].map(([name, value]) => ({ name, value })) } catch { return [] } }
/** What a route handler did with a request, for the viewer's own badge. */
export const routed = new WeakMap<Request, '_wasFulfilled' | '_wasAborted' | '_wasContinued'>()

const blank = (method: string, url: string, headers: Record<string, string>, at: number, sent: Buffer | undefined) => ({
  startedDateTime: new Date(at).toISOString(), time: -1,
  request: {
    method, url, httpVersion: 'HTTP/1.1', cookies: cookies(headers.cookie), headers: pairs(headers), queryString: query(url), headersSize: -1, bodySize: sent?.length ?? 0,
    ...(sent && { postData: { mimeType: headers['content-type'] ?? 'application/octet-stream', params: [], text: '' } }),
  },
  // -1 is a request still on its way, which is how it stays when the trace ends first.
  response: { status: -1, statusText: '', httpVersion: 'HTTP/1.1', cookies: [], headers: [] as Pair[], content: { size: -1, mimeType: 'x-unknown' } as any, headersSize: -1, bodySize: -1, redirectURL: '', _transferSize: -1 } as any,
  cache: {}, timings: { send: -1, wait: -1, receive: -1 } as any, _monotonicTime: fromWall(at),
})

const known = new WeakMap<BrowserContext, Network>()
/** One per context, for as long as the context lives: a page opened before all tests is drawn in the last one with the style sheet it fetched in the first. */
export class Network {
  private readonly entries = new Map<object, Entry>()
  private readonly jobs = new Set<Promise<void>>()
  static of(context: BrowserContext) { let found = known.get(context); if (!found) known.set(context, found = new Network(context)); return found }
  private constructor(context: BrowserContext) {
    context.on('request', (request: Request) => this.sent(request))
    context.on('response', (request: { request(): Request }) => this.answered(request.request()))
    for (const name of ['requestfinished', 'requestfailed']) context.on(name, (request: Request) => this.ended(request))
  }
  private sent(request: Request) {
    const { _info: info } = request
    const har: any = blank(info.method, info.url, info.headers, info.time, info.postData)
    har._resourceType = info.resourceType
    try { har._frameref = idOf(request.frame(), 'frame'); har.pageref = idOf(request._page, 'page') } catch { /* a request without a frame belongs to the context */ }
    this.entries.set(request, { har, sent: info.postData })
    const from = request.redirectedFrom()
    if (from) { const before = this.entries.get(from); if (before) before.har.response.redirectURL = info.url }
  }
  private answered(request: Request) {
    const entry = this.entries.get(request)
    const response = request._response
    if (!entry || !response) return
    const headers = response.headers()
    Object.assign(entry.har.response, { status: response.status(), statusText: response.statusText(), headers: pairs(headers) })
    entry.har.response.content.mimeType = headers['content-type'] ?? 'x-unknown'
    if (response._info.remoteAddress) { entry.har.serverIPAddress = response._info.remoteAddress.ipAddress; entry.har._serverPort = response._info.remoteAddress.port }
  }
  private ended(request: Request) {
    const entry = this.entries.get(request)
    if (!entry) return
    const { har } = entry
    const how = routed.get(request)
    if (how) har[how] = true
    const timing = request.timing()
    const between = (from: number, to: number) => (from >= 0 && to >= from ? to - from : -1)
    har.timings = { dns: between(timing.domainLookupStart, timing.domainLookupEnd), connect: between(timing.connectStart, timing.connectEnd), ssl: between(timing.secureConnectionStart, timing.connectEnd), send: 0, wait: between(timing.requestStart, timing.responseStart), receive: between(timing.responseStart, timing.responseEnd) }
    har.time = Math.max(0, request._ended >= 0 ? request._ended : Date.now() - request._info.time)
    const failure = request.failure()
    if (failure) { har.response._failureText = failure.errorText; return }
    const response = request._response
    // Scripts never run in a snapshot, and with sound and film they are most of the bytes.
    if (!response || request.redirectedTo() || ['script', 'media'].includes(request.resourceType())) return
    this.job(response.body().then((body) => { entry.body = body; har.response.content.size = har.response.bodySize = body.length }, () => {}))
  }
  private job(work: Promise<void>) { this.jobs.add(work); void work.finally(() => this.jobs.delete(work)) }
  /** A call made from the test with `request`, which no browser sees. */
  api(method: string, url: string, options: FetchOptions, at: number, response: APIResponse | undefined, took: number, error?: Error) { this.entries.set({}, apiEntry(method, url, options, at, response, took, error)) }
  /** Bodies still being read. They need the page, so this comes before the page is closed. */
  async settle(most = 2000) { if (this.jobs.size) await Promise.race([Promise.all(this.jobs), sleep(most)]) }
  lines(bundle: Bundle, since = -Infinity) { return linesOf([...this.entries.values()].filter(({ har }) => har._monotonicTime >= since), bundle) }
}

export function apiEntry(method: string, url: string, options: FetchOptions, at: number, response: APIResponse | undefined, took: number, error?: Error): Entry {
  const { data } = options
  const sent = data === undefined ? undefined : Buffer.isBuffer(data) ? data : Buffer.from(typeof data === 'string' ? data : JSON.stringify(data))
  const headers = Object.fromEntries(Object.entries(options.headers ?? {}).map(([name, value]) => [name.toLowerCase(), String(value)]))
  if (sent && !headers['content-type'] && typeof data === 'object' && !Buffer.isBuffer(data)) headers['content-type'] = 'application/json'
  const har: any = blank(method, response?.url() ?? url, headers, at, sent)
  Object.assign(har, { time: took, _apiRequest: true, _resourceType: 'fetch', timings: { send: 0, wait: took, receive: 0 } })
  if (error) har.response._failureText = error.message
  const body = response && ((response as any)._body as Buffer)
  if (response) Object.assign(har.response, { status: response.status(), statusText: response.statusText(), headers: response.headersArray(), bodySize: body!.length, content: { size: body!.length, mimeType: response.headers()['content-type'] ?? 'x-unknown' } })
  return { har, sent, body }
}
/** Bodies are hashed here and not as they arrive, so a trace that is thrown away never pays for it. */
export function linesOf(entries: Iterable<Entry>, bundle: Bundle): string[] {
  return [...entries].sort((a, b) => a.har._monotonicTime - b.har._monotonicTime).map(({ har, sent, body }) => {
    if (sent?.length) { const text = sent.toString('utf8'); if (Buffer.from(text).equals(sent) && sent.length < 100_000) har.request.postData.text = text; else har.request.postData._sha1 = bundle.store(sent, har.request.postData.mimeType) }
    if (body?.length) har.response.content._sha1 = bundle.store(body, har.response.content.mimeType)
    return JSON.stringify({ type: 'resource-snapshot', snapshot: har })
  })
}
