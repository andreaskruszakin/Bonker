import ENGINE from 'injected:index'
import { NAMES } from '../page/names.ts'
import type { PageHost, Remote, RemoteArg } from '../engine/driver.ts'
import { busyOnTheSide } from '../engine/alone.ts'
import type { Step } from '../page/select.ts'
import { asIs, within as inside, type Place } from '../page/place.ts'
import { atMost, deadline, functionText, isGone, WorldGone, pack, patience, sleep, TimeoutError, unpack, urlMatches, within, type Deadline, type Pattern, type UrlMatch } from './util.ts'
import { ElementHandle, JSHandle, one, quote, type Realm } from './handle.ts'
import { customEngineSource, FrameLocator, Locator, LocatorOwner, parseSelector, type ActionOptions, type DragOptions, type InputFiles, type KeyOptions, type OptionValues, type PointOptions, type ReadOptions } from './locator.ts'
import type { Page } from './page.ts'
import type { Response } from './network.ts'

export type WaitUntil = 'load' | 'domcontentloaded' | 'networkidle' | 'commit'
export type NavigateOptions = { timeout?: number; waitUntil?: WaitUntil; referer?: string }

/** Wraps the caller's function `f` for a call in the page. It is made outside the wrapper, so a name
 *  it uses is the page's own and never one of ours. */
export const around = (fn: string, params: string, call: string) => `((f) => function(${params}) { return ${call} })(${fn})`

/** One document's JavaScript world, with our in-page engine attached on first use. */
export class World {
  private engine?: Promise<string>
  readonly gone: Promise<never>
  private end!: (error: Error) => void
  dead = false
  constructor(readonly frame: Frame, readonly id: any, readonly key: object) {
    this.gone = new Promise((_, reject) => { this.end = reject })
    this.gone.catch(() => {})
  }
  helper() {
    // Without our script in the page the names are those of the world we run in. Firefox has one beside the page when
    // JavaScript is off, and the `Promise` of its `window` belongs to the page, where nothing ever runs.
    this.engine ??= this.frame._page.driver.evaluate(this.id, `(() => {const { ${NAMES} } = window.__bonkerWork?.names ?? globalThis; ${ENGINE}; ${customEngineSource()}; return __bonkerModule.engine})()`).then((remote) => remote.objectId!)
    this.engine.catch(() => {})
    return this.engine
  }
  destroy(reason: string) { this.dead = true; this.end(new WorldGone(reason)) }
}

type RunOptions = { handles?: JSHandle[]; limit?: Deadline; /** Look at once, and not after the frame that answers the last input. For a look that repeats by itself. */ now?: boolean; early?: boolean }

export class Frame extends LocatorOwner implements Realm {
  /** @internal */ _url = ''
  /** @internal */ _name = ''
  /** @internal */ _loaderId?: string
  /** @internal */ readonly _events = new Set<string>()
  /** @internal */ readonly _children = new Set<Frame>()
  /** @internal */ _detached = false
  /** Set while the frame has asked to go somewhere and has not got there yet. */
  /** @internal */ _leaving?: { loaderId?: string }
  /** @internal */ readonly _inflight = new Set<string>()
  /** The scripts on their way. @internal */ readonly _code = new Set<string>()
  /** When a script came that the document didn't wait for, such as one behind an `import()`. */
  private late = -Infinity
  /** @internal */ _codeCame() { if (this._events.has('domcontentloaded')) this.late = performance.now(); if (!this._code.size) this._changed() }
  /** Whether such a script may not have run yet. Nothing in the page tells that one is about to. */
  private fresh() { return performance.now() - this.late < 500 }
  private idleTimer?: NodeJS.Timeout
  private world?: World
  private readonly watchers = new Set<() => void>()
  /** @internal */ _failures: { loaderId?: string; error: string }[] = []

  /** @internal */ constructor(readonly _page: Page, readonly _id: string, readonly _parent: Frame | undefined) { super(); _parent?._children.add(this) }
  /** @internal */ get _owner() { return this }

  // ---- state, fed by the page

  /** @internal */ _changed() { for (const watcher of [...this.watchers]) watcher() }
  /** @internal */ _committed(url: string, name: string | undefined, loaderId: string | undefined) {
    const before = this._url
    this._url = url
    this._name = name ?? ''
    this._loaderId = loaderId
    if (!this._parent) this._page._goingTo = false
    this._events.clear()
    this._events.add('commit')
    for (const id of new Set([...this._inflight, ...this._code])) this.keep(id, before, loaderId)
    this.late = -Infinity
    if (!this._leaving?.loaderId || this._leaving.loaderId === loaderId) this._leaving = undefined
    this._idle()
    this._changed()
  }
  /** Forgets a request of the document that was here, and keeps one that the new document has sent already. Firefox can
   *  report that one first, and never says that the old page's last requests came to nothing. The referrer tells them
   *  apart. After a reload it is the same for both, so then the request counts for two more seconds at most. */
  private keep(id: string, before: string, loaderId: string | undefined) {
    const forget = () => { const known = this._inflight.delete(id); return this._code.delete(id) || known }
    const request = this._page._requestOf(id)
    if (!loaderId || request?.upcoming !== loaderId) return void forget()
    const sentBy = (page: string) => URL.canParse(page) && [new URL(page).origin + '/', page.split('#')[0]].includes(request.headers.referer)
    const [old, now] = [sentBy(before), sentBy(this._url)]
    if (old && !now) forget()
    else if (old || !now) setTimeout(() => { if (forget()) { this._idle(); this._changed() } }, 2000).unref()
  }
  /** @internal */ _idle() {
    clearTimeout(this.idleTimer)
    this._events.delete('networkidle')
    if (this._inflight.size) return
    this.idleTimer = setTimeout(() => { this._events.add('networkidle'); this._changed() }, 500)
    this.idleTimer.unref()
  }
  /** The document's world if it can be asked something right now, without waiting for one.
   * @internal */
  _live() { return this.world?.dead ? undefined : this.world }
  /** Whether the page gets round to a script of ours within `ms` milliseconds. One that never ends keeps it from that.
   *  True when there is no page to ask yet.
   * @internal */
  async _answers(ms: number): Promise<boolean> {
    const world = this._live()
    if (!world) return true
    let answered = false
    await atMost(Promise.race([this._page.driver.evaluate(world.id, '1').catch(() => {}), world.gone.catch(() => {})]).then(() => { answered = true }), ms)
    return answered
  }
  /** @internal */ _setWorld(world: World) { this.world?.destroy('Execution context was destroyed, most likely because of a navigation'); this.world = world; this._changed() }
  /** @internal */ _dropWorld(match: (world: World) => boolean, reason = 'Execution context was destroyed, most likely because of a navigation') { if (this.world && match(this.world)) { this.world.destroy(reason); this.world = undefined } }
  /** @internal */ _detach() {
    this._detached = true
    this._parent?._children.delete(this)
    this._dropWorld(() => true, 'Frame was detached')
    clearTimeout(this.idleTimer)
    this._changed()
  }
  /** Resolves when `ready` holds. Rechecked on every change to the frame, so there is no polling.
   * @internal */
  async _until(ready: () => boolean, limit: Deadline, message: () => string): Promise<void> {
    if (ready()) return
    let stop!: () => void
    const wait = new Promise<void>((resolve, reject) => {
      const check = () => { try { if (ready()) resolve() } catch (error) { reject(error) } }
      this.watchers.add(check)
      stop = () => this.watchers.delete(check)
    })
    try { await within(Promise.race([wait, this._page._gone.promise]), limit, message) } finally { stop() }
  }

  // ---- running code

  /** @internal */ async _world(limit: Deadline): Promise<World> {
    if (this._detached) throw new Error('Frame was detached')
    if (this.world && !this.world.dead) return this.world
    await this._until(() => { if (this._detached) throw new Error('Frame was detached'); return Boolean(this.world && !this.world.dead) }, limit, () => `Timeout ${limit.limit}ms exceeded waiting for the frame to load.`)
    return this.world!
  }
  /** Calls the in-page engine once, in whatever document is there now. A test's own code can read anything,
   * the colour halfway through a fade included, so it gets the page's next frame while an animation runs.
   * Our own reads need that only while something moves.
   * @internal */
  async _call(declaration: string, args: RemoteArg[], byValue: boolean, limit: Deadline, own = false): Promise<Remote> {
    const answer = this._page._answering()
    if (!answer) return this._send(declaration, args, byValue, limit)
    try { return await this._send(`function(...a) { return this.inFrame(() => (${declaration}).apply(this, a), ${answer.most}, ${own}) }`, args, byValue, limit) } catch (error) {
      // The input led to another page. That is the page to look at.
      if (!isGone(error) || this._detached || this._page.isClosed()) throw error
      return this._send(declaration, args, byValue, limit)
    } finally { answer.done() }
  }
  /** @internal */ async _appeared(most: number) { await this._send('function(t) { return this.appeared(t) }', [{ value: most }], true, deadline(1000, 1000)).catch(() => {}) }
  /** @internal */ async _drawn(most: number) { await this._send('function(t) { return this.drawn(t) }', [{ value: most }], true, deadline(most * 2, most * 2)).catch(() => {}) }
  /** The same without waiting for the frame that answers the last input.
   * @internal */
  async _send(declaration: string, args: RemoteArg[], byValue: boolean, limit: Deadline, _own?: boolean): Promise<Remote> {
    const world = await this._world(limit)
    const work = world.helper().then((helper) => this._page.driver.call(helper, declaration, args, byValue))
    work.catch(() => {})
    return Promise.race([work, world.gone])
  }
  /** Functions of the test that this frame has not answered, and that may not even have begun. @internal */ readonly _asked = new Set<symbol>()
  /** Those have begun. One that waits for the page's next frame could otherwise be overtaken by what the test does
   *  next, and miss the very event it was going to listen for.
   * @internal */
  async _looked() {
    // The function that was asked for a line ago may not have left yet.
    await new Promise((resolve) => setImmediate(resolve))
    if (!this._live() || this.arriving || !this._page._waited()) return
    const asked = [...this._asked]
    // A page that is stuck in one of them, on a request that the test holds back for instance, can't say so.
    await atMost(this._send('function() { return this.looked() }', [], true, deadline(3000, 3000)).catch(() => {}), 3000)
    for (const call of asked) this._asked.delete(call)
  }
  /** @internal */ async _film(call: 'begin' | 'seek' | 'end', t: number) { await this._call(`function(t) { return this.film.${call}(t) }`, [{ value: t }], true, deadline(60_000, 60_000)) }
  /** Forgets the page that opened this one, and says whether there was one. Our engine stays out of the page, because
   *  the next test may first register a selector of its own.
   * @internal */
  async _unlink() { return Boolean(await this._raw('Boolean(window.opener) && !(window.opener = null)')) }
  /** The value of a script, asked without our engine. @internal */
  async _raw(script: string): Promise<unknown> { return (await this._page.driver.evaluate((await this._world(deadline(undefined, this._page._timeout()))).id, script)).value }
  /** Runs init scripts in a document that missed them. No script of ours is in there yet, so it finds what they leave.
   * @internal */
  async _catchUp(scripts: string[]) {
    const { id } = await this._world(deadline(undefined, this._page._timeout()))
    const run = (script: string) => this._page.driver.evaluate(id, script)
    if ((await run('!window.__bonkerWork')).value) for (const script of scripts) await run(`${script}\n;0`).catch(() => {})
  }
  /** Runs a script at once, without the frame that answers the last input. A clock the test moves by hand
   * must not lose time to that.
   * @internal */
  async _now(script: string) { return unwrap((await this._send('function(t) { return this.evaluateText(t, null, []) }', [{ value: script }], true, deadline(0, 0))).value) }
  /** Calls an engine method that takes (steps, handles, ...rest). Survives navigations by asking again.
   * @internal */
  async _ask<T>(method: string, steps: Step[], rest: (left: any) => any[], { handles = [], limit = deadline(0, 0), now = false, early = now }: RunOptions = {}): Promise<T> {
    if (!early) await this._arrived()
    // How long the page has to be quiet before it may say that nothing can change it any more.
    let sure = this._page._knowable() ? 50 : 0
    let refused = 0
    for (;;) {
      const args = [{ value: steps }, { value: rest(limit.page(sure)) }, ...handles.map((handle) => ({ objectId: handle._objectId }))]
      try {
        // The page answers by itself. The extra second only covers a page that has stopped running.
        const { value } = await within(this[now ? '_send' : '_call'](`function(s, r, ...h) { return this.${method}(s, h, ...r) }`, args, true, limit, true), limit, () => 'hung', 1000)
        if (value?.failed === 'still' && this._page._loading(patience.ms) && !limit.over()) continue
        // Something outside may still change it, so ask again. Mostly that is over in a moment. When it isn't, the page
        // takes twice as long to say so each time, up to 1.6 s. The runner's own work on other tests is no reason to slow down.
        if (value?.failed === 'idle' && !(await this._page._leftAlone(value.windows))) { if (!busyOnTheSide() && ++refused > 4) sure = Math.min(sure * 2, 1600); continue }
        return value as T
      } catch (error) {
        if (!isGone(error) || this._page.isClosed() || this._detached || handles.length) throw error
        if (limit.over()) throw new TimeoutError('hung')
        await sleep(1)
      }
    }
  }
  /** @internal */ async _evaluate(fn: Function | string, arg: unknown, asHandle: boolean, before: { steps?: Step[]; all?: boolean; limit?: Deadline; handles?: JSHandle[] } = {}): Promise<any> {
    const call = Symbol()
    this._asked.add(call)
    try { return await this._evaluated(fn, arg, asHandle, before) } finally { this._asked.delete(call) }
  }
  private async _evaluated(fn: Function | string, arg: unknown, asHandle: boolean, before: { steps?: Step[]; all?: boolean; limit?: Deadline; handles?: JSHandle[] }): Promise<any> {
    await this._arrived()
    const limit = before.limit ?? deadline(0, 0)
    const used: JSHandle[] = []
    const packed = pack(arg, used, (value) => value instanceof JSHandle)
    const count = used.length
    const handles = [...used, ...(before.handles ?? [])].map((handle) => ({ objectId: handle._objectId }))
    const text = typeof fn === 'string'
    if (asHandle) {
      const declaration = text ? 'function(t, a, ...h) { return this.handleText(t, a, h) }' : around(functionText(fn), 't, a, ...h', 'f(this.parse(a, h))')
      return this._handle(await this._call(declaration, [{ value: text ? fn : null }, { value: packed }, ...handles], false, limit))
    }
    if (before.steps) {
      const body = functionText(fn as Function)
      const { value } = before.all
        ? await this._call(around(body, 's, a, c, ...h', 'this.evaluateAll(s, f, a, h, c)'), [{ value: before.steps }, { value: packed }, { value: count }, ...handles], true, limit)
        : await this._call(around(body, 's, a, c, ...h', 'this.evaluateOn(s, f, a, h, c)'), [{ value: before.steps }, { value: packed }, { value: count }, ...handles], true, limit)
      return value.failed ? value : unwrap(value)
    }
    const { value } = await this._call(text ? 'function(t, a, ...h) { return this.evaluateText(t, a, h) }' : around(functionText(fn), 't, a, ...h', 'this.evaluate(f, a, h)'), [{ value: text ? fn : null }, { value: packed }, ...handles], true, limit)
    return unwrap(value)
  }
  /** @internal */ _release(objectId: string) { this._page.driver.release(objectId) }
  /** @internal */ _handle(remote: Remote): JSHandle { return remote.subtype === 'node' ? new ElementHandle(this, remote) : new JSHandle(this, remote) }

  async evaluate<R, A = void>(fn: string | ((arg: A) => R | Promise<R>), arg?: A): Promise<Awaited<R>> { return this._evaluate(fn as any, arg, false) }
  async evaluateHandle(fn: string | ((arg: any) => any), arg?: unknown): Promise<JSHandle> { return this._evaluate(fn, arg, true) }

  // ---- where it is

  page() { return this._page }
  name() { return this._name }
  url() { return this._url }
  parentFrame() { return this._parent ?? null }
  childFrames() { return [...this._children] }
  isDetached() { return this._detached }
  async title(): Promise<string> { return this.evaluate(() => document.title) }
  /** The page's HTML. With `includeShadow` its open shadow roots are in it, as templates that build them again. */
  async content({ includeShadow = false }: { includeShadow?: boolean } = {}): Promise<string> {
    return this.evaluate((includeShadow) => {
      const root = document.documentElement as HTMLElement | null
      const shadowRoots: ShadowRoot[] = []
      const collect = (from: Document | ShadowRoot) => { for (const { shadowRoot } of from.querySelectorAll('*')) if (shadowRoot) { shadowRoots.push(shadowRoot); collect(shadowRoot) } }
      if (includeShadow) collect(document)
      const open = root ? (root.cloneNode(false) as HTMLElement).outerHTML.replace(/<\/html>$/, '') : ''
      const html = root && shadowRoots.length ? `${open}${root.getHTML({ shadowRoots })}</html>` : root?.outerHTML ?? ''
      return (document.doctype ? new XMLSerializer().serializeToString(document.doctype) : '') + html
    }, includeShadow)
  }
  async setContent(html: string, options: NavigateOptions = {}) {
    const limit = deadline(options.timeout, this._page._navigationTimeout())
    this._events.clear()
    this._events.add('commit')
    // document.open keeps the world, so load events of the new content reach us as usual.
    await this.evaluate((text) => { document.open(); document.write(text); document.close() }, html)
    const state = options.waitUntil ?? 'load'
    const ready = await this.evaluate(() => document.readyState)
    if (ready !== 'loading') { this._events.add('domcontentloaded') }
    if (ready === 'complete') this._events.add('load')
    await this._until(() => this._events.has(state), limit, () => `frame.setContent: Timeout ${limit.limit}ms exceeded.`)
  }
  async goto(url: string, options: NavigateOptions = {}): Promise<Response | null> {
    if (/^\w+:\/\/[^/?#]*@/.test(url)) this._page.context()._spoil('a login')
    try { return await this.travel(url, options) } finally { if (!this._parent) this._page._goingTo = false }
  }
  private async travel(url: string, options: NavigateOptions): Promise<Response | null> {
    const page = this._page
    const limit = deadline(options.timeout, page._navigationTimeout())
    const target = page._resolve(url)
    const until = options.waitUntil ?? 'load'
    const late = () => `page.goto: Timeout ${limit.limit}ms exceeded.\nCall log:\n  - navigating to "${target}", waiting until "${until}"\n`
    this._failures = []
    this.trip = this.arriving = undefined
    page._unseen = false
    if (!this._parent) page._goingTo = true
    const { loaderId, error } = await within(Promise.race([page.driver.navigate(this._id, target, options.referer), page._gone.promise]), limit, late)
    const moved = () => (loaderId ? page._moved.get(loaderId) : undefined)
    if (error && !moved()) throw new Error(`page.goto: ${error} at ${target}`)
    if (loaderId) {
      await this._until(() => {
        const step = moved()
        if (step) return Boolean(step.loaderId && this._loaderId === step.loaderId)
        const failure = this._failures.find((entry) => entry.loaderId === loaderId)
        if (failure) throw new Error(`page.goto: ${failure.error} at ${target}`)
        if (this._loaderId === loaderId) return true
        if (page._documents.get(loaderId)?._superseded) throw new Error(`page.goto: Navigation to "${target}" is interrupted by another navigation`)
        return false
      }, limit, late)
      if (!this._parent) page._stale = 0
    }
    await this._until(() => until === 'commit' || this._events.has(until), limit, late)
    if (until === 'load' && loaderId) this._arrive()
    return loaderId ? page._documents.get(moved()?.loaderId ?? loaderId)?.request._response ?? null : null
  }
  private arriving?: Promise<void>
  /** `load` fires before lazy code has arrived and run. A look that gets one chance, such as an evaluate
   * or a count, waits for that code. An assertion that waits anyway starts right away, and a test that
   * goes straight on to another page never pays for it.
   * @internal */
  _arrive() {
    const trip = this.trip = {}
    const wait = this._calm(300, () => this.trip !== trip).then(() => { if (this.trip === trip) this.arriving = undefined })
    this.arriving = wait
  }
  private trip?: object
  /** @internal */ _landed() { this._page.mainFrame().trip = this.trip = this._page.mainFrame().arriving = this.arriving = undefined }
  /** @internal */ async _arrived() { await this._page.mainFrame().arriving; await this.arriving }
  /** Waits for lazy code and gives it 20 turns to put itself on the page, 300 ms at most, so what
   * follows sees the page a person would.
   * @internal */
  async _calm(most = 300, left = () => false) {
    const limit = deadline(most, most)
    try {
      for (let turn = 0; turn < 6 && !limit.over() && !left(); turn++) {
        await this._until(() => !this._code.size, limit, () => '')
        await within(this._call('function(f) { return this.built(20, f) }', [{ value: this.fresh() }], true, limit), limit, () => '')
        if (!this._code.size) return
      }
    } catch { /* still busy, or already somewhere else: the caller's own waits take over */ }
  }
  private _touched?: World
  /** Before the first input in a new document, and before the first read of an element, the page has to
   * have finished building itself, a second at most. Time in which it was frozen doesn't count, up to
   * 2.5 s in all. A person never clicks or reads sooner, and an app is allowed to rely on that.
   * @internal */
  async _ready() {
    const world = this.world
    if (!world || world === this._touched) return
    this._touched = world
    const code = deadline(1000, 1000)
    const limit = deadline(2500, 2500)
    try {
      while (!code.over()) {
        await this._until(() => !this._code.size, code, () => '')
        await this._call('function(t, l, f) { return this.calm(t, l, f) }', [{ value: Math.max(1, code.left()) }, { value: limit.left() }, { value: this.fresh() }], true, limit)
        if (!this._code.size) return
      }
    } catch { /* as above */ }
  }
  private _seen?: World
  /** Whether this frame has a process of its own and no press has waited for its document yet.
   * @internal */
  _apart() { const { world } = this; return Boolean(world && this._parent && world !== this._seen && world.key !== this._page.mainFrame().world?.key) }
  /** The document that input of its own needn't wait for any more. A press into a frame still has to. */
  private _open?: World
  /** Before the first input, a document with frames in it must also have been on the screen: a browser drops a
   * press into a frame it hasn't drawn yet, and one that somebody else started may drop any press before that.
   * `own` input is known to go to this document and not into a frame. Answers whether there was anything to wait for.
   * @internal */
  async _shown(own = false): Promise<boolean> {
    await this._ready()
    const world = this.world
    if (!world || world === this._seen || (own && world === this._open)) return false
    this._seen = world
    try {
      const { value } = await this._call('function(t, e, o) { return this.shown(t, e, o) }', [{ value: 1000 }, { value: !this._parent && Boolean(this._page.context().browser()?._ours) }, { value: own }], true, deadline(1500, 1500))
      if (value === null && this._seen === world) { this._seen = undefined; this._open = world }
      if (!this._parent) return Boolean(value)
      // Presses go through the page around this frame, so that has to have drawn with the frame in it.
      await this._page.mainFrame()._drawn(500)
      return true
    } catch { return false }
  }
  async waitForLoadState(state: WaitUntil = 'load', options: { timeout?: number } = {}) {
    const limit = deadline(options.timeout, this._page._navigationTimeout())
    await this._until(() => this._events.has(state), limit, () => `page.waitForLoadState: Timeout ${limit.limit}ms exceeded.`)
  }
  async waitForURL(url: UrlMatch, options: NavigateOptions = {}) {
    const limit = deadline(options.timeout, this._page._navigationTimeout())
    const state = options.waitUntil ?? 'load'
    await this._until(() => urlMatches(this._page._baseURL(), this._url, url) && (state === 'commit' || this._events.has(state)), limit, () => `page.waitForURL: Timeout ${limit.limit}ms exceeded.\nwaiting for navigation to "${String(url)}" until "${state}", the page is at ${this._url}`)
  }
  async waitForNavigation(options: NavigateOptions & { url?: UrlMatch } = {}): Promise<Response | null> {
    const limit = deadline(options.timeout, this._page._navigationTimeout())
    const before = this._moves
    const state = options.waitUntil ?? 'load'
    await this._until(() => this._moves !== before && urlMatches(this._page._baseURL(), this._url, options.url) && (state === 'commit' || this._events.has(state)), limit, () => `page.waitForNavigation: Timeout ${limit.limit}ms exceeded.`)
    return (this._loaderId && this._page._documents.get(this._loaderId)?.request._response) || null
  }
  /** @internal */ _moves = 0
  async waitForTimeout(ms: number) { await sleep(ms) }
  async waitForFunction(fn: string | ((arg: any) => any), arg?: unknown, options: { timeout?: number; polling?: number | 'raf' } = {}): Promise<JSHandle> {
    const limit = deadline(options.timeout, this._page._timeout())
    const used: JSHandle[] = []
    const packed = pack(arg, used, (value) => value instanceof JSHandle)
    const call = 'this.waitForFunction(f, a, h, t, p)'
    const declaration = typeof fn === 'string' ? `function(a, t, p, ...h) { const f = this.textFunction(${JSON.stringify(fn)}); return ${call} }` : around(functionText(fn), 'a, t, p, ...h', call)
    const late = `page.waitForFunction: Timeout ${limit.limit}ms exceeded.`
    for (;;) {
      try {
        const remote = await within(this._call(declaration, [{ value: packed }, { value: limit.left() }, { value: options.polling ?? 'raf' }, ...used.map((handle) => ({ objectId: handle._objectId }))], false, limit), limit, () => late, 1000)
        return this._handle(remote)
      } catch (error) {
        if (/__bonker_timeout__/.test((error as Error).message)) throw new TimeoutError(late)
        if (!isGone(error) || this._page.isClosed() || this._detached) throw error
        await sleep(1)
      }
    }
  }

  // ---- elements

  /** @internal */ _locate(steps: Step[], text: string): Locator { return new Locator(this, [], steps, text) }
  locator(selector: string | Locator, options?: Parameters<Locator['filter']>[0]): Locator {
    if (selector instanceof Locator) return options ? selector.filter(options) : selector
    const found = parseSelector(selector)
    const made = new Locator(this, found.path, found.steps, `locator(${quote(selector)})`)
    return options ? made.filter(options) : made
  }
  frameLocator(selector: string): FrameLocator { return new FrameLocator(this.locator(selector)) }
  async $(selector: string, options?: { strict?: boolean }): Promise<ElementHandle | null> { return one(await this.$$(selector), selector, options?.strict ?? this._strict()) }
  async $$(selector: string): Promise<ElementHandle[]> { return this.locator(selector)._plain().elementHandles() }
  async $eval(selector: string, fn: (element: any, arg: any) => any, arg?: unknown) { return this.locator(selector).first()._plain().evaluate(fn, arg) }
  async $$eval(selector: string, fn: (elements: any[], arg: any) => any, arg?: unknown) { return this.locator(selector)._plain().evaluateAll(fn, arg) }
  async waitForSelector(selector: string, options: { state?: 'attached' | 'detached' | 'visible' | 'hidden'; timeout?: number; strict?: boolean } = {}): Promise<ElementHandle | null> {
    const locator = this._by(selector, options)
    await locator.waitFor(options)
    return options.state === 'hidden' || options.state === 'detached' ? null : (await locator.elementHandles())[0] ?? null
  }
  /** @internal */ _strict() { return Boolean(this._page.context()._options.strictSelectors) }
  /** @internal */ _by(selector: string, { strict = this._strict() }: { strict?: boolean } = {}) { const locator = this.locator(selector); return (strict ? locator : locator.first())._plain() }
  click(selector: string, options?: PointOptions) { return this._by(selector, options).click(options) }
  dblclick(selector: string, options?: PointOptions) { return this._by(selector, options).dblclick(options) }
  tap(selector: string, options?: PointOptions) { return this._by(selector, options).tap(options) }
  hover(selector: string, options?: PointOptions) { return this._by(selector, options).hover(options) }
  fill(selector: string, value: string, options?: ActionOptions) { return this._by(selector, options).fill(value, options) }
  type(selector: string, text: string, options?: KeyOptions) { return this._by(selector, options).pressSequentially(text, options) }
  press(selector: string, key: string, options?: KeyOptions) { return this._by(selector, options).press(key, options) }
  focus(selector: string, options?: ReadOptions) { return this._by(selector, options).focus(options) }
  check(selector: string, options?: PointOptions) { return this._by(selector, options).check(options) }
  uncheck(selector: string, options?: PointOptions) { return this._by(selector, options).uncheck(options) }
  setChecked(selector: string, checked: boolean, options?: PointOptions) { return this._by(selector, options).setChecked(checked, options) }
  selectOption(selector: string, values: OptionValues, options?: ActionOptions) { return this._by(selector, options).selectOption(values, options) }
  setInputFiles(selector: string, files: InputFiles, options?: ActionOptions) { return this._by(selector, options).setInputFiles(files, options) }
  textContent(selector: string, options?: ReadOptions) { return this._by(selector, options).textContent(options) }
  innerText(selector: string, options?: ReadOptions) { return this._by(selector, options).innerText(options) }
  innerHTML(selector: string, options?: ReadOptions) { return this._by(selector, options).innerHTML(options) }
  inputValue(selector: string, options?: ReadOptions) { return this._by(selector, options).inputValue(options) }
  getAttribute(selector: string, name: string, options?: ReadOptions) { return this._by(selector, options).getAttribute(name, options) }
  isVisible(selector: string, options?: ReadOptions) { return this._by(selector, options).isVisible(options) }
  isHidden(selector: string, options?: ReadOptions) { return this._by(selector, options).isHidden(options) }
  isEnabled(selector: string, options?: ReadOptions) { return this._by(selector, options).isEnabled(options) }
  isDisabled(selector: string, options?: ReadOptions) { return this._by(selector, options).isDisabled(options) }
  isEditable(selector: string, options?: ReadOptions) { return this._by(selector, options).isEditable(options) }
  isChecked(selector: string, options?: ReadOptions) { return this._by(selector, options).isChecked(options) }
  dispatchEvent(selector: string, type: string, init?: Record<string, unknown>, options?: ReadOptions) { return this._by(selector, options).dispatchEvent(type, init, options) }
  dragAndDrop(source: string, target: string, options?: DragOptions) { return this._by(source, options).dragTo(this._by(target, options), options) }
  async addScriptTag({ url, path, content, type }: { url?: string; path?: string; content?: string; type?: string } = {}): Promise<ElementHandle> {
    if (path) content = `${await (await import('node:fs/promises')).readFile(path, 'utf8')}\n//# sourceURL=${path}`
    return this.evaluateHandle(async ({ url, content, type }) => {
      const script = document.createElement('script')
      if (type) script.type = type
      const loaded = url ? new Promise((resolve, reject) => { script.onload = resolve; script.onerror = () => reject(new Error(`Failed to load script at ${url}`)) }) : undefined
      if (url) script.src = url; else script.text = content ?? ''
      document.head.append(script)
      await loaded
      return script
    }, { url, content, type }) as Promise<ElementHandle>
  }
  async addStyleTag({ url, path, content }: { url?: string; path?: string; content?: string } = {}): Promise<ElementHandle> {
    if (path) content = await (await import('node:fs/promises')).readFile(path, 'utf8')
    return this.evaluateHandle(async ({ url, content }) => {
      const node = url ? Object.assign(document.createElement('link'), { rel: 'stylesheet', href: url }) : Object.assign(document.createElement('style'), { textContent: content })
      const loaded = new Promise((resolve, reject) => { node.onload = resolve; node.onerror = () => reject(new Error(`Failed to load stylesheet at ${url}`)) })
      document.head.append(node)
      await loaded
      return node
    }, { url, content }) as Promise<ElementHandle>
  }
  async frameElement(): Promise<ElementHandle> {
    const parent = this._parent
    if (!parent) throw new Error('Main frame has no element')
    for (const handle of await parent.locator('iframe, frame').elementHandles()) if ((await handle.contentFrame()) === this) return handle
    throw new Error('Frame has been detached.')
  }
  /** How the page draws this frame's content.
   * @internal */
  async _place(): Promise<Place> {
    if (!this._parent) return asIs
    const { value } = await this._call('function() { return this.framePlace() }', [], true, deadline(5000, 5000))
    if (!value.partial) return value.place
    const holder = await this.frameElement()
    const { value: place } = await this._parent._call('function(e) { return this.placeOf(e) }', [{ objectId: holder._objectId }], true, deadline(5000, 5000))
    return inside(await this._parent._place(), place)
  }
}

export function unwrap(value: any) {
  if (value.e) {
    const { name, message, stack } = value.e
    const error = new Error(message)
    error.name = name
    ;(error as any).pageStack = stack
    throw error
  }
  return unpack(value.v)
}
export type { ActionOptions, PageHost, Pattern }
