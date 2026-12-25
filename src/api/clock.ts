import CLOCK from 'injected:clock'
import type { BrowserContext } from './context.ts'
import type { ClockState } from '../page/clock.ts'

const ticks = (value: number | string) => {
  if (typeof value === 'number') return value
  const parts = value.split(':').map(Number)
  if (parts.length > 3 || parts.some(Number.isNaN)) throw new Error('Clock only understands numbers, "mm:ss" and "hh:mm:ss"')
  return parts.reduce((total, part) => total * 60 + part, 0) * 1000
}
const moment = (value: number | string | Date) => { const time = typeof value === 'number' ? value : new Date(value).getTime(); if (Number.isNaN(time)) throw new Error(`Invalid date: ${value}`); return time }

/** Date and timers under the test's control, in every page of the context and in pages opened later. */
export class Clock {
  private state?: ClockState
  constructor(private readonly context: BrowserContext) {}
  /** The clock's own source, for pages that need it before anything else runs.
   * @internal */
  static source = CLOCK as string
  /** @internal */ _script() { return this.state ? `${CLOCK};window.__bonkerClock.install(${JSON.stringify(this.state)})` : undefined }

  private current() {
    const { state } = this
    if (state?.running) { const now = Date.now(); state.epoch += now - state.at; state.at = now }
    return (this.state ??= { epoch: Date.now(), at: Date.now(), running: true })
  }
  /** Changes the clock here, in each open page, and for pages still to come. */
  private async apply(change: (state: ClockState) => void, call?: string) {
    const fresh = !this.state
    const state = this.current()
    const before = { ...state }
    change(state)
    state.at = Date.now()
    await this.context._setClock(this._script()!)
    await Promise.all(this.context.pages().flatMap((page) => page.frames()).map((frame) => frame.evaluate(`${CLOCK};${fresh ? `window.__bonkerClock.install(${JSON.stringify(call ? before : state)});` : ''}${call ?? (fresh ? '' : `window.__bonkerClock.install(${JSON.stringify(state)})`)}`).catch((error) => { if (!/closed|destroyed|detached|navigat/i.test(error.message)) throw error })))
  }
  async install({ time }: { time?: number | string | Date } = {}) { await this.apply((state) => { if (time !== undefined) state.epoch = moment(time); state.running = true }) }
  async fastForward(value: number | string) { const ms = ticks(value); await this.apply((state) => { state.epoch += ms }, `window.__bonkerClock.fastForward(${ms})`) }
  async runFor(value: number | string) { const ms = ticks(value); await this.apply((state) => { state.epoch += ms }, `window.__bonkerClock.runFor(${ms})`) }
  async pauseAt(value: number | string | Date) { const time = moment(value); await this.apply((state) => { state.epoch = time; state.running = false }, `window.__bonkerClock.pauseAt(${time})`) }
  async resume() { await this.apply((state) => { state.running = true; state.fixed = undefined }, 'window.__bonkerClock.resume()') }
  async setFixedTime(value: number | string | Date) { const time = moment(value); await this.apply((state) => { state.fixed = time }, `window.__bonkerClock.setFixedTime(${time})`) }
  async setSystemTime(value: number | string | Date) { const time = moment(value); await this.apply((state) => { state.epoch = time; state.fixed = undefined }, `window.__bonkerClock.setSystemTime(${time})`) }
}
