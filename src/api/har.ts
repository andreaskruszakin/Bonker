// Recorded traffic: written from what a context sends, and played back in place of the network.
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import type { Cookie, Header } from '../engine/driver.ts'
import { readZip, writeZip } from '../media/zip.ts'
import { extensionOf, parseCookie, type Request, type Route } from './network.ts'
import type { Page } from './page.ts'
import type { Answer, Sending } from './send.ts'
import { sleep, urlMatches } from './util.ts'

type Body = { mimeType: string; text?: string; encoding?: string; _file?: string; _sha1?: string }
type HarHeader = { name: string; value: string }
type Entry = {
  pageref?: string; startedDateTime: string; time?: number; _apiRequest?: true
  request: { method: string; url: string; httpVersion?: string; headers: HarHeader[]; cookies?: object[]; queryString?: HarHeader[]; headersSize?: number; bodySize?: number; postData?: Body & { params?: HarHeader[] } }
  response: { status: number; statusText?: string; httpVersion?: string; headers: HarHeader[]; cookies?: object[]; content: Body & { size?: number }; redirectURL?: string; headersSize?: number; bodySize?: number; _transferSize?: number; _failureText?: string }
  cache?: object; timings?: Record<string, number>; serverIPAddress?: string; _serverPort?: number; _securityDetails?: object
}
type Log = { log: { version: string; creator: object; browser?: object; pages?: { startedDateTime: string; id: string; title: string; pageTimings: { onContentLoad: number; onLoad: number } }[]; entries: Entry[] } }

export type HarContent = 'omit' | 'embed' | 'attach'
export type RecordHar = { path: string; content?: HarContent; omitContent?: boolean; mode?: 'full' | 'minimal'; urlFilter?: string | RegExp }
export type RouteFromHar = { url?: string | RegExp; notFound?: 'abort' | 'fallback'; update?: boolean; updateContent?: 'embed' | 'attach'; updateMode?: 'full' | 'minimal' }

const isText = (type: string) => /^text\/|[/+](?:json|xml|javascript|ecmascript|x-javascript)\b|x-www-form-urlencoded|graphql/i.test(type)
const zipped = (path: string) => path.endsWith('.zip')
const valueOf = (headers: HarHeader[], name: string) => headers.find((header) => header.name.toLowerCase() === name)?.value

// ---- writing

const milliseconds = (from: number, to: number) => (from >= 0 && to >= 0 ? Math.max(0, to - from) : -1)
const cookieOf = ({ name, value, path, domain, expires, httpOnly, secure, sameSite }: Cookie) => ({ name, value, path, domain, ...(expires > 0 && { expires: new Date(expires * 1000).toISOString() }), httpOnly, secure, sameSite })

export class HarRecorder {
  private readonly entries: Entry[] = []
  private readonly pages = new Map<Page, { startedDateTime: string; id: string; title: string; pageTimings: { onContentLoad: number; onLoad: number } }>()
  private readonly byRequest = new Map<Request, Entry>()
  private readonly files = new Map<string, Buffer>()
  private readonly work = new Set<Promise<void>>()
  private readonly content: HarContent
  private readonly full: boolean
  constructor(private readonly options: RecordHar, private readonly baseURL: string | undefined, private readonly browser: { name: string; version: string }, /** Only this page, or all of the context. */ readonly only?: Page) {
    this.content = options.content ?? (options.omitContent ? 'omit' : zipped(options.path) ? 'attach' : 'embed')
    this.full = options.mode !== 'minimal'
  }
  private wants(url: string) { return /^https?:/.test(url) && urlMatches(this.baseURL, url, this.options.urlFilter) }
  private body(data: Buffer, mimeType: string): Body {
    if (this.content === 'omit') return { mimeType }
    if (this.content === 'attach') { const file = `${createHash('sha1').update(data).digest('hex')}${extensionOf(mimeType)}`; this.files.set(file, data); return { mimeType, _file: file } }
    return isText(mimeType) ? { mimeType, text: data.toString('utf8') } : { mimeType, text: data.toString('base64'), encoding: 'base64' }
  }
  private begin(url: string, method: string, headers: HarHeader[], sent: Buffer | null | undefined, time: number): Entry {
    const type = valueOf(headers, 'content-type') ?? 'application/octet-stream'
    const entry: Entry = {
      startedDateTime: new Date(time).toISOString(),
      request: { method, url, headers, ...(sent && { postData: { ...this.body(sent, type), ...(this.full && { params: /x-www-form-urlencoded/.test(type) ? [...new URLSearchParams(sent.toString())].map(([name, value]) => ({ name, value })) : [] }) } }) },
      response: { status: -1, headers: [], content: { mimeType: 'x-unknown' } },
      timings: { send: -1, wait: -1, receive: -1 },
    }
    if (this.full) {
      Object.assign(entry, { time: -1, cache: {} })
      Object.assign(entry.request, { httpVersion: 'HTTP/1.1', cookies: [], queryString: [...new URL(url).searchParams].map(([name, value]) => ({ name, value })), headersSize: -1, bodySize: sent?.length ?? 0 })
      Object.assign(entry.response, { statusText: '', httpVersion: 'HTTP/1.1', cookies: [], headersSize: -1, bodySize: -1, redirectURL: '' })
      entry.response.content.size = -1
    }
    this.entries.push(entry)
    return entry
  }
  private headers(entry: Entry, sent: Header[], got: Header[]) {
    entry.request.headers = sent
    entry.response.headers = got
    entry.response.content.mimeType = valueOf(got, 'content-type') ?? 'x-unknown'
    if (!this.full) return
    const url = new URL(entry.request.url)
    entry.request.cookies = (valueOf(sent, 'cookie') ?? '').split(';').map((pair) => pair.trim()).filter(Boolean).map((pair) => ({ name: pair.slice(0, pair.indexOf('=')), value: pair.slice(pair.indexOf('=') + 1) }))
    entry.response.cookies = got.filter(({ name }) => name.toLowerCase() === 'set-cookie').map(({ value }) => cookieOf(parseCookie(value, url)))
    entry.response.redirectURL = valueOf(got, 'location') ?? ''
  }
  private fill(entry: Entry, data: Buffer) { Object.assign(entry.response.content, this.body(data, entry.response.content.mimeType)); if (this.full) entry.response.content.size = data.length }

  /** Called for every event of every page. */
  heard(name: string, payload: unknown, page: Page) {
    if (this.only && this.only !== page) return
    const known = this.full ? this.page(page) : undefined
    if (known && (name === 'domcontentloaded' || name === 'load')) { known.pageTimings[name === 'load' ? 'onLoad' : 'onContentLoad'] = Date.now() - Date.parse(known.startedDateTime); this.later(page.title().then((title) => { known.title = title })) }
    if (name === 'request') {
      const request = payload as Request
      if (!this.wants(request.url())) return
      const entry = this.begin(request.url(), request.method(), Object.entries(request.headers()).map(([name, value]) => ({ name, value })), request.postDataBuffer(), request._info.time)
      if (known) entry.pageref = known.id
      this.byRequest.set(request, entry)
    } else if (name === 'requestfinished' || name === 'requestfailed') {
      const entry = this.byRequest.get(payload as Request)
      if (entry) this.later(this.end(payload as Request, entry))
    }
  }
  private page(page: Page) {
    let known = this.pages.get(page)
    if (!known) this.pages.set(page, known = { startedDateTime: new Date().toISOString(), id: `page@${this.pages.size + 1}`, title: '', pageTimings: { onContentLoad: -1, onLoad: -1 } })
    return known
  }
  private later(work: Promise<void>) { const held = work.catch(() => {}).finally(() => this.work.delete(held)); this.work.add(held) }
  private async end(request: Request, entry: Entry) {
    const response = request.existingResponse()
    const failure = request.failure()
    if (failure) entry.response._failureText = failure.errorText
    if (!response) return
    const redirect = response.status() >= 300 && response.status() < 400
    // The body goes first: the next document may already be on its way, and takes it along.
    const body = failure || redirect ? undefined : response.body().catch(() => undefined)
    entry.response.status = response.status()
    this.headers(entry, await request.headersArray(), await response.headersArray())
    const data = await body
    if (data) this.fill(entry, data)
    if (!this.full) return
    const [address, certificate, version, sizes] = await Promise.all([response.serverAddr(), response.securityDetails(), response.httpVersion(), failure ? undefined : request.sizes().catch(() => undefined)])
    const timing = request.timing()
    entry.response.statusText = response.statusText()
    entry.request.httpVersion = entry.response.httpVersion = version
    if (sizes) { entry.request.headersSize = sizes.requestHeadersSize; Object.assign(entry.response, { headersSize: sizes.responseHeadersSize, bodySize: sizes.responseBodySize, _transferSize: sizes.responseHeadersSize + sizes.responseBodySize }) }
    entry.timings = { dns: milliseconds(timing.domainLookupStart, timing.domainLookupEnd), connect: milliseconds(timing.connectStart, timing.connectEnd), ssl: milliseconds(timing.secureConnectionStart, timing.connectEnd), send: 0, wait: milliseconds(timing.requestStart, timing.responseStart), receive: milliseconds(timing.responseStart, timing.responseEnd) }
    entry.time = Object.entries(entry.timings).reduce((sum, [name, value]) => (name === 'ssl' || value < 0 ? sum : sum + value), 0)
    if (address) { entry.serverIPAddress = address.ipAddress; entry._serverPort = address.port }
    if (certificate) entry._securityDetails = certificate
  }
  /** A request the test made by itself, through `context.request`. */
  sent(url: URL, { method, headers, body }: Sending, answer: Answer) {
    if (this.only || !this.wants(url.href)) return
    const entry = this.begin(url.href, method, Object.entries(headers).map(([name, value]) => ({ name, value })), body, answer.timing.startTime)
    entry._apiRequest = true
    entry.response.status = answer.status
    this.headers(entry, entry.request.headers, answer.headers)
    this.fill(entry, answer.body)
    if (!this.full) return
    const { timing } = answer
    Object.assign(entry.response, { statusText: answer.statusText, httpVersion: answer.version, bodySize: answer.size })
    entry.timings = { dns: milliseconds(timing.domainLookupStart, timing.domainLookupEnd), connect: milliseconds(timing.connectStart, timing.connectEnd), ssl: milliseconds(timing.secureConnectionStart, timing.connectEnd), send: 0, wait: milliseconds(timing.requestStart, timing.responseStart), receive: milliseconds(timing.responseStart, timing.responseEnd) }
    entry.time = timing.responseEnd
    if (answer.address) { entry.serverIPAddress = answer.address.ipAddress; entry._serverPort = answer.address.port }
    if (answer.certificate) entry._securityDetails = answer.certificate
  }

  private saved = false
  async save() {
    if (this.saved) return
    this.saved = true
    // An answer that never ends is written without its body.
    await Promise.race([Promise.all(this.work), sleep(5000)])
    const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
    const log: Log = { log: { version: '1.2', creator: { name: 'Bonker', version }, browser: this.browser, ...(this.full && { pages: [...this.pages.values()] }), entries: this.entries } }
    const text = Buffer.from(JSON.stringify(log, null, 2))
    const { path } = this.options
    await mkdir(dirname(resolve(path)), { recursive: true })
    if (zipped(path)) return writeFile(path, writeZip(new Map([...this.files, ['har.har', text]])))
    await writeFile(path, text)
    await Promise.all([...this.files].map(([name, data]) => writeFile(join(dirname(path), name), data)))
  }
}

// ---- playing back

type Found = { status: number; headers: HarHeader[]; body: Buffer } | { redirect: string } | undefined

export class HarPlayer {
  private constructor(private readonly entries: Entry[], private readonly file: (name: string) => Promise<Buffer>) {}
  static async open(path: string): Promise<HarPlayer> {
    const data = await readFile(path)
    if (zipped(path)) {
      const files = readZip(data)
      const name = [...files.keys()].find((entry) => entry.endsWith('.har'))
      if (!name) throw new Error('Specified archive does not have a .har file')
      return new HarPlayer((JSON.parse(files.get(name)!().toString('utf8')) as Log).log.entries, async (entry) => { const read = files.get(entry); if (!read) throw new Error(`${entry} is not in the archive`); return read() })
    }
    const folder = resolve(dirname(path))
    return new HarPlayer((JSON.parse(data.toString('utf8')) as Log).log.entries, async (name) => {
      const file = resolve(folder, name)
      // A recording comes from somebody else's machine, so it may only point at files beside it.
      if (relative(folder, file).startsWith('..')) throw new Error(`${name} is outside the folder of the recording`)
      return readFile(file)
    })
  }
  private async bytes(body: Body | undefined): Promise<Buffer | undefined> {
    const name = body?._file ?? body?._sha1
    if (name) return this.file(name)
    return body?.text === undefined ? undefined : Buffer.from(body.text, body.encoding === 'base64' ? 'base64' : 'utf8')
  }
  async find(url: string, method: string, headers: Record<string, string>, body: Buffer | null, navigation: boolean): Promise<Found> {
    const asked = url
    const seen = new Set<Entry>()
    for (;;) {
      const fits: Entry[] = []
      for (const entry of this.entries) {
        if (entry.request.url !== url || entry.request.method !== method) continue
        if (method === 'POST' && body) {
          const recorded = await this.bytes(entry.request.postData).catch(() => undefined)
          if (recorded && !sameBody(body, headers['content-type'], recorded, valueOf(entry.request.headers, 'content-type'))) continue
        }
        fits.push(entry)
      }
      // The same address can be recorded several times, so the one asked for most alike wins.
      const alike = (entry: Entry) => entry.request.headers.filter(({ name, value }) => headers[name.toLowerCase()] === value).length
      const best = fits.reduce<Entry | undefined>((first, entry) => (first && alike(first) >= alike(entry) ? first : entry), undefined)
      if (!best) return undefined
      if (seen.has(best)) throw new Error(`Found redirect cycle for ${asked}`)
      seen.add(best)
      const { status } = best.response
      const location = valueOf(best.response.headers, 'location')
      if ([301, 302, 303, 307, 308].includes(status) && location) {
        url = new URL(location, url).href
        if (((status === 301 || status === 302) && method === 'POST') || (status === 303 && !['GET', 'HEAD'].includes(method))) method = 'GET'
        continue
      }
      if (navigation && url !== asked) return { redirect: url }
      return { status, headers: best.response.headers, body: (await this.bytes(best.response.content)) ?? Buffer.alloc(0) }
    }
  }
  async answer(route: Route, request: Request, notFound: 'abort' | 'fallback') {
    const found = await this.find(request.url(), request.method(), await request.allHeaders(), request.postDataBuffer(), request.isNavigationRequest()).catch(() => undefined)
    if (!found) return notFound === 'fallback' ? route.fallback() : route.abort()
    if ('redirect' in found) return route._redirect(found.redirect)
    // It was still going when the recording ended, so it stays open here too.
    if (found.status === -1) return
    const headers: Record<string, string> = {}
    for (const { name, value } of found.headers) { const key = name.toLowerCase(); if (!name.startsWith(':') && !['content-encoding', 'content-length', 'transfer-encoding'].includes(key)) headers[key] = key in headers ? `${headers[key]}${key === 'set-cookie' ? '\n' : ', '}${value}` : value }
    await route.fulfill({ status: found.status, headers, body: found.body })
  }
}
const boundary = (type: string | undefined) => /boundary=("?)([^";]+)\1/.exec(type ?? '')?.[2]
/** Two forms with files are the same when only the made-up line between their parts differs. */
function sameBody(sent: Buffer, sentType: string | undefined, recorded: Buffer, recordedType: string | undefined) {
  if (sent.equals(recorded)) return true
  const [mine, theirs] = [boundary(sentType), boundary(recordedType)]
  return Boolean(mine && theirs && sent.toString('latin1').replaceAll(mine, '') === recorded.toString('latin1').replaceAll(theirs, ''))
}
