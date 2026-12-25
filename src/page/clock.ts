// A clock the test owns. It replaces Date, timers, animation frames and performance.now, and can
// run, jump, stop, or move frame by frame while a film or a motion measurement is taken.
export type ClockState = { epoch: number; at: number; running: boolean; fixed?: number }
type Timer = { id: number; at: number; order: number; every?: number; run: (now: number) => void; frame?: boolean }

const w = window as any
const NativeDate = Date
const native = {
  setTimeout: w.setTimeout.bind(w), clearTimeout: w.clearTimeout.bind(w), setInterval: w.setInterval.bind(w), clearInterval: w.clearInterval.bind(w),
  requestAnimationFrame: w.requestAnimationFrame.bind(w), cancelAnimationFrame: w.cancelAnimationFrame.bind(w), now: performance.now.bind(performance),
}

class PageClock {
  readonly real = native
  private installed = false
  private epoch = 0
  /** Fake milliseconds since the page started, for performance.now. */
  private elapsed = 0
  private fixed?: number
  private running = true
  private realAt = 0
  private readonly timers = new Map<number, Timer>()
  private nextId = 1e6
  private order = 0
  private wake: any
  private busy = false

  install(state?: ClockState) {
    if (!this.installed) {
      this.installed = true
      this.elapsed = native.now()
      this.epoch = NativeDate.now()
      this.realAt = native.now()
      this.replaceGlobals()
    }
    if (state) {
      this.sync()
      this.epoch = state.epoch + (state.running ? NativeDate.now() - state.at : 0)
      this.running = state.running
      this.fixed = state.fixed
      this.schedule()
    }
  }
  private now() { this.sync(); return this.fixed ?? this.epoch }
  private sync() {
    const at = native.now()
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
      clock.timers.set(id, { id, at: clock.elapsed + Math.max(0, delay), order: clock.order++, every, run, frame })
      clock.schedule()
      return id
    }
    const callback = (handler: any, args: any[]) => (typeof handler === 'function' ? () => handler.apply(w, args) : () => (0, eval)(String(handler)))
    const drop = (id: number) => { if (!clock.timers.delete(id) && id < 1e6) { native.clearTimeout(id); native.cancelAnimationFrame(id) } }
    w.setTimeout = (handler: any, delay = 0, ...args: any[]) => add(callback(handler, args), Number(delay) || 0)
    w.setInterval = (handler: any, delay = 0, ...args: any[]) => add(callback(handler, args), Math.max(1, Number(delay) || 0), Math.max(1, Number(delay) || 0))
    w.requestAnimationFrame = (handler: FrameRequestCallback) => add((now) => handler(now), 16 - (clock.elapsed % 16), undefined, true)
    w.requestIdleCallback = (handler: any) => add(() => handler({ didTimeout: false, timeRemaining: () => 50 }), 0)
    for (const name of ['clearTimeout', 'clearInterval', 'cancelAnimationFrame', 'cancelIdleCallback']) w[name] = drop
    performance.now = () => { clock.sync(); return clock.elapsed }
  }
  private next(limit: number) {
    let first: Timer | undefined
    for (const timer of this.timers.values()) if (timer.at <= limit && (!first || timer.at < first.at || (timer.at === first.at && timer.order < first.order))) first = timer
    return first
  }
  private schedule() {
    native.clearTimeout(this.wake)
    if (!this.running || this.busy) return
    const timer = this.next(Infinity)
    if (!timer) return
    this.sync()
    this.wake = native.setTimeout(() => { this.sync(); this.fire(this.elapsed); this.schedule() }, Math.max(0, timer.at - this.elapsed))
  }
  private runTimer(timer: Timer) {
    if (timer.every) timer.at += timer.every
    else this.timers.delete(timer.id)
    try { timer.run(this.elapsed) } catch (error) { native.setTimeout(() => { throw error }, 0) }
  }
  /** Fires what is due by `limit`, without moving the clock. */
  private fire(limit: number) {
    const due = [...this.timers.values()].filter((timer) => timer.at <= limit).sort((a, b) => a.at - b.at || a.order - b.order)
    for (const timer of due) if (this.timers.has(timer.id)) this.runTimer(timer)
  }
  private shift(ms: number) { this.epoch += ms; this.elapsed += ms }

  /** Moves through `ms`, firing every timer at its own moment. */
  async runFor(ms: number) {
    this.sync()
    this.busy = true
    const end = this.elapsed + ms
    for (let timer = this.next(end); timer; timer = this.next(end)) {
      if (timer.at > this.elapsed) this.shift(timer.at - this.elapsed)
      this.runTimer(timer)
      // Promises and message channels settle between timers, as they would on a real clock.
      await new Promise((resolve) => native.setTimeout(resolve, 0))
    }
    if (end > this.elapsed) this.shift(end - this.elapsed)
    this.busy = false
    this.realAt = native.now()
    this.schedule()
  }
  /** Jumps ahead like a laptop waking from sleep: what came due in between fires once. */
  async fastForward(ms: number) {
    this.sync()
    this.shift(ms)
    for (const timer of this.timers.values()) if (timer.every && timer.at < this.elapsed) timer.at = this.elapsed
    this.fire(this.elapsed)
    this.schedule()
  }
  async pauseAt(time: number) {
    this.sync()
    this.running = false
    if (time > this.epoch) await this.fastForward(time - this.epoch)
    else this.epoch = time
    native.clearTimeout(this.wake)
  }
  resume() { this.sync(); this.fixed = undefined; this.running = true; this.realAt = native.now(); this.schedule() }
  setFixedTime(time: number) { this.sync(); this.fixed = time }
  setSystemTime(time: number) { this.sync(); this.fixed = undefined; this.epoch = time }

  // ---- frame by frame

  private filming = false
  private filmStart = 0
  private wasRunning = true
  private readonly held = new Map<Animation, { from: number; base: number }>()
  readonly film = {
    begin: () => {
      this.install()
      this.sync()
      this.wasRunning = this.running
      this.running = false
      native.clearTimeout(this.wake)
      this.filming = true
      this.filmStart = this.elapsed
      this.held.clear()
      this.hold(true)
      const watch = () => { if (this.filming) { this.hold(false); native.requestAnimationFrame(watch) } }
      native.requestAnimationFrame(watch)
    },
    seek: async (ms: number) => {
      if (!this.filming) this.film.begin()
      this.hold(false)
      const target = this.filmStart + ms
      // Step at most a 60 Hz frame at a time, so what a timer starts begins on its own frame.
      while (this.elapsed < target - 1e-6) {
        await this.runFor(Math.min(1000 / 60, target - this.elapsed))
        if (this.place()) await new Promise((resolve) => native.requestAnimationFrame(resolve))
      }
      this.place()
      await new Promise((resolve) => native.requestAnimationFrame(resolve))
      this.hold(false)
    },
    end: () => {
      this.filming = false
      for (const animation of this.held.keys()) if (animation.playState === 'paused') animation.play()
      this.held.clear()
      this.running = this.wasRunning
      this.realAt = native.now()
      this.schedule()
    },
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
  private place() {
    let ended = false
    this.hold(false)
    for (const [animation, { from, base }] of this.held) {
      const time = base + (this.elapsed - from) * animation.playbackRate
      const end = Number(animation.effect?.getComputedTiming().endTime ?? Infinity)
      if (time >= end - 1e-6 && Number.isFinite(end)) { animation.finish(); this.held.delete(animation); ended = true } else animation.currentTime = time
    }
    return ended
  }
}
if (!w.__bonkerClock) Object.defineProperty(w, '__bonkerClock', { value: new PageClock(), enumerable: false, configurable: true })
