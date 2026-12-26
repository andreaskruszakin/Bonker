import SCRIPT from 'injected:sockets'
import type { Frame } from './frame.ts'
import type { Page } from './page.ts'
import { urlMatches, type UrlMatch } from './util.ts'

export type SocketPayload = { data: string; /** `data` is base64. */ binary?: boolean }
type Ending = { code?: number; reason?: string; clean?: boolean }
/** From the page to the test. */
export type SocketNews = { id: string } & ({ type: 'created'; url: string; protocols: string[] } | { type: 'fromPage' | 'fromServer'; payload: SocketPayload } | ({ type: 'pageClosed' | 'serverClosed' } & Ending))
/** From the test to the page. */
export type SocketCommand = { id: string } & ({ type: 'pass' | 'connect' | 'open' } | { type: 'toPage' | 'toServer'; payload: SocketPayload } | ({ type: 'closePage' | 'closeServer' } & Ending))
export type SocketEntry = { match: UrlMatch; handler: (socket: WebSocketRoute) => unknown }

export const socketScript = `(() => { ${SCRIPT} })()`
type Message = string | Buffer
const packed = (message: Message): SocketPayload => (typeof message === 'string' ? { data: message } : { data: Buffer.from(message).toString('base64'), binary: true })
const opened = ({ data, binary }: SocketPayload): Message => (binary ? Buffer.from(data, 'base64') : data)

/** One socket of one document, and the two ends a test can hold. */
class Link {
  readonly page = new WebSocketRoute(this, 'page')
  readonly server = new WebSocketRoute(this, 'server')
  connected = false
  private waiting: SocketCommand[] = []
  private busy = false
  constructor(private readonly id: string, readonly url: string, readonly protocols: string[], readonly frame: Frame) {}
  /** Commands reach the page in the order they were given: one call at a time takes all that wait. */
  post(command: SocketCommand extends infer C ? (C extends { id: string } ? Omit<C, 'id'> : never) : never) {
    this.waiting.push({ ...command, id: this.id } as SocketCommand)
    if (!this.busy) void this.flush()
  }
  private async flush() {
    this.busy = true
    // Sent together with whatever the same turn of the handler still has to say.
    await Promise.resolve()
    while (this.waiting.length) {
      const batch = this.waiting.splice(0)
      await this.frame.evaluate((commands) => { (window as any).__bonkerSockets?.hear(commands) }, batch).catch(() => {})
    }
    this.busy = false
  }
  hear(news: SocketNews) {
    if (news.type === 'fromPage') { if (this.page._message) this.page._message(opened(news.payload)); else if (this.connected) this.post({ type: 'toServer', payload: news.payload }) }
    else if (news.type === 'fromServer') { if (this.server._message) this.server._message(opened(news.payload)); else this.post({ type: 'toPage', payload: news.payload }) }
    else if (news.type === 'pageClosed') { const { code, reason, clean } = news; if (this.page._close) this.page._close(code, reason); else this.post({ type: 'closeServer', code, reason, clean }) }
    else if (news.type === 'serverClosed') { const { code, reason, clean } = news; if (this.server._close) this.server._close(code, reason); else this.post({ type: 'closePage', code, reason, clean }) }
  }
  /** The document went away, and took both ends with it. */
  gone() { this.page._close?.(undefined, undefined); this.server._close?.(undefined, undefined) }
}

/** A socket the page opened, in the hands of a test. What nobody handles is passed along. */
export class WebSocketRoute {
  /** @internal */ _message?: (message: Message) => unknown
  /** @internal */ _close?: (code: number | undefined, reason: string | undefined) => unknown
  /** @internal */ constructor(private readonly link: Link, private readonly side: 'page' | 'server') {}
  url() { return this.link.url }
  protocols() { return [...this.link.protocols] }
  /** Opens the real connection and returns its end. Messages flow both ways until a handler takes them. */
  connectToServer(): WebSocketRoute {
    if (this.side === 'server') throw new Error('connectToServer must be called on the page-side WebSocketRoute')
    if (this.link.connected) throw new Error('Already connected to the server')
    this.link.connected = true
    this.link.post({ type: 'connect' })
    return this.link.server
  }
  send(message: Message) { this.link.post({ type: this.side === 'page' ? 'toPage' : 'toServer', payload: packed(message) }) }
  onMessage(handler: (message: Message) => unknown) { this._message = handler }
  onClose(handler: (code: number | undefined, reason: string | undefined) => unknown) { this._close = handler }
  async close({ code, reason }: { code?: number; reason?: string } = {}) { this.link.post({ type: this.side === 'page' ? 'closePage' : 'closeServer', code, reason, clean: true }) }
  async [Symbol.asyncDispose]() { await this.close() }
}

/** The routed sockets of one page. */
export class SocketDesk {
  private readonly links = new Map<string, Link>()
  constructor(private readonly page: Page, /** Newest first, the page's own before the context's. */ private readonly entries: () => SocketEntry[]) {}
  hear(news: SocketNews, frame: Frame) {
    if (news.type !== 'created') { this.attempt(() => this.links.get(news.id)?.hear(news)); return }
    const link = new Link(news.id, news.url, news.protocols, frame)
    const base = this.page._baseURL()?.replace(/^http/, 'ws')
    const entry = this.entries().find(({ match }) => urlMatches(base, news.url, match))
    if (!entry) return link.post({ type: 'pass' })
    this.links.set(news.id, link)
    this.attempt(async () => { await entry.handler(link.page); if (!link.connected) link.post({ type: 'open' }) })
  }
  private attempt(work: () => unknown) { void (async () => work())().catch((error: Error) => this.page.context()._reportError(error)) }
  /** Called when a frame shows another document or goes away, and without a frame when the page closes. */
  left(frame?: Frame) { for (const [id, link] of this.links) if (!frame || link.frame === frame) { this.links.delete(id); this.attempt(() => link.gone()) } }
}
