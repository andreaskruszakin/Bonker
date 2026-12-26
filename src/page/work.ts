// Runs before a page's own scripts and notes what the page has set for later: timers, animation
// frames, idle work, requests. With that, Bonker can tell a page that has nothing left to do from one
// that is between two steps, and waits for the second only. A page it can't vouch for gets the full waits.
//
// The page sees the browser's own functions through a Proxy: same name, same text, same answer. Its
// callbacks and promises are handed on untouched, so nothing of ours is in a stack trace.
export type Work = {
  /** The browser's own functions, for waits of ours that must not count as the page's. */
  native: Pick<typeof globalThis, 'setTimeout' | 'clearTimeout' | 'requestAnimationFrame'>
  /** Whether the page has nothing set for the next `ms` milliseconds: no timer, frame or idle work, no
   *  request on its way, no scroll. */
  over(ms: number): boolean
  /** Whether the page watches sizes or positions. It hears of those only in a frame. */
  watching: boolean
  /** Whether the page has asked to be called in the next frame, or hears something there. */
  framed(): boolean
  /** Whether the page has asked to be called once the browser has time. */
  idling(): boolean
  /** Runs a scroll of ours, which counts only when it says that it moved something. */
  scroll(run: () => boolean): void
}

const w = window as any
if (!w.__bonkerWork && w.Proxy) {
  const now = performance.now.bind(performance)
  const native = { setTimeout: w.setTimeout.bind(w), clearTimeout: w.clearTimeout.bind(w), requestAnimationFrame: w.requestAnimationFrame.bind(w) }
  const idly = w.requestIdleCallback?.bind(w)
  const Channel = w.MessageChannel as typeof MessageChannel
  const post = (port: MessagePort) => MessagePort.prototype.postMessage.call(port, 0)
  /** The page's timers that have yet to run, with when they are due and how often they come back. */
  const timers = new Map<number, { due: number; every?: number }>()
  /** Animation frames and idle work the page has asked for and not been given yet. */
  let frames = 0
  let idles = 0
  let ours = false
  const soon = () => { if (ours) return; frames++; native.requestAnimationFrame(() => { frames-- }) }
  let asked = 0
  /** When the page last scrolled, or last said or heard something over a socket or from a worker. */
  let stirred = -Infinity
  const stir = () => { stirred = now() }

  const wrap = (owner: any, name: string, note: (args: any[], made: any) => void) => {
    const own = owner?.[name]
    if (typeof own !== 'function') return
    owner[name] = new Proxy(own, {
      apply(target, self, args) { const answer = Reflect.apply(target, self, args); note(args, answer); return answer },
      construct(target, args, as) { const made = Reflect.construct(target, args, as); note(args, made); return made },
    })
    if (own.prototype) own.prototype.constructor = owner[name]
  }
  // Whether a timer has run is never read off the clock: WebKit's is rounded to a millisecond, and a busy
  // machine is late. One of ours with the same delay, set right behind the page's, runs right behind it.
  wrap(w, 'setTimeout', ([, delay], id) => {
    const ms = Math.max(0, Number(delay) || 0)
    timers.set(id, { due: now() + ms })
    native.setTimeout(() => { timers.delete(id) }, ms)
  })
  wrap(w, 'setInterval', ([, delay], id) => { const every = Math.max(1, Number(delay) || 0); timers.set(id, { due: now() + every, every }) })
  for (const name of ['clearTimeout', 'clearInterval']) wrap(w, name, ([id]) => { timers.delete(id) })
  // One of ours for each of the page's, asked for right after it and so called right after it. One for all
  // of them would be over while a page that asks for the next frame from within this one still has work.
  wrap(w, 'requestAnimationFrame', soon)
  wrap(w, 'requestIdleCallback', () => { idles++; idly(() => { idles-- }) })
  // A scroll moves the page at once, and the page hears of it in the next frame, before its own callbacks.
  for (const name of ['scroll', 'scrollTo', 'scrollBy']) wrap(w, name, soon)
  for (const name of ['scroll', 'scrollTo', 'scrollBy', 'scrollIntoView', 'scrollIntoViewIfNeeded']) wrap(w.Element.prototype, name, soon)
  for (const name of ['scrollTop', 'scrollLeft']) {
    const own = Object.getOwnPropertyDescriptor(w.Element.prototype, name)
    if (own?.set) { wrap(own, 'set', soon); Object.defineProperty(w.Element.prototype, name, own) }
  }
  wrap(w, 'fetch', () => { asked++ })
  wrap(w.XMLHttpRequest?.prototype, 'send', () => { asked++ })
  for (const name of ['WebSocket', 'EventSource', 'Worker', 'SharedWorker']) wrap(w, name, (_, made) => { stir(); for (const event of ['open', 'message']) (made.port ?? made).addEventListener?.(event, stir) })
  for (const owner of [w.WebSocket, w.Worker]) for (const name of ['send', 'postMessage']) wrap(owner?.prototype, name, stir)
  // A field scrolls its own text along as it is typed, which moves nothing else.
  addEventListener('scroll', ({ target }) => { if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) stir() }, { capture: true, passive: true })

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
    }).observe({ type: 'resource' })
  } catch { answered = -Infinity }
  const work: Work = {
    native, watching: false,
    framed: () => frames > 0 || work.watching,
    idling: () => idles > 0,
    scroll(run) {
      ours = true
      let moved = true
      try { moved = run() } finally { ours = false }
      if (moved) soon()
    },
    over(ms) {
      if (frames || idles || now() - stirred < 100 || answered < asked) return false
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
