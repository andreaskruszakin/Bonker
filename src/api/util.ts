import type { Size } from '../engine/driver.ts'
import { going } from '../engine/alone.ts'
import { ambient } from './ambient.ts'

export class TimeoutError extends Error { constructor(message: string) { super(message); this.name = 'TimeoutError' } }

/** Text a locator, an assertion or a URL filter can be given. */
export type Pattern = string | RegExp

/** How long the page may stay still before a wait that nobody chose a limit for gives up. */
export const patience = { ms: process.env.BONKER_PATIENT ? 0 : 5000 }
/** `chosen` is false when the limit is only the default. Such a wait ends early on a page where nothing is happening. */
export const deadline = (timeout: number | undefined, fallback: number, chosen = true) => {
  let limit = timeout ?? fallback
  // Inside a test, a wait without a limit ends just before the test does, with its own explanation.
  if (!limit && ambient.left) { const left = ambient.left(); if (left !== Infinity) limit = Math.max(1, Math.round(left - 50)) }
  const end = limit > 0 ? performance.now() + limit : Infinity
  const left = () => (end === Infinity ? 0 : Math.max(1, end - performance.now()))
  const still = timeout === undefined && !chosen ? patience.ms : 0
  const start = performance.now()
  return { limit, end, left, over: () => performance.now() >= end, spent: () => performance.now() - start, /** The limit as the page understands it. With `sure`, see `Limit` there. */ page: (sure = 0) => (still || sure ? { most: left(), still, sure } : left()) }
}
export type Deadline = ReturnType<typeof deadline>
export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/**
 * Waits for `work`, but no longer than `ms`. The timer goes with it: one left running would look like
 * something the test still has going, and keep every later wait from ending early (see engine/alone.ts).
 */
export async function atMost(work: Promise<unknown>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout
  await Promise.race([work, new Promise<void>((resolve) => { timer = setTimeout(resolve, ms) })]).finally(() => clearTimeout(timer))
}

/** Rejects with a TimeoutError when `work` outlives the deadline. The work itself is left to end. */
export async function within<T>(work: Promise<T>, limit: Deadline, message: () => string, grace = 0): Promise<T> {
  if (limit.end === Infinity) return going(work)
  let timer: NodeJS.Timeout
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new TimeoutError(message())), limit.left() + grace) })
  try { return await going(Promise.race([work, late])) } finally { clearTimeout(timer!) }
}

/** What to wait for: a test on the event, a limit, or both. */
export type EventOptions = ((payload: any) => boolean | Promise<boolean>) | { predicate?: (payload: any) => boolean | Promise<boolean>; timeout?: number }

type Handler = (...args: any[]) => any
/** Event emitter with the names test code expects from a page or a context. */
export class Emitter {
  /** Handlers that returned a promise and have not finished, by event. */
  private readonly running = new Map<string, Set<{ work: Promise<unknown>; quiet: boolean }>>()
  private readonly listeners = new Map<string, { handler: Handler; once: boolean }[]>()
  on(name: string, handler: Handler): this { const list = this.listeners.get(name); if (list) list.push({ handler, once: false }); else this.listeners.set(name, [{ handler, once: false }]); return this }
  addListener(name: string, handler: Handler): this { return this.on(name, handler) }
  prependListener(name: string, handler: Handler): this { this.listeners.set(name, [{ handler, once: false }, ...(this.listeners.get(name) ?? [])]); return this }
  once(name: string, handler: Handler): this { this.on(name, handler); this.listeners.get(name)!.at(-1)!.once = true; return this }
  off(name: string, handler: Handler): this { const list = this.listeners.get(name); if (list) this.listeners.set(name, list.filter((entry) => entry.handler !== handler)); return this }
  removeListener(name: string, handler: Handler): this { return this.off(name, handler) }
  /** `wait` also waits for the handlers that are still busy, and `ignoreErrors` lets them fail without a word. */
  async removeAllListeners(name?: string, { behavior }: { behavior?: 'wait' | 'ignoreErrors' | 'default' } = {}) {
    if (name) this.listeners.delete(name); else this.listeners.clear()
    if (!behavior || behavior === 'default') return
    const busy = name ? [...(this.running.get(name) ?? [])] : [...this.running.values()].flatMap((set) => [...set])
    if (behavior === 'ignoreErrors') for (const entry of busy) entry.quiet = true
    else await Promise.all(busy.map((entry) => entry.work))
  }
  private follow(name: string, promise: Promise<unknown>) {
    const all = this.running.get(name) ?? new Set()
    this.running.set(name, all)
    const entry = { quiet: false, work: promise.then(() => { all.delete(entry) }, (error) => { all.delete(entry); if (!entry.quiet) throw error }) }
    all.add(entry)
  }
  /** Whether a handler is still at work. */
  busy() { return [...this.running.values()].some((all) => all.size > 0) }
  listenerCount(name: string) { return this.listeners.get(name)?.length ?? 0 }
  emit(name: string, ...args: any[]): boolean {
    const list = this.listeners.get(name)
    if (!list?.length) return false
    for (const entry of [...list]) {
      if (entry.once) this.off(name, entry.handler)
      const answer = entry.handler(...args)
      if (typeof answer?.then === 'function') this.follow(name, answer)
    }
    return true
  }
}

const globs = new Map<string, RegExp>()
/** `*` stops at a slash, `**` does not, and `{a,b}` is either. */
export function globToRegExp(glob: string): RegExp {
  const known = globs.get(glob)
  if (known) return known
  let out = '^'
  let group = false
  for (let i = 0; i < glob.length; i++) {
    const char = glob[i]!
    if (char === '\\' && i + 1 < glob.length) { out += glob[++i]!.replace(/[$^+.*()|\\?{}[\]]/g, '\\$&'); continue }
    if (char === '*') {
      let stars = 1
      while (glob[i + 1] === '*') { stars++; i++ }
      if (stars > 1) { if (glob[i + 1] === '/') { out += '((?:[^/]*(?:/|$))*)'; i++ } else out += '(.*)' } else out += '([^/]*)'
    } else if (char === '{') { group = true; out += '(' } else if (char === '}') { group = false; out += ')' } else if (char === ',' && group) out += '|'
    else out += char.replace(/[$^+.()|\\?[\]]/g, '\\$&')
  }
  const pattern = new RegExp(`${out}$`)
  globs.set(glob, pattern)
  return pattern
}
export type UrlMatch = string | RegExp | ((url: URL) => boolean) | { test(input: string): boolean }
export function urlMatches(baseURL: string | undefined, url: string, match: UrlMatch | undefined): boolean {
  if (match === undefined || match === '') return true
  if (match instanceof RegExp) return new RegExp(match.source, match.flags.replace(/[gy]/g, '')).test(url)
  if (typeof match === 'function') { try { return Boolean(match(new URL(url))) } catch { return false } }
  if (typeof match === 'object') return match.test(url)
  return match === url || globToRegExp(fullGlob(baseURL, match)).test(url)
}
function fullGlob(baseURL: string | undefined, glob: string) {
  if (glob.startsWith('*')) return glob
  // Resolve like a link would, with the wildcards kept out of the URL parser's way.
  const kept: string[] = []
  const safe = glob.replace(/[*{}?\\]+/g, (text) => (text === '?' ? '?' : `bonkerglob${kept.push(text) - 1}x`))
  try { return new URL(safe, baseURL).href.replace(/bonkerglob(\d+)x/g, (_, index) => kept[Number(index)]!) } catch { return glob /* a pattern that is no URL matches as written */ }
}
/** `match` as text with `*` for anything, which covers every address `urlMatches` accepts and maybe more. */
export function broadPattern(baseURL: string | undefined, match: UrlMatch | undefined): string {
  if (typeof match !== 'string' || !match) return '*'
  return fullGlob(baseURL, match).split('#')[0]!.replace(/\{[^}]*\}?|\\.?|[*?}]+/g, '*').replace(/\*+/g, '*') + (match.includes('#') ? '*' : '')
}
export const resolveUrl = (baseURL: string | undefined, url: string) => { try { return new URL(url, baseURL).href } catch { return url } }

export const packMatch = (value: Pattern, exact?: boolean) => (typeof value === 'string' ? { text: value, exact } : { source: value.source, flags: value.flags })
export const isRegExp = (value: unknown): value is RegExp => Object.prototype.toString.call(value) === '[object RegExp]'

/** The function as source text the page can run, whichever way it was written. */
export function functionText(fn: Function | string): string {
  const text = String(fn).trim()
  try { new Function(`(${text})`); return `(${text})` } catch {
    const method = text.startsWith('async ') ? `async function ${text.slice(6)}` : `function ${text}`
    try { new Function(`(${method})`); return `(${method})` } catch { throw new Error('Passed function is not well-serializable!') }
  }
}

const isPlain = (value: object) => { const proto = Object.getPrototypeOf(value); return proto === null || proto === Object.prototype || Object.getPrototypeOf(proto) === null }
/** The Node half of the page's `parse`: tags what JSON would lose, and pulls handles aside. */
export function pack(input: unknown, handles: unknown[], isHandle: (value: any) => boolean): any {
  const seen = new Map<object, number>()
  const write = (value: any): any => {
    if (value === undefined || typeof value === 'symbol') return { $b: 'u' }
    if (typeof value === 'function') throw new Error('Attempting to serialize unexpected value: a function')
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
    if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0) ? value : { $b: 'n', v: Object.is(value, -0) ? '-0' : String(value) }
    if (typeof value === 'bigint') return { $b: 'i', v: String(value) }
    if (isHandle(value)) return { $b: 'h', v: handles.push(value) - 1 }
    if (value instanceof Date) return { $b: 'd', v: value.toJSON() }
    if (value instanceof URL) return { $b: 'l', v: value.href }
    if (isRegExp(value)) return { $b: 'r', v: value.source, f: value.flags }
    if (value instanceof Error) return { $b: 'e', n: value.name, v: value.message, s: value.stack }
    const known = seen.get(value)
    if (known !== undefined) return { $b: 's', v: known }
    if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
      const bytes = value instanceof ArrayBuffer ? Buffer.from(value) : Buffer.from(value.buffer, value.byteOffset, value.byteLength)
      return { $b: 't', k: Buffer.isBuffer(value) ? 'Uint8Array' : value.constructor.name, v: bytes.toString('base64') }
    }
    seen.set(value, seen.size)
    if (Array.isArray(value)) return value.map(write)
    if (!isPlain(value) && typeof value.toJSON === 'function') return write(value.toJSON())
    const out: any = {}
    for (const key of Object.keys(value)) out[key] = write(value[key])
    return out
  }
  return write(input)
}
export function unpack(json: any): any {
  const seen: any[] = []
  const read = (value: any): any => {
    if (value === null || typeof value !== 'object') return value
    if (Array.isArray(value)) { const list: any[] = []; seen.push(list); for (const item of value) list.push(read(item)); return list }
    if ('$b' in value) {
      const { $b: kind, v } = value
      switch (kind) {
        case 'u': return undefined
        case 'n': return v === '-0' ? -0 : Number(v)
        case 'i': return BigInt(v)
        case 'd': return new Date(v)
        case 'l': return new URL(v)
        case 'r': return new RegExp(v, value.f)
        case 'e': { const error = new Error(v); error.name = value.n; error.stack = value.s; return error }
        case 's': return seen[v]
        case 't': { const bytes = Buffer.from(v, 'base64'); const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength); return value.k === 'ArrayBuffer' ? buffer : new (globalThis as any)[value.k](buffer) }
      }
    }
    const object: any = {}
    seen.push(object)
    for (const key of Object.keys(value)) object[key] = read(value[key])
    return object
  }
  return read(json)
}

/** Width and height straight from a PNG, JPEG or WebP header. */
export function imageSize(data: Buffer): Size {
  if (data.toString('latin1', 1, 4) === 'PNG') return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) }
  for (let i = 2; i < data.length;) { const marker = data[i + 1]!; if (marker >= 0xc0 && marker <= 0xc3) return { height: data.readUInt16BE(i + 5), width: data.readUInt16BE(i + 7) }; i += 2 + data.readUInt16BE(i + 2) }
  return { width: 0, height: 0 }
}

export class WorldGone extends Error {}
const leftBehind = /Execution context was destroyed|Cannot find context|Inspected target navigated|Promise was collected|Missing injected script|Cannot find execution context|Could not find object|Cannot find object|InjectedScript|Target page, context or browser has been closed/
export const isGone = (error: unknown) => error instanceof WorldGone || (error instanceof Error && leftBehind.test(error.message))
