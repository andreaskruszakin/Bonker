// Runs before a page's own scripts and notes what the page has set for later: timers, animation
// frames, idle work, requests. With that, Bonker can tell a page that has nothing left to do from one
// that is between two steps, and waits for the second only. A page it can't vouch for gets the full waits.
//
// The page sees the browser's own functions through a Proxy: same name, same text, same answer. Its
// callbacks and promises are handed on untouched, so nothing of ours is in a stack trace.
import { NAMES } from './names.ts'

export type Work = {
  /** The browser's own functions, for waits of ours that must not count as the page's. */
  native: Pick<typeof globalThis, 'setTimeout' | 'clearTimeout' | 'requestAnimationFrame'>
  /** The browser's own classes and functions by name. A page may have a `class Map` or a `var Event` of its own. */
  names: Record<string, any>
  /** The browser's own method of an element, or its own setter for `value`, whatever the page has put in its place. */
  own(element: Element, name: Method): ((...args: any[]) => any) | undefined
  /** Posts to a port of ours, and calls back once the browser has time. */
  post(port: MessagePort): void
  spare(run: () => void): void
  /** Whether the page has nothing set for the next `ms` milliseconds: no timer, frame or idle work, no
   *  request on its way, no scroll. `scrolled` leaves the scroll out. */
  over(ms: number, scrolled?: boolean): boolean
  /** Whether a box is scrolling, or is about to. With an `element`, only one that takes it along counts. */
  scrolling(element?: Element): boolean
  /** Whether the page has also opened no way for something else to reach it, and waits for no answer of the
   *  browser itself, such as a read from its database. */
  shut(): boolean
  /** Goes up with everything the page does that this file sees, so two looks can tell whether it did anything in between. */
  readonly marks: number
  /** Whether the page has ever posted itself a message. Nothing tells when one is delivered. */
  readonly posted: boolean
  /** Whether the page has ever sent a request that goes on without it (`keepalive`). */
  readonly kept: boolean
  /** Whether the page watches sizes or positions. It hears of those only in a frame. */
  watching: boolean
  /** Whether the page has asked to be called in the next frame, or hears something there. */
  framed(): boolean
  /** Whether the page itself has asked to draw in the next frame. */
  drawing(): boolean
  /** Whether the page has asked to be called once the browser has time. */
  idling(): boolean
  /** Whether a timer of the page is about to run, within `ms` milliseconds. */
  due(ms: number): boolean
  /** Runs a scroll of ours, which counts only when it says that it moved something. */
  scroll(run: () => boolean): void
}

/** What a test makes an element do through a method of it. */
const methods = ['focus', 'blur', 'select', 'scrollIntoView', 'scrollIntoViewIfNeeded', 'dispatchEvent', 'value'] as const
export type Method = (typeof methods)[number]

const w = window as any
if (!w.__bonkerWork && w.Proxy) {
  const names = Object.fromEntries(NAMES.map((name) => [name, w[name]]))
  const kinds = new Map<object, Map<Method, (...args: any[]) => any>>()
  for (const kind of ['EventTarget', 'Element', 'HTMLElement', 'SVGElement', 'MathMLElement', 'HTMLInputElement', 'HTMLTextAreaElement']) {
    const from = w[kind]?.prototype
    if (from) kinds.set(from, new Map(methods.flatMap((name) => { const at = Object.getOwnPropertyDescriptor(from, name); const own = at?.value ?? at?.set; return own ? [[name, own]] : [] })))
  }
  const now = performance.now.bind(performance)
  const native = { setTimeout: w.setTimeout.bind(w), clearTimeout: w.clearTimeout.bind(w), requestAnimationFrame: w.requestAnimationFrame.bind(w) }
  const idly = w.requestIdleCallback?.bind(w)
  const Channel = w.MessageChannel as typeof MessageChannel
  const own = w.MessagePort?.prototype.postMessage
  const post = (port: MessagePort) => own.call(port, 0)
  /** The page's timers that have yet to run, with when they are due and how often they come back. */
  const timers = new Map<number, { due: number; every?: number }>()
  /** Animation frames and idle work the page has asked for and not been given yet. */
  let frames = 0
  let idles = 0
  let kept = false
  let ours = false
  const soon = () => { if (ours) return; frames++; native.requestAnimationFrame(() => { frames-- }) }
  let asked = 0
  /** When the page last said or heard something over a socket or from a worker. */
  let stirred = -Infinity
  /** The boxes that are scrolling, with when each of them last moved. A slow machine can pause between two steps, so only
   *  the browser's own word ends a scroll. It gives none for a box that is gone, and it is not waited for forever. */
  const scrolls = new Map<Node, number>()
  /** Smooth scrolls that were asked for and have not moved anything yet. Firefox starts one two frames late, and
   *  WebKit on a Mac took up to 121 ms. */
  let starting = 0
  /** When the page last asked for one. A slow Mac can take half a second between two steps of it. */
  let smooth = -Infinity
  /** Whether a box has yet to set off for where the page sent it. Undefined when that can't be told, or it is there already. */
  const leaves = (name: string, box: Element | null, to: ScrollToOptions) => {
    if (!box || name.startsWith('scrollInto')) return
    const { scrollLeft, scrollTop } = box
    const from = name === 'scrollBy' ? [scrollLeft, scrollTop] : [0, 0]
    const goes = (at: number, by: number | undefined, start: number, room: number) => by !== undefined && Math.abs(Math.min(Math.max(start + by, 0), room) - at) > 1
    if (goes(scrollLeft, to.left, from[0]!, box.scrollWidth - box.clientWidth) || goes(scrollTop, to.top, from[1]!, box.scrollHeight - box.clientHeight)) return () => box.isConnected && box.scrollLeft === scrollLeft && box.scrollTop === scrollTop
  }
  const starts = (name: string) => ([to]: any[], _: unknown, self?: any) => {
    soon()
    if (ours || to?.behavior !== 'smooth') return
    starting++
    const from = smooth = now()
    const waits = leaves(name, self instanceof Element ? self : document.scrollingElement, to)
    let left = 3
    const wait = () => { if (left-- > 0 || now() - from < (waits?.() ? 1000 : 100)) native.requestAnimationFrame(wait); else starting-- }
    wait()
  }
  const scrolling = (element?: Element) => {
    const patient = now() - smooth < 5000 ? 1500 : 500
    for (const [box, at] of scrolls) if (now() - at > patient || (box instanceof Element && !box.getClientRects().length)) scrolls.delete(box)
    if (starting || !element || !scrolls.size) return starting + scrolls.size > 0
    for (let at: Node | null = element; at; at = (at as Element).assignedSlot ?? at.parentNode ?? (at as ShadowRoot).host ?? null) if (scrolls.has(at)) return true
    return false
  }
  const stir = () => { stirred = now() }
  let marks = 0
  let posted = false
  /** What a development server keeps open to every page for reloading it. Nothing a test waits for comes over that. */
  const reloads = /[/_-](?:hmr|webpack-dev-server|livereload|sockjs-node)\b|\/__webpack_hmr/
  /** Set for good once something outside can reach the page at any time. */
  let open = false
  const opens = () => { open = true }
  /** When the page last asked the browser for something whose answer nothing here sees coming. */
  let consulted = -Infinity
  const consults = () => { consulted = now() }

  const wrap = (owner: any, name: string, tell: (args: any[], made: any, self?: any) => void) => {
    const own = owner?.[name]
    if (typeof own !== 'function') return
    const note = (args: any[], made: any, self?: any) => { if (!ours) marks++; tell(args, made, self) }
    owner[name] = new Proxy(own, {
      apply(target, self, args) { const answer = Reflect.apply(target, self, args); note(args, answer, self); return answer },
      construct(target, args, as) { const made = Reflect.construct(target, args, as); note(args, made); return made },
    })
    if (own.prototype) own.prototype.constructor = owner[name]
  }
  // Whether a timer has run is never read off the clock: WebKit's is rounded to a millisecond, and a busy
  // machine is late. One of ours with the same delay, set right behind the page's, runs right behind it.
  wrap(w, 'setTimeout', ([, delay], id) => {
    const ms = Math.max(0, Number(delay) || 0)
    timers.set(id, { due: now() + ms })
    native.setTimeout(() => { if (timers.delete(id)) marks++ }, ms)
  })
  wrap(w, 'setInterval', ([, delay], id) => { const every = Math.max(1, Number(delay) || 0); timers.set(id, { due: now() + every, every }) })
  for (const name of ['clearTimeout', 'clearInterval']) wrap(w, name, ([id]) => { timers.delete(id) })
  // One of ours for each of the page's, asked for right after it and so called right after it. One for all
  // of them would be over while a page that asks for the next frame from within this one still has work.
  wrap(w, 'requestAnimationFrame', soon)
  wrap(w, 'requestIdleCallback', () => { idles++; idly(() => { idles-- }) })
  // A scroll moves the page at once, and the page hears of it in the next frame, before its own callbacks.
  for (const name of ['scroll', 'scrollTo', 'scrollBy']) wrap(w, name, starts(name))
  for (const name of ['scroll', 'scrollTo', 'scrollBy', 'scrollIntoView', 'scrollIntoViewIfNeeded']) wrap(w.Element.prototype, name, starts(name))
  for (const name of ['scrollTop', 'scrollLeft']) {
    const own = Object.getOwnPropertyDescriptor(w.Element.prototype, name)
    if (own?.set) { wrap(own, 'set', soon); Object.defineProperty(w.Element.prototype, name, own) }
  }
  wrap(w, 'fetch', ([input, init]) => { asked++; if (init?.keepalive ?? input?.keepalive) kept = true })
  wrap(w.XMLHttpRequest?.prototype, 'send', () => { asked++ })
  for (const name of ['WebSocket', 'EventSource', 'Worker', 'SharedWorker']) wrap(w, name, ([url, protocol], made) => { stir(); if (protocol !== 'vite-hmr' && !reloads.test(String(url))) opens(); for (const event of ['open', 'message']) (made.port ?? made).addEventListener?.(event, stir) })
  for (const owner of [w.WebSocket, w.Worker]) for (const name of ['send', 'postMessage']) wrap(owner?.prototype, name, stir)
  // A field scrolls its own text along as it is typed, which moves nothing else.
  const listen = () => { for (const name of ['scroll', 'scrollend']) addEventListener(name, onscroll, { capture: true, passive: true }) }
  const onscroll = ({ type, target }: Event) => {
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return
    marks++
    if (type === 'scroll') scrolls.set(target as Node, now())
    // What the page makes of the last step may take it a frame.
    else if (scrolls.delete(target as Node)) soon()
  }
  listen()
  // Writing a document from scratch, as `setContent` does, takes every listener off the window.
  for (const name of ['open', 'write', 'writeln']) wrap(w.Document.prototype, name, listen)

  // From here on, only what `shut` asks about. A renderer that works in slices posts itself a message for the next one.
  wrap(w.MessagePort?.prototype, 'postMessage', () => { posted = true })
  // The browser takes the window whose code calls this for the sender. A function of ours in between would make a
  // message into a frame come from the frame itself, so the page gets the browser's own, and reading it is what counts.
  const send = w.postMessage
  Object.defineProperty(w, 'postMessage', { configurable: true, enumerable: true, get: () => { posted = true; marks++; return send }, set: (value) => { Object.defineProperty(w, 'postMessage', { configurable: true, enumerable: true, writable: true, value }) } })
  for (const [owner, names] of [[w.AbortSignal, ['timeout']], [w.Scheduler?.prototype, ['postTask']]] as const) for (const name of names) wrap(owner, name, (args) => {
    const ms = Math.max(0, Number(name === 'timeout' ? args[0] : args[1]?.delay) || 0)
    const id = {} as number
    timers.set(id, { due: now() + ms })
    native.setTimeout(() => { if (timers.delete(id)) marks++ }, ms)
  })
  for (const name of ['BroadcastChannel', 'RTCPeerConnection', 'WebTransport', 'WebSocketStream', 'AudioContext', 'Notification', 'SpeechSynthesisUtterance']) wrap(w, name, opens)
  for (const [owner, names] of [['ServiceWorkerContainer', ['register']], ['HTMLMediaElement', ['play']], ['Geolocation', ['getCurrentPosition', 'watchPosition']], ['MediaDevices', ['getUserMedia', 'getDisplayMedia']], ['GPU', ['requestAdapter']]] as const) for (const name of names) wrap(w[owner]?.prototype, name, opens)
  for (const name of ['showOpenFilePicker', 'showSaveFilePicker', 'showDirectoryPicker']) wrap(w, name, opens)
  wrap(w.Atomics, 'waitAsync', opens)
  for (const owner of ['IDBFactory', 'IDBDatabase', 'IDBTransaction', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'SubtleCrypto', 'CacheStorage', 'Cache', 'LockManager', 'StorageManager', 'Clipboard', 'Permissions', 'CookieStore', 'FileReader', 'FileSystemFileHandle', 'FileSystemDirectoryHandle', 'CredentialsContainer', 'FontFace', 'CompressionStream', 'DecompressionStream']) {
    const from = w[owner]?.prototype
    if (from) for (const name of Object.getOwnPropertyNames(from)) if (name !== 'constructor' && typeof Object.getOwnPropertyDescriptor(from, name)!.value === 'function') wrap(from, name, consults)
  }
  for (const [owner, names] of [['Blob', ['text', 'arrayBuffer', 'bytes']], ['HTMLCanvasElement', ['toBlob']], ['OffscreenCanvas', ['convertToBlob']], ['HTMLImageElement', ['decode']], ['BaseAudioContext', ['decodeAudioData']], ['OfflineAudioContext', ['startRendering']], ['Document', ['startViewTransition']], ['Element', ['requestFullscreen', 'requestPointerLock']], ['History', ['back', 'forward', 'go']], ['Navigation', ['navigate', 'reload', 'traverseTo', 'back', 'forward']]] as const) for (const name of names) wrap(w[owner]?.prototype, name, consults)
  for (const name of ['compile', 'instantiate', 'compileStreaming', 'instantiateStreaming']) wrap(w.WebAssembly, name, consults)
  wrap(w, 'createImageBitmap', consults)

  // A picture that isn't in the page yet. One that is, `document.images` has.
  const pictures = new Set<HTMLImageElement>()
  for (const name of ['src', 'srcset']) {
    const own = Object.getOwnPropertyDescriptor(w.HTMLImageElement.prototype, name)
    if (!own?.set) continue
    wrap(own, 'set', (_, __, picture: HTMLImageElement) => {
      if (pictures.has(picture)) return
      pictures.add(picture)
      const done = () => { if (pictures.delete(picture)) marks++ }
      for (const event of ['load', 'error']) picture.addEventListener(event, done, { once: true })
    })
    Object.defineProperty(w.HTMLImageElement.prototype, name, own)
  }

  /** How many of the page's requests are done, and the page has made of the answer what it will. The browser
   *  notes each one as it ends, and what waits for the answer runs within the next few turns of the page. */
  let answered = 0
  try {
    new PerformanceObserver(async (list) => {
      const ended = (list.getEntries() as PerformanceResourceTiming[]).filter(({ initiatorType }) => initiatorType === 'fetch' || initiatorType === 'xmlhttprequest').length
      if (!ended) return
      const { port1, port2 } = new Channel()
      for (let turn = 0; turn < 20; turn++) await new Promise<void>((next) => { port1.onmessage = () => next(); post(port2) })
      port1.close()
      answered += ended
      marks++
    }).observe({ type: 'resource' })
  } catch { answered = -Infinity }
  const work: Work = {
    native, names, post, watching: false,
    own(element, name) {
      for (let kind = Object.getPrototypeOf(element); kind; kind = Object.getPrototypeOf(kind)) { const own = kinds.get(kind)?.get(name); if (own) return own }
      return undefined
    },
    spare: (run) => { if (idly) idly(run); else native.setTimeout(run, 0) },
    shut: () => !open && ![...pictures].some(({ loading }) => loading !== 'lazy') && now() - consulted > 30_000 && !navigator.serviceWorker?.controller,
    get marks() { return marks },
    get posted() { return posted },
    get kept() { return kept },
    framed: () => frames > 0 || work.watching,
    drawing: () => frames > 0,
    idling: () => idles > 0,
    due: (ms) => { const limit = now() + ms; return [...timers.values()].some(({ due, every }) => !every && due <= limit) },
    scroll(run) {
      ours = true
      let moved = true
      try { moved = run() } finally { ours = false }
      if (moved) soon()
    },
    scrolling,
    over(ms, scrolled) {
      if (frames || idles || now() - stirred < 100 || (!scrolled && scrolling()) || answered < asked) return false
      const at = now()
      for (const timer of timers.values()) {
        // How far an interval is from its next turn is a guess, so a quick one never counts as done.
        if (timer.every && timer.every < 100) return false
        if (timer.every && timer.due < at) timer.due += Math.ceil((at - timer.due) / timer.every) * timer.every
        if (timer.due <= at + ms + 2 || (timer.every && timer.due - timer.every > at - 10)) return false
      }
      return true
    },
  }
  for (const name of ['ResizeObserver', 'IntersectionObserver']) wrap(w[name]?.prototype, 'observe', () => { work.watching = true })
  Object.defineProperty(w, '__bonkerWork', { value: work })
}
