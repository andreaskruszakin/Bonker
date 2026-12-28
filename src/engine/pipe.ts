import { spawn, type ChildProcess } from 'node:child_process'
import type { Readable, Writable } from 'node:stream'
import { counted, gotAnswer, ownChild, reading, uncounted } from './alone.ts'
import { endTree, endWithUs, ownTree, windows } from './tree.ts'

export type Json = Record<string, any>
type Pending = { resolve: (value: any) => void; reject: (error: Error) => void; method: string; owner?: string; now?: (value: any) => void }

/** A command the browser refused, or one that lost its page. `method` names the protocol call. */
export class ProtocolError extends Error {
  constructor(readonly method: string, message: string) {
    super(`${method}: ${message}`)
    this.name = 'ProtocolError'
  }
}

// A browser that hangs while it starts never notices that its pipe closed, so whatever ends this
// process has to end the browsers too, the ones that haven't answered yet included.
const live = new Set<Pipe>()
const endAll = () => { for (const pipe of live) endTree(pipe.process, true) }
function watchForTheEnd() {
  if (watching) return
  watching = true
  // Ahead of whoever clears the folders the browsers use: Windows keeps an open file.
  process.prependListener('exit', endAll)
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]] as const) {
    process.on(signal, () => {
      // Someone else who listens decides when to leave. The browsers go once they do.
      if (process.listenerCount(signal) === 1) process.exit(code)
    })
  }
}
let watching = false

/** Hears of every browser this process starts and of its end. A worker of a run passes that on, so the run can end what
 *  the worker leaves when it is killed. */
export const browsers: { changed?: (pid: number, alive: boolean) => void } = {}

/**
 * One browser process and the private pipe to it. Both engines speak JSON messages that end in
 * a zero byte, on file descriptors 3 and 4, so nothing listens on a port.
 */
export class Pipe {
  readonly process: ChildProcess
  private readonly out: Writable
  private chunks: Buffer[] = []
  private nextId = 0
  private readonly pending = counted(new Map<number, Pending>())
  onmessage: (message: Json) => void = () => {}
  onclose: () => void = () => {}
  closed = false
  /** Settles once the process is gone. */
  readonly exited: Promise<void>
  private stderr = ''
  private silent?: NodeJS.Timeout

  constructor(command: string, args: string[], env: NodeJS.ProcessEnv) {
    // First, or a signal that lands between the two leaves the browser behind.
    watchForTheEnd()
    // Closing the browser takes its helpers with it. What it prints is read and thrown away here, because about
    // one Firefox in 60 on Windows can't open a page when its output goes nowhere: 25 of 1,440, and 0 of 480 like this.
    this.process = spawn(command, args, { ...ownTree, stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'], env })
    ownChild(this.process)
    this.process.stdout!.resume()
    // One that says nothing for a second may be hanging, and then it won't see its pipe close either.
    // WebKit does that on a Mac when nobody is signed in on the screen. Windows ends it for us.
    if (!windows) this.silent = setTimeout(() => endWithUs(this.process), 1000).unref()
    live.add(this)
    const { pid } = this.process
    if (pid) browsers.changed?.(pid, true)
    this.out = this.process.stdio[3] as Writable
    const input = this.process.stdio[4] as Readable
    input.on('data', (data: Buffer) => this.read(data))
    this.out.on('error', () => {})
    input.on('error', () => {})
    this.process.stderr!.on('data', (data: Buffer) => { this.stderr = (this.stderr + data).slice(-4000) })
    this.exited = new Promise((resolve) => {
      const end = () => { clearTimeout(this.silent); live.delete(this); if (pid) browsers.changed?.(pid, false); this.end(); resolve() }
      this.process.once('exit', end)
      this.process.once('error', (error) => { this.stderr += error.message; end() })
    })
  }

  private read(data: Buffer) {
    if (this.silent) { clearTimeout(this.silent); this.silent = undefined }
    reading()
    let start = 0
    let end: number
    while ((end = data.indexOf(0, start)) !== -1) {
      let text: string
      if (this.chunks.length) {
        this.chunks.push(data.subarray(start, end))
        text = Buffer.concat(this.chunks).toString()
        this.chunks = []
      } else text = data.toString('utf8', start, end)
      start = end + 1
      const message = JSON.parse(text) as Json
      const pending = message.id === undefined ? undefined : this.pending.get(message.id)
      if (!pending) this.onmessage(message)
      else {
        this.pending.delete(message.id)
        gotAnswer()
        if (message.error) pending.reject(new ProtocolError(pending.method, message.error.message))
        else { pending.now?.(message.result); pending.resolve(message.result) }
      }
    }
    if (start < data.length) this.chunks.push(data.subarray(start))
  }

  /** `now` runs before the next message is read. A promise would run after it, and miss the events that follow the answer. */
  send(method: string, params: Json = {}, extra: Json = {}, owner?: string, now?: (value: any) => void): Promise<any> {
    if (this.closed) return Promise.reject(new ProtocolError(method, this.closeReason()))
    const id = ++this.nextId
    const promise = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject, method, owner, now }))
    this.out.write(JSON.stringify({ id, method, params, ...extra }) + '\0')
    return promise
  }

  /** Sends a command whose answer nobody waits for. While `send` has one open, a failing check can't end ahead of time. */
  tell(method: string, params: Json = {}) { if (!this.closed) this.out.write(JSON.stringify({ id: ++this.nextId, method, params }) + '\0') }

  /** A closed tab never answers what it was asked, so its open commands fail here. */
  abandon(owner: string) {
    for (const [id, pending] of this.pending) if (pending.owner === owner) { this.pending.delete(id); pending.reject(new ProtocolError(pending.method, 'Target page, context or browser has been closed')) }
  }

  private closeReason() {
    const detail = this.stderr.trim().split('\n').slice(-6).join('\n')
    return `Target page, context or browser has been closed${detail ? `\n${detail}` : ''}`
  }

  private end() {
    if (this.closed) return
    this.closed = true
    const reason = this.closeReason()
    for (const { reject, method } of this.pending.values()) reject(new ProtocolError(method, reason))
    this.pending.clear()
    uncounted(this.pending)
    this.onclose()
  }

  /** Ends the browser and its helpers. Browsers keep no state we need, so there is nothing to flush. */
  kill() { endTree(this.process); return this.exited }
}

/** Minimal typed-by-name event hub. Cheaper than EventEmitter for the hot protocol path. */
export class Hub {
  private readonly handlers = new Map<string, Set<(params: any) => void>>()
  on(name: string, handler: (params: any) => void) {
    let set = this.handlers.get(name)
    if (!set) this.handlers.set(name, (set = new Set()))
    set.add(handler)
    return () => { set.delete(handler) }
  }
  emit(name: string, params: any) {
    const set = this.handlers.get(name)
    if (set) for (const handler of [...set]) handler(params)
  }
}
