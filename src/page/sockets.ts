// Stands in for the page's WebSocket while a test routes them. Every new socket asks the test what
// it is: a mock the test answers, a proxy whose real connection the page still opens, or nothing
// special, in which case it is the browser's own socket with one more object in front of it.
import type { SocketCommand, SocketNews, SocketPayload } from '../api/sockets.ts'

const scope = globalThis as unknown as { WebSocket: typeof WebSocket; __bonkerCall(text: string): void; __bonkerSockets?: { hear(commands: SocketCommand[]): void } }

function install() {
  const Native = scope.WebSocket
  const live = new Map<string, Routed>()
  const seed = Math.random().toString(36).slice(2)
  let count = 0
  const tell = (news: SocketNews) => scope.__bonkerCall(JSON.stringify({ socket: news }))
  const pack = (data: string | ArrayBuffer | ArrayBufferView): SocketPayload => {
    if (typeof data === 'string') return { data }
    const bytes = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data)
    let text = ''
    for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
    return { data: btoa(text), binary: true }
  }
  const bytesOf = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0)).buffer
  const wrong = (text: string, name: string) => new DOMException(text, name)
  type Handler = ((event: any) => unknown) | null

  class Routed extends EventTarget {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    static readonly CLOSING = 2
    static readonly CLOSED = 3
    readonly CONNECTING = 0
    readonly OPEN = 1
    readonly CLOSING = 2
    readonly CLOSED = 3
    readonly url: string
    readonly extensions = ''
    readyState = 0
    protocol = ''
    readonly #id = `${seed}-${++count}`
    readonly #protocols: string[]
    readonly #handlers = new Map<string, Handler>()
    #binary: BinaryType = 'blob'
    #server?: WebSocket
    #direct = false
    #early: SocketPayload[] = []
    /** Reading a Blob takes a moment, and what is sent after it has to stay after it. */
    #sending?: Promise<void>

    constructor(url: string | URL, protocols?: string | string[]) {
      super()
      try { this.url = new URL(url, document.baseURI).href.replace(/^http/, 'ws') } catch { throw wrong(`Failed to construct 'WebSocket': The URL '${url}' is invalid.`, 'SyntaxError') }
      if (!/^wss?:/.test(this.url)) throw wrong(`Failed to construct 'WebSocket': The URL's scheme must be either 'http', 'https', 'ws', or 'wss'. '${this.url.split(':')[0]}:' is not allowed.`, 'SyntaxError')
      this.#protocols = protocols === undefined ? [] : Array.isArray(protocols) ? protocols.map(String) : [String(protocols)]
      live.set(this.#id, this)
      tell({ type: 'created', id: this.#id, url: this.url, protocols: this.#protocols })
    }
    #emit(event: Event) { this.dispatchEvent(event) }
    #on(name: string, handler: Handler) {
      if (!this.#handlers.has(name)) this.addEventListener(name, (event) => { this.#handlers.get(name)?.call(this, event) })
      this.#handlers.set(name, typeof handler === 'function' ? handler : null)
    }
    get onopen() { return this.#handlers.get('open') ?? null }
    set onopen(handler: Handler) { this.#on('open', handler) }
    get onmessage() { return this.#handlers.get('message') ?? null }
    set onmessage(handler: Handler) { this.#on('message', handler) }
    get onclose() { return this.#handlers.get('close') ?? null }
    set onclose(handler: Handler) { this.#on('close', handler) }
    get onerror() { return this.#handlers.get('error') ?? null }
    set onerror(handler: Handler) { this.#on('error', handler) }
    get binaryType() { return this.#binary }
    set binaryType(type: BinaryType) { this.#binary = type; if (this.#direct) this.#server!.binaryType = type }
    get bufferedAmount() { return this.#direct ? this.#server!.bufferedAmount : 0 }

    send(data: string | ArrayBuffer | ArrayBufferView | Blob) {
      if (this.readyState === 0) throw wrong("Failed to execute 'send' on 'WebSocket': Still in CONNECTING state.", 'InvalidStateError')
      if (this.readyState !== 1) return
      if (this.#direct) return this.#server!.send(data as string)
      const post = (payload: SocketPayload) => tell({ type: 'fromPage', id: this.#id, payload })
      const blob = data instanceof Blob
      if (!blob && !this.#sending) return post(pack(typeof data === 'object' ? data : String(data)))
      const work = (blob ? data.arrayBuffer() : Promise.resolve(data)).then((ready) => ready)
      const turn: Promise<void> = (this.#sending ?? Promise.resolve()).then(async () => { post(pack(await work)); if (this.#sending === turn) this.#sending = undefined })
      this.#sending = turn
    }
    close(code?: number, reason?: string) {
      if (code !== undefined && code !== 1000 && (code < 3000 || code > 4999)) throw wrong(`Failed to execute 'close' on 'WebSocket': The close code must be either 1000, or between 3000 and 4999. ${code} is neither.`, 'InvalidAccessError')
      if (this.readyState > 1) return
      this.readyState = 2
      if (this.#direct) this.#server!.close(code, reason)
      else tell({ type: 'pageClosed', id: this.#id, code, reason })
    }

    // ---- what the test says

    hear(command: SocketCommand) {
      switch (command.type) {
        case 'pass': this.#pass(); break
        case 'connect': this.#connect(); break
        case 'open': this.#open(this.#protocols[0] ?? ''); break
        case 'toPage':
          this.#open(this.#protocols[0] ?? '')
          if (this.readyState !== 1) break
          this.#deliver(command.payload.binary ? (this.#binary === 'arraybuffer' ? bytesOf(command.payload.data) : new Blob([bytesOf(command.payload.data)])) : command.payload.data)
          break
        case 'toServer':
          if (this.#server?.readyState === 0) this.#early.push(command.payload)
          else if (this.#server?.readyState === 1) this.#server.send(command.payload.binary ? bytesOf(command.payload.data) : command.payload.data)
          break
        case 'closePage': this.#end(command.code, command.reason, command.clean); break
        case 'closeServer':
          // Without a server there is nobody to say goodbye to, so the goodbye comes straight back.
          if (!this.#server) tell({ type: 'serverClosed', id: this.#id, code: command.code, reason: command.reason, clean: command.clean })
          else if (this.#server.readyState < 2) { const allowed = command.code === 1000 || (command.code !== undefined && command.code >= 3000 && command.code <= 4999); if (allowed) this.#server.close(command.code, command.reason); else this.#server.close() }
      }
    }
    #deliver(data: unknown) { this.#emit(new MessageEvent('message', { data, origin: new URL(this.url).origin })) }
    #open(protocol: string) { if (this.readyState !== 0) return; this.protocol = protocol; this.readyState = 1; this.#emit(new Event('open')) }
    #end(code: number | undefined, reason: string | undefined, clean: boolean | undefined) {
      if (this.readyState === 3) return
      this.readyState = 3
      this.#emit(new CloseEvent('close', { code: code ?? 1005, reason: reason ?? '', wasClean: clean ?? true }))
      if (!this.#server || this.#server.readyState === 3) live.delete(this.#id)
    }
    #dial() { return new Native(this.url, this.#protocols) }
    #pass() {
      const server = (this.#server = this.#dial())
      this.#direct = true
      server.binaryType = this.#binary
      server.onopen = () => this.#open(server.protocol)
      server.onmessage = ({ data }) => this.#deliver(data)
      server.onerror = () => this.#emit(new Event('error'))
      server.onclose = ({ code, reason, wasClean }) => this.#end(code, reason, wasClean)
    }
    #connect() {
      const server = (this.#server = this.#dial())
      server.binaryType = 'arraybuffer'
      server.onopen = () => {
        for (const payload of this.#early.splice(0)) server.send(payload.binary ? bytesOf(payload.data) : payload.data)
        this.#open(server.protocol)
      }
      server.onmessage = ({ data }) => tell({ type: 'fromServer', id: this.#id, payload: pack(data) })
      server.onerror = () => this.#emit(new Event('error'))
      server.onclose = ({ code, reason, wasClean }) => { tell({ type: 'serverClosed', id: this.#id, code, reason, clean: wasClean }); if (this.readyState === 3) live.delete(this.#id) }
    }
  }
  Object.defineProperty(Routed, 'name', { value: 'WebSocket' })
  scope.WebSocket = Routed as unknown as typeof WebSocket
  scope.__bonkerSockets = { hear: (commands) => { for (const command of commands) live.get(command.id)?.hear(command) } }
}
// The context and the page can each ask for this, and once is enough.
if (scope.WebSocket && !scope.__bonkerSockets) install()
