import type { RawSession } from '../engine/driver.ts'
import { Emitter } from './util.ts'

/** A line to the browser's own protocol. Every event has its own name, and `event` hears them all. */
export class CDPSession extends Emitter {
  /** @internal */ constructor(private readonly session: RawSession) {
    super()
    session.onevent = (method, params) => { this.emit(method, params); this.emit('event', { method, params }) }
    session.onclose = () => this.emit('close', this)
  }
  send(method: string, params?: Record<string, any>): Promise<any> { return this.session.send(method, params) }
  async detach() { await this.session.detach() }
}
