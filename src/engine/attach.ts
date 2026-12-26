// A line to a browser somebody else started. It only ever hangs up: ending the browser is not ours to do.
import { counted, gotAnswer, reading, uncounted } from './alone.ts'
import { ProtocolError, type Json, type Pipe } from './pipe.ts'

/** What a driver needs from its connection, whether that is a pipe to our own browser or a socket to someone's. */
export type Wire = Pick<Pipe, 'send' | 'abandon' | 'kill' | 'onmessage' | 'onclose'>
type Waiting = { resolve: (value: any) => void; reject: (error: Error) => void; method: string; owner?: string; now?: (value: any) => void }
const gone = 'Target page, context or browser has been closed'

export class Line implements Wire {
  onmessage: (message: Json) => void = () => {}
  onclose: () => void = () => {}
  private nextId = 0
  private closed = false
  private readonly waiting = counted(new Map<number, Waiting>())
  private readonly ended: Promise<void>

  private constructor(private readonly socket: WebSocket) {
    this.ended = new Promise((resolve) => socket.addEventListener('close', () => { this.end(); resolve() }))
    socket.addEventListener('message', ({ data }) => {
      reading()
      const message = JSON.parse(String(data)) as Json
      const asked = message.id === undefined ? undefined : this.waiting.get(message.id)
      if (!asked) return this.onmessage(message)
      this.waiting.delete(message.id)
      gotAnswer()
      if (message.error) asked.reject(new ProtocolError(asked.method, message.error.message))
      else { asked.now?.(message.result); asked.resolve(message.result) }
    })
  }

  /** `address` is the browser's http port, or the ws address it printed when it started. */
  static async open(address: string, { headers, signal }: { headers?: Record<string, string>; signal?: AbortSignal } = {}) {
    const url = /^wss?:/i.test(address) ? address : await socketOf(address, headers, signal)
    // Node's own WebSocket takes headers, which the browser's type for it doesn't mention.
    const socket = new (WebSocket as unknown as new (url: string, options?: { headers?: Record<string, string> }) => WebSocket)(url, headers ? { headers } : undefined)
    await new Promise<void>((resolve, reject) => {
      const stop = () => { socket.close(); reject(signal!.reason) }
      signal?.addEventListener('abort', stop, { once: true })
      socket.addEventListener('open', () => { signal?.removeEventListener('abort', stop); resolve() }, { once: true })
      socket.addEventListener('error', (event) => { signal?.removeEventListener('abort', stop); reject(new Error(`No browser answers at ${url}${(event as ErrorEvent).message ? ` (${(event as ErrorEvent).message})` : ''}`)) }, { once: true })
    })
    return new Line(socket)
  }

  send(method: string, params: Json = {}, extra: Json = {}, owner?: string, now?: (value: any) => void): Promise<any> {
    if (this.closed) return Promise.reject(new ProtocolError(method, gone))
    const id = ++this.nextId
    const answer = new Promise((resolve, reject) => this.waiting.set(id, { resolve, reject, method, owner, now }))
    this.socket.send(JSON.stringify({ id, method, params, ...extra }))
    return answer
  }
  abandon(owner: string) { for (const [id, asked] of this.waiting) if (asked.owner === owner) { this.waiting.delete(id); asked.reject(new ProtocolError(asked.method, gone)) } }
  private end() {
    if (this.closed) return
    this.closed = true
    for (const { reject, method } of this.waiting.values()) reject(new ProtocolError(method, gone))
    this.waiting.clear()
    uncounted(this.waiting)
    this.onclose()
  }
  /** Hangs up. The browser drops our settings and keeps running. */
  kill() { this.socket.close(); this.end(); return Promise.race([this.ended, new Promise<void>((resolve) => { setTimeout(resolve, 1000).unref() })]) }
}

async function socketOf(address: string, headers?: Record<string, string>, signal?: AbortSignal): Promise<string> {
  const url = new URL(/^https?:/i.test(address) ? address : `http://${address}`)
  if (!url.pathname.endsWith('/json/version')) url.pathname = `${url.pathname.replace(/\/$/, '')}/json/version`
  const answer = await fetch(url, { headers, signal }).catch((error) => {
    if (signal?.aborted) throw signal.reason
    throw new Error(`No browser answers at ${address} (${error.cause?.code ?? error.message}). Start it with --remote-debugging-port and a --user-data-dir of its own`)
  })
  const found = answer.ok ? ((await answer.json().catch(() => ({}))) as Json).webSocketDebuggerUrl : undefined
  if (!found) throw new Error(`${address} answered ${answer.status} without a browser's address. If this is a browser, pass its ws:// address instead`)
  return found
}
