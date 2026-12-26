import VALUES from 'injected:values'
import type { Remote, RemoteArg, WorkerDriver } from '../engine/driver.ts'
import { around, unwrap } from './frame.ts'
import { JSHandle, type Realm } from './handle.ts'
import { deadline, Emitter, functionText, pack, within, type EventOptions } from './util.ts'

/** A script that runs beside the page: a web worker, or a service worker. */
export class Worker implements Realm {
  private readonly events = new Emitter()
  private helper?: Promise<string>
  private readonly gone: Promise<never>
  private end!: (error: Error) => void
  /** @internal */ constructor(private readonly driver: WorkerDriver, private readonly timeout: () => number) {
    this.gone = new Promise((_, reject) => { this.end = reject })
    this.gone.catch(() => {})
  }
  /** @internal */ _closed() { this.end(new Error('Target page, context or browser has been closed')); this.events.emit('close', this) }
  /** @internal */ _heard(name: string) { return this.events.listenerCount(name) }
  /** @internal */ _emit(name: string, payload: unknown) { this.events.emit(name, payload) }

  url() { return this.driver.url }
  async evaluate<R, A = void>(fn: string | ((arg: A) => R | Promise<R>), arg?: A): Promise<Awaited<R>> { return this._evaluate(fn as any, arg, false) }
  async evaluateHandle(fn: string | ((arg: any) => any), arg?: unknown): Promise<JSHandle> { return this._evaluate(fn, arg, true) }
  /** @internal */ async _evaluate(fn: Function | string, arg: unknown, asHandle: boolean): Promise<any> {
    const used: JSHandle[] = []
    const packed = pack(arg, used, (value) => value instanceof JSHandle)
    const text = typeof fn === 'string'
    const args: RemoteArg[] = [{ value: text ? fn : null }, { value: packed }, ...used.map((handle) => ({ objectId: handle._objectId }))]
    if (asHandle) return new JSHandle(this, await this.call(text ? 'function(t, a, ...h) { return this.handleText(t, a, h) }' : around(functionText(fn), 't, a, ...h', 'f(this.parse(a, h))'), args, false))
    return unwrap((await this.call(text ? 'function(t, a, ...h) { return this.evaluateText(t, a, h) }' : around(functionText(fn), 't, a, ...h', 'this.evaluate(f, a, h)'), args, true)).value)
  }
  /** @internal */ _release(objectId: string) { this.driver.release(objectId) }
  private async call(declaration: string, args: RemoteArg[], byValue: boolean): Promise<Remote> {
    this.helper ??= this.driver.ready.then(() => this.driver.evaluate(`(() => {${VALUES}; return __bonkerModule.values})()`)).then((remote) => remote.objectId!)
    const work = this.helper.then((helper) => this.driver.call(helper, declaration, args, byValue))
    work.catch(() => {})
    return Promise.race([work, this.gone])
  }

  on(name: 'close' | 'console', handler: (payload: any) => any): this { this.events.on(name, handler); return this }
  once(name: 'close' | 'console', handler: (payload: any) => any): this { this.events.once(name, handler); return this }
  addListener(name: 'close' | 'console', handler: (payload: any) => any): this { return this.on(name, handler) }
  prependListener(name: 'close' | 'console', handler: (payload: any) => any): this { this.events.prependListener(name, handler); return this }
  off(name: 'close' | 'console', handler: (payload: any) => any): this { this.events.off(name, handler); return this }
  removeListener(name: 'close' | 'console', handler: (payload: any) => any): this { return this.off(name, handler) }
  async waitForEvent(name: 'close' | 'console', options: EventOptions = {}): Promise<any> {
    const { predicate, timeout } = typeof options === 'function' ? { predicate: options, timeout: undefined } : options
    const limit = deadline(timeout, this.timeout())
    let stop!: () => void
    const wait = new Promise((resolve, reject) => {
      const handler = async (payload: any) => { try { if (!predicate || (await predicate(payload))) resolve(payload) } catch (error) { reject(error) } }
      this.events.on(name, handler)
      stop = () => this.events.off(name, handler)
    })
    try { return await within(name === 'close' ? wait : Promise.race([wait, this.gone]), limit, () => `worker.waitForEvent: Timeout ${limit.limit}ms exceeded while waiting for event "${name}"`) } finally { stop() }
  }
}
