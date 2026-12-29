// A clock the test owns. It replaces Date, timers, animation frames and performance.now, and can
// run, jump, stop, or move frame by frame while a film or a motion measurement is taken.
export type ClockState = {
  epoch: number
  /** Fake milliseconds since the clock was installed, and the date it started with. */
  ticks: number; origin: number
  at: number; running: boolean; fixed?: number
}
type Timer = { id: number; at: number; order: number; every?: number; run: (now: number) => void; frame?: boolean; native?: number }

const w = window as any
const NativeDate = Date
const native = {
  setTimeout: w.setTimeout.bind(w), clearTimeout: w.clearTimeout.bind(w), setInterval: w.setInterval.bind(w), clearInterval: w.clearInterval.bind(w),
  requestAnimationFrame: w.requestAnimationFrame.bind(w), cancelAnimationFrame: w.cancelAnimationFrame.bind(w), now: performance.now.bind(performance),
}
/** The next turn of the page. A timer would do, but a browser makes one that is set inside another wait 4 ms, and a
 *  minute of a page's 10 ms interval is six thousand of them. */
const { port1, port2 } = new MessageChannel()
const waiting: (() => void)[] = []
port1.onmessage = () => waiting.shift()!()
const post = port2.postMessage
const turn = () => new Promise<void>((resolve) => { waiting.push(resolve); post.call(port2, 0) })

class PageClock {
  readonly real = native
  private installed = false
  /** Whether the test has a hand on it. */
  private owned = false
  private epoch = 0
  /** Fake milliseconds since the clock was installed, for performance.now. A clock that only listens has the browser's own. */
  private elapsed = 0
  private origin = 0
  private fixed?: number
  private running = true
  private realAt = 0
  private readonly timers = new Map<number, Timer>()
  private nextId = 1e6
  private order = 0
  private wake: any
  private busy = false
  /** Whether a timer is running, so what it sets for now belongs to the next millisecond. */
  private ticking = false

  install(state?: ClockState) {
    if (!this.installed) {
      this.installed = true
      this.elapsed = native.now()
      this.epoch = NativeDate.now()
      this.realAt = native.now()
      this.origin = performance.timeOrigin
      this.replaceGlobals()
    }
    if (!state) return
    this.sync()
    // The page may read the time a touch before the test said it.
    const since = state.running ? Math.max(0, NativeDate.now() - state.at) : 0
    this.epoch = state.epoch + since
    if (!this.owned) {
      // From here on it is the test's clock. What the page has set already keeps the time it had left.
      this.owned = true
      this.passive = false
      this.realAt = this.reading()
      const from = this.elapsed
      this.elapsed = state.ticks + since
      this.origin = state.origin
      for (const timer of this.timers.values()) { this.disarm(timer); timer.at += this.elapsed - from }
    }
    this.running = state.running
    this.fixed = state.fixed
    this.schedule()
  }
  /** Hooks in without changing anything: timers and frames stay the browser's own until a film or a
   *  measurement begins, and go back to it afterwards. Code that kept a reference to them is covered. */
  private passive = false
  listen() { if (!this.installed) { this.passive = true; this.install() } }
  private arm(timer: Timer) {
    this.sync()
    const lost = this.elapsed - this.realAt
    if (timer.frame) timer.native = native.requestAnimationFrame((now: number) => { this.timers.delete(timer.id); timer.run(now + lost) })
    else timer.native = native.setTimeout(() => {
      if (timer.every) { timer.at += timer.every; this.arm(timer) } else this.timers.delete(timer.id)
      timer.run(this.elapsed)
    }, Math.max(0, timer.at - this.elapsed))
  }
  private disarm(timer: Timer) { if (timer.native === undefined) return; if (timer.frame) native.cancelAnimationFrame(timer.native); else native.clearTimeout(timer.native); timer.native = undefined }
  private now() { this.sync(); return this.fixed ?? this.epoch }
  /** Whole milliseconds once the test has a hand on the clock, as Playwright counts them. A film needs the parts. */
  private reading() { return this.passive ? native.now() : Math.ceil(native.now()) }
  private sync() {
    const at = this.reading()
    if (this.running && !this.busy) { this.epoch += at - this.realAt; this.elapsed += at - this.realAt }
    this.realAt = at
  }
  private replaceGlobals() {
    const clock = this
    w.Date = new Proxy(NativeDate, {
      construct: (target, args, to) => Reflect.construct(target, args.length ? args : [Math.floor(clock.now())], to === w.Date ? target : to),
      apply: () => new NativeDate(clock.now()).toString(),
      get: (target, key) => (key === 'now' ? () => Math.floor(clock.now()) : Reflect.get(target, key)),
    })
    const add = (run: (now: number) => void, delay: number, every?: number, frame?: boolean) => {
      clock.sync()
      const id = clock.nextId++
      const timer: Timer = { id, at: clock.elapsed + (Math.max(0, delay > 2 ** 31 - 1 ? 1 : delay) || (clock.ticking ? 1 : 0)), order: clock.order++, every, run, frame }
      clock.timers.set(id, timer)
      if (clock.passive && !clock.filming) clock.arm(timer)
      else clock.schedule()
      return id
    }
    const callback = (handler: any, args: any[]) => (typeof handler === 'function' ? () => handler.apply(w, args) : () => (0, eval)(String(handler)))
    const drop = (id: number) => { const timer = clock.timers.get(id); if (timer) { clock.disarm(timer); clock.timers.delete(id) } else if (id < 1e6) { native.clearTimeout(id); native.cancelAnimationFrame(id) } }
    w.setTimeout = (handler: any, delay = 0, ...args: any[]) => add(callback(handler, args), Number(delay) || 0)
    w.setInterval = (handler: any, delay = 0, ...args: any[]) => add(callback(handler, args), Math.max(1, Number(delay) || 0), Math.max(1, Number(delay) || 0))
    w.requestAnimationFrame = (handler: FrameRequestCallback) => add((now) => handler(now), 16 - (clock.elapsed % 16), undefined, true)
    // Under the test's clock there is never time to spare, and idle work waits for its turn behind what else is set.
    w.requestIdleCallback = (handler: any, options?: { timeout?: number }) => add(() => handler({ didTimeout: false, timeRemaining: () => (clock.owned ? 0 : 50) }), clock.owned && clock.timers.size ? Math.min(options?.timeout || 50, 50) : 0)
    for (const name of ['clearTimeout', 'clearInterval', 'cancelAnimationFrame', 'cancelIdleCallback']) w[name] = drop
    performance.now = () => { clock.sync(); return clock.elapsed }
    Object.defineProperty(performance, 'timeOrigin', { configurable: true, get: () => clock.origin })
    // A page compares when a press was made with what the clock says now, so an event has to go by the same clock. It
    // was made a moment ago, longer on a busy machine, and while the clock stands still it was made just now.
    const made = Object.getOwnPropertyDescriptor(Event.prototype, 'timeStamp')!.get!
    const stamps = new WeakMap<Event, number>()
    Object.defineProperty(Event.prototype, 'timeStamp', {
      configurable: true, enumerable: true,
      get(this: Event) {
        const real = made.call(this)
        if (clock.passive && !clock.filming) return real
        if (!stamps.has(this)) { clock.sync(); stamps.set(this, clock.elapsed - (clock.running && !clock.busy ? Math.max(0, native.now() - real) : 0)) }
        return stamps.get(this)
      },
    })
    // A date is written from now when it is given none.
    const { prototype } = Intl.DateTimeFormat
    const format = Object.getOwnPropertyDescriptor(prototype, 'format')!.get!
    const formats = new WeakMap<Intl.DateTimeFormat, (date?: Date | number) => string>()
    Object.defineProperty(prototype, 'format', {
      configurable: true,
      get(this: Intl.DateTimeFormat) {
        if (!formats.has(this)) { const own = format.call(this); formats.set(this, (date) => own(date === undefined ? clock.now() : date)) }
        return formats.get(this)
      },
    })
    const { formatToParts } = prototype
    prototype.formatToParts = function (date) { return formatToParts.call(this, date === undefined ? clock.now() : date) }
    const at = w.Temporal?.Now
    if (at) {
      const instant = () => w.Temporal.Instant.fromEpochMilliseconds(Math.floor(clock.now()))
      const zoned = (zone?: string) => instant().toZonedDateTimeISO(zone ?? at.timeZoneId())
      Object.assign(at, { instant, zonedDateTimeISO: zoned, plainDateTimeISO: (zone?: string) => zoned(zone).toPlainDateTime(), plainDateISO: (zone?: string) => zoned(zone).toPlainDate(), plainTimeISO: (zone?: string) => zoned(zone).toPlainTime() })
    }
    const { timeout } = AbortSignal
    if (timeout) AbortSignal.timeout = (ms) => {
      if (clock.passive && !clock.filming) return timeout.call(AbortSignal, ms)
      const late = new AbortController()
      add(() => late.abort(new DOMException('chrome' in w ? 'signal timed out' : 'The operation timed out.', 'TimeoutError')), Number(ms) || 0)
      return late.signal
    }
  }
  private next(limit: number) {
    let first: Timer | undefined
    for (const timer of this.timers.values()) if (timer.at <= limit && !(this.filming && timer.frame) && (!first || timer.at < first.at || (timer.at === first.at && timer.order < first.order))) first = timer
    return first
  }
  private schedule() {
    native.clearTimeout(this.wake)
    if (!this.running || this.busy || this.passive) return
    const timer = this.next(Infinity)
    if (!timer) return
    this.sync()
    this.wake = native.setTimeout(() => { this.sync(); this.fire(this.elapsed); this.schedule() }, Math.max(0, timer.at - this.elapsed))
  }
  private runTimer(timer: Timer) {
    if (timer.every) timer.at += timer.every
    else this.timers.delete(timer.id)
    this.ticking = true
    try { timer.run(this.elapsed) } catch (error) { native.setTimeout(() => { throw error }, 0) } finally { this.ticking = false }
  }
  /** Fires what is due by `limit`, without moving the clock. */
  private fire(limit: number) {
    const due = [...this.timers.values()].filter((timer) => timer.at <= limit).sort((a, b) => a.at - b.at || a.order - b.order)
    for (const timer of due) if (this.timers.has(timer.id)) this.runTimer(timer)
  }
  private shift(ms: number) { this.epoch += ms; this.elapsed += ms }

  /** What the page has already begun ends first. React draws what a pointer changed a few turns after it, and only
   *  then sets the timer that the test is about to run. */
  private async settle() { for (let i = 0; i < 5; i++) await turn() }
  /** Moves through `ms`, firing every timer at its own moment. */
  async runFor(ms: number) { await this.settle(); await this.run(ms) }
  private async run(ms: number) {
    this.sync()
    this.busy = true
    const end = this.elapsed + ms
    for (let timer = this.next(end); timer; timer = this.next(end)) {
      if (timer.at > this.elapsed) this.shift(timer.at - this.elapsed)
      this.runTimer(timer)
      // Promises and message channels settle between timers, as they would on a real clock.
      await turn()
    }
    if (end > this.elapsed) this.shift(end - this.elapsed)
    this.busy = false
    this.realAt = this.reading()
    this.schedule()
  }
  /** Jumps ahead like a laptop waking from sleep: what came due in between fires once, now that it has woken. */
  async fastForward(ms: number) { await this.settle(); await this.jump(ms) }
  private async jump(ms: number) {
    this.sync()
    this.shift(ms)
    for (const timer of this.timers.values()) if (timer.at < this.elapsed) timer.at = this.elapsed
    await this.run(0)
  }
  async pauseAt(time: number) {
    this.sync()
    this.running = false
    native.clearTimeout(this.wake)
    // Installing it at ten and pausing it at ten is a moment later, so a little back is no mistake.
    if (time > this.epoch) await this.jump(time - this.epoch)
    else this.epoch = time
  }
  resume() { this.sync(); this.fixed = undefined; this.running = true; this.realAt = this.reading(); this.schedule() }
  setFixedTime(time: number) { this.sync(); this.fixed = time }
  setSystemTime(time: number) { this.sync(); this.fixed = undefined; this.epoch = time }

  // ---- frame by frame

  private filming = false
  private filmStart = 0
  private wasRunning = true
  private readonly held = new Map<Animation, { from: number; base: number }>()
  readonly film = {
    begin: () => {
      if (this.filming) return
      this.install()
      this.sync()
      this.wasRunning = this.running
      this.running = false
      native.clearTimeout(this.wake)
      for (const timer of this.timers.values()) this.disarm(timer)
      this.filming = true
      this.filmStart = this.elapsed
      this.held.clear()
      this.hold(true)
      for (const video of document.querySelectorAll('video')) if (!video.paused) { video.pause(); this.videos.set(video, { from: this.elapsed, base: video.currentTime }) }
      const watch = () => { if (this.filming) { this.hold(false); native.requestAnimationFrame(watch) } }
      native.requestAnimationFrame(watch)
    },
    /** Moves to `ms` after the start, one 60 Hz frame at a time, so what a timer starts begins on its own frame. */
    seek: async (ms: number) => {
      if (!this.filming) this.film.begin()
      const target = this.filmStart + ms
      while (this.elapsed < target - 1e-6) {
        await this.run(Math.min(1000 / 60, target - this.elapsed))
        this.place()
        this.frames()
        this.hold(false)
      }
      await this.place()
      await new Promise((resolve) => native.requestAnimationFrame(resolve))
      this.hold(false)
      return true
    },
    end: () => {
      if (!this.filming) return
      this.filming = false
      for (const animation of this.held.keys()) if (animation.playState === 'paused') animation.play()
      for (const video of this.videos.keys()) void video.play().catch(() => {})
      this.held.clear()
      this.videos.clear()
      this.running = this.wasRunning
      this.realAt = this.reading()
      if (this.passive) for (const timer of this.timers.values()) this.arm(timer)
      else this.schedule()
    },
    /** What the page declared for the animations now held: property, length and easing. */
    declared: () => [...this.held.keys()].flatMap((animation) => {
      const effect = animation.effect as KeyframeEffect | null
      if (!effect) return []
      const { duration, delay, iterations, easing } = effect.getTiming()
      const frames = effect.getKeyframes()
      return [{
        target: effect.target, name: (animation as any).transitionProperty ?? (animation as any).animationName ?? '', delay: Number(delay), duration: Number(duration), iterations: Number(iterations),
        easing: animation.constructor.name === 'CSSTransition' || easing !== 'linear' ? easing : [...new Set(frames.slice(0, -1).map((frame) => frame.easing))].join(', ') || easing,
      }]
    }),
  }
  private readonly videos = new Map<HTMLVideoElement, { from: number; base: number }>()
  /** Runs every animation frame callback that was waiting, all at this moment. */
  private frames() {
    const due = [...this.timers.values()].filter((timer) => timer.frame)
    for (const timer of due) if (this.timers.has(timer.id)) this.runTimer(timer)
  }
  /** Takes over animations that started since the last look. New ones restart from their first frame. */
  private hold(existing: boolean) {
    for (const animation of document.getAnimations()) {
      const known = this.held.get(animation)
      if (known && animation.playState !== 'running') continue
      if (animation.playState !== 'running') continue
      const base = known || existing ? Number(animation.currentTime ?? 0) : 0
      animation.pause()
      if (!known) { animation.currentTime = base; this.held.set(animation, { from: this.elapsed, base }) }
    }
  }
  private async place() {
    this.hold(false)
    for (const [animation, { from, base }] of this.held) {
      const time = base + (this.elapsed - from) * animation.playbackRate
      const end = Number(animation.effect?.getComputedTiming().endTime ?? Infinity)
      if (time >= end - 1e-6 && Number.isFinite(end)) { animation.finish(); this.held.delete(animation) } else animation.currentTime = time
    }
    await Promise.all([...this.videos].map(([video, { from, base }]) => new Promise<void>((resolve) => {
      const time = base + (this.elapsed - from) / 1000
      if (Math.abs(video.currentTime - time) < 1e-3) return resolve()
      native.setTimeout(resolve, 500)
      video.addEventListener('seeked', () => resolve(), { once: true })
      video.currentTime = video.loop && video.duration ? time % video.duration : time
    })))
  }
}
if (!w.__bonkerClock) Object.defineProperty(w, '__bonkerClock', { value: new PageClock(), enumerable: false, configurable: true })
