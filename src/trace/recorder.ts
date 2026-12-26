// Records one browser context: its calls, what the pages looked like around each, a filmstrip,
// the console and the network. One recorder is one `.trace` and one `.network` file in the zip.
import RECORD from 'injected:record'
import type { BrowserContext } from '../api/context.ts'
import type { Frame, World } from '../api/frame.ts'
import type { Locator } from '../api/locator.ts'
import type { Page } from '../api/page.ts'
import { imageSize, sleep } from '../api/util.ts'
import type { Capture } from '../page/record.ts'
import { fromWall, idOf, now, VERSION, wallTime, type Bundle, type StackFrame } from './bundle.ts'
import { Network } from './network.ts'
import type { TraceOptions } from './modes.ts'

/** How long a snapshot may hold up the call it belongs to. */
const PATIENCE = 1500
/** Pictures in the filmstrip are at least this far apart, except just after something was done. */
const GAP = 200
const LIVELY = 500

type Script = { object: Promise<string>; stale: boolean; children: Set<Frame> }
type Filmed = { last: number; data?: Buffer; waiting?: { data: Buffer; at: number }; timer?: NodeJS.Timeout; lively: number; stop: () => void }
export type Phase = 'before' | 'input' | 'after'
export type CallInfo = { id: string; class: string; method: string; title?: string; params: Record<string, unknown>; stack: StackFrame[]; page?: Page; parent?: string }

export const errorOf = (error: unknown) => {
  const { name = 'Error', message = String(error), stack } = (error ?? {}) as Error
  return { name, message, stack: stack ?? '' }
}
/** What the first line of every `.trace` file says about it. */
export const heading = (from: 'testRunner' | 'library', title: string | undefined, more: object) => JSON.stringify({ version: VERSION, type: 'context-options', origin: from, browserName: '', platform: process.platform, wallTime: wallTime(now()), monotonicTime: now(), title, options: {}, sdkLanguage: 'javascript', ...more })

export class Recorder {
  readonly lines: string[] = []
  private readonly groups: { id: string; inside?: string }[] = []
  private readonly network: Network
  private readonly scripts = new WeakMap<World, Script>()
  private readonly queues = new Map<Page, Promise<unknown>>()
  private readonly films = new Map<Page, Filmed>()
  private readonly pictures = new Map<string, Buffer>()
  private over = false
  readonly began = now()

  constructor(readonly context: BrowserContext, private readonly options: Pick<TraceOptions, 'screenshots' | 'snapshots'>, title?: string) {
    this.network = Network.of(context)
    const { baseURL, viewport, deviceScaleFactor, isMobile, userAgent } = context._options
    this.lines.push(heading('library', title, { browserName: context.browser()?.browserType().name() ?? '', contextId: idOf(context, 'context'), options: { baseURL, viewport: viewport === undefined ? { width: 1280, height: 720 } : viewport ?? undefined, deviceScaleFactor, isMobile, userAgent } }))
    for (const page of context.pages()) this.opened(page)
    context.on('page', this.opened)
  }
  private write(event: object) { if (!this.over) this.lines.push(JSON.stringify(event)) }
  private event(page: Page, method: string, params: object) { this.write({ type: 'event', time: now(), class: 'BrowserContext', method, params: { pageId: idOf(page, 'page'), ...params }, pageId: idOf(page, 'page') }) }

  private readonly opened = (page: Page) => {
    if (this.over || this.queues.has(page)) return
    this.queues.set(page, Promise.resolve())
    this.event(page, 'page', {})
    page.on('close', this.closed)
    page.on('download', this.downloaded)
    if (this.options.screenshots) this.film(page)
  }
  private readonly closed = (page: Page) => { this.event(page, 'pageClosed', {}) }
  private readonly downloaded = (download: { page(): Page; url(): string; suggestedFilename(): string }) => { this.event(download.page(), 'download', { url: download.url(), suggestedFilename: download.suggestedFilename() }) }

  // ---- what a page says by itself

  console(page: Page, { type, text, args, location: { url, lineNumber, columnNumber } }: { type: string; text: string; args: { value?: unknown; description?: string }[]; location: { url: string; lineNumber: number; columnNumber: number } }) {
    this.write({ type: 'console', time: now(), pageId: idOf(page, 'page'), messageType: type, text, args: args.map(({ value, description }) => ({ preview: description ?? String(value), value: typeof value === 'object' ? undefined : value })), location: { url, lineNumber: Math.max(0, lineNumber), columnNumber: Math.max(0, columnNumber) } })
  }
  pageError(page: Page, error: { name: string; message: string; stack: string }) {
    const at = /\(?((?:https?|file|blob):[^\s)]+?):(\d+):(\d+)\)?/.exec(error.stack)
    this.event(page, 'pageError', { error: { error: { name: error.name, message: error.message, stack: error.stack } }, location: { url: at?.[1] ?? page.url(), line: Number(at?.[2] ?? 0), column: Number(at?.[3] ?? 0) } })
  }
  dialog(page: Page, { type, message, defaultValue }: { type: string; message: string; defaultValue: string }) { this.event(page, 'dialog', { type, message, defaultValue }) }

  // ---- calls

  /** Holds a place in the file. A line that names a snapshot goes before the snapshot, and is only written once there is one to name. */
  private slot() { return this.lines.push('') - 1 }
  private fill(slot: number, event: object) { if (!this.over) this.lines[slot] = JSON.stringify(event) }
  async begin(call: CallInfo, startTime: number, look: boolean, target?: Locator) {
    const slot = this.slot()
    const { id, page, parent, stack, title, params } = call
    const event = { type: 'before', callId: id, stepId: id, startTime, title, class: call.class, method: call.method, params, stack, pageId: page && idOf(page, 'page'), parentId: parent }
    this.fill(slot, event)
    if (page) this.wake(page)
    if (!look || !page) return
    // An earlier look at this page shows the moment before, unless this is the first.
    const beforeSnapshot = await this.snapshot(page, id, 'before', target)
    if (beforeSnapshot) this.fill(slot, { ...event, beforeSnapshot })
  }
  /** What a call sits under: the group opened last, unless the test has gone into another step since. */
  under(step?: string) { const group = this.groups.at(-1); return group && group.inside === step ? group.id : step }
  openGroup(id: string, step?: string) { this.groups.push({ id, inside: step }) }
  closeGroup() { return this.groups.pop()?.id }
  log(id: string, message: string) { this.write({ type: 'log', callId: id, time: now(), message }) }
  /** The moment of a click: where the pointer is and what is under it. */
  async input(id: string, page: Page, point: { x: number; y: number }, look: boolean, target?: Locator) {
    const slot = this.slot()
    this.fill(slot, { type: 'input', callId: id, point })
    const inputSnapshot = look ? await this.snapshot(page, id, 'input', target) : undefined
    if (inputSnapshot) this.fill(slot, { type: 'input', callId: id, point, inputSnapshot })
    this.wake(page)
  }
  async end(id: string, page: Page | undefined, look: boolean, target?: Locator, error?: unknown) {
    const slot = this.slot()
    const event = { type: 'after', callId: id, endTime: now(), ...(error !== undefined && { error: errorOf(error) }) }
    this.fill(slot, event)
    if (!look || !page) return
    const afterSnapshot = await this.snapshot(page, id, 'after', target)
    if (afterSnapshot) this.fill(slot, { ...event, endTime: event.endTime, afterSnapshot })
  }

  // ---- snapshots

  /** One at a time per page: each one is written as what changed since the one before it. */
  private async snapshot(page: Page, id: string, phase: Phase, target?: Locator): Promise<string | undefined> {
    this.opened(page)
    if (!this.options.snapshots || this.over || page.isClosed() || page._dialogs) return
    const name = `${phase}@${id}`
    const work = this.queues.get(page)!.then(() => this.take(page, id, name, target)).catch(() => false)
    this.queues.set(page, work)
    return (await work) ? name : undefined
  }
  /** Takes the page as it is. Waiting for the frame that answers the last input would add 20 ms to every key press, and
   *  the snapshot before the next action shows that frame anyway. */
  private async take(page: Page, id: string, name: string, target?: Locator): Promise<boolean> {
    const taken = await Promise.all(page.frames().map(async (frame) => ({ frame, line: await this.capture(frame, id, name, target).catch(() => undefined) })))
    if (this.over || !taken[0]?.line) return false
    for (const { line } of taken) if (line) this.lines.push(line)
    return true
  }
  private async capture(frame: Frame, id: string, name: string, target?: Locator): Promise<string | undefined> {
    const world = frame._live()
    if (!world) return
    const { driver } = frame._page
    let script = this.scripts.get(world)
    if (!script) {
      const object = driver.evaluate(world.id, `(() => {${RECORD}; return __bonkerModule.recorder})()`).then((remote) => remote.objectId!)
      object.catch(() => {})
      this.scripts.set(world, script = { object, stale: false, children: new Set() })
    }
    const mine = script
    const work = (async () => {
      const recorder = await mine.object
      if ([...frame._children].some((child) => !mine.children.has(child))) await this.nameFrames(frame, recorder, mine)
      const aimed = target && !target._path.length && target._frame === frame
      const { value } = aimed
        ? await driver.call(await world.helper(), 'function(r, s, f, id, ...h) { let found = []; try { found = this.find(s, h).slice(0, 100) } catch {} return r.capture(found, f, id) }', [{ objectId: recorder }, { value: target._steps }, { value: mine.stale }, { value: id }, ...target._handles.map((handle) => ({ objectId: handle._objectId }))], true)
        : await driver.call(recorder, 'function(f) { return this.capture([], f, "") }', [{ value: mine.stale }], true)
      return value as [string, string]
    })()
    work.catch(() => {})
    const answer = await Promise.race([work, world.gone, sleep(PATIENCE)])
    // The page may have counted a snapshot that never arrived, so the next one starts over.
    if (!answer) { mine.stale = true; return }
    mine.stale = false
    const at = now()
    const [html, rest] = answer
    const { doctype, url, viewport, took, overrides } = JSON.parse(rest) as Capture
    const resourceOverrides = overrides.map(({ url: sheet, content, ref }) => (content === undefined ? { url: sheet, ref } : { url: sheet, sha1: this.style(content) }))
    const facts = JSON.stringify({ callId: id, snapshotName: name, pageId: idOf(frame._page, 'page'), frameId: idOf(frame, 'frame'), frameUrl: url, timestamp: at, wallTime: wallTime(at), collectionTime: took, doctype, viewport, isMainFrame: !frame._parent, resourceOverrides })
    return `{"type":"frame-snapshot","snapshot":${facts.slice(0, -1)},"html":${html}}}`
  }
  private style(text: string) { const name = `sheet-${idOf(this.context, 'context').slice(8)}-${this.pictures.size}.css`; this.pictures.set(name, Buffer.from(text)); return name }
  private async nameFrames(frame: Frame, recorder: string, script: Script) {
    for (const handle of await frame.locator('iframe, frame').elementHandles()) {
      const child = await handle.contentFrame()
      if (!child || script.children.has(child)) continue
      await frame._page.driver.call(recorder, 'function(e, id) { this.mark(e, id) }', [{ objectId: handle._objectId }, { value: idOf(child, 'frame') }], true)
      script.children.add(child)
      void handle.dispose()
    }
  }

  // ---- the filmstrip

  private film(page: Page) {
    const outer = page._onFrameShot
    const state: Filmed = { last: -Infinity, lively: now() + LIVELY, stop: () => {} }
    const take = (data: Buffer, seconds: number) => {
      outer?.(data, seconds)
      const at = fromWall(seconds * 1000)
      this.picture(page, state, data, Math.abs(at - now()) > 5000 ? now() : at)
    }
    page._onFrameShot = take
    // A page that records a video is filmed already, and one page has one screencast.
    if (!outer) { const { width, height } = page.viewportSize() ?? { width: 1280, height: 720 }; const fit = Math.min(1, 800 / Math.max(width, height)); void page.driver.startScreencast({ width: Math.round(width * fit), height: Math.round(height * fit) }, 90).catch(() => {}) }
    state.stop = () => { clearTimeout(state.timer); if (page._onFrameShot === take) page._onFrameShot = outer; if (!outer && !page.isClosed()) void page.driver.stopScreencast().catch(() => {}) }
    this.films.set(page, state)
  }
  private wake(page: Page) { const film = this.films.get(page); if (film) film.lively = now() + LIVELY }
  /** Drops pictures that come too fast, but always keeps the last one: that is the page at rest. */
  private picture(page: Page, state: Filmed, data: Buffer, at: number) {
    if (this.over || state.data?.equals(data)) return
    clearTimeout(state.timer)
    const wait = state.last + (now() < state.lively ? 16 : GAP) - at
    if (wait > 0) { state.waiting = { data, at }; state.timer = setTimeout(() => this.flush(page, state), wait); state.timer.unref(); return }
    state.waiting = { data, at }
    this.flush(page, state)
  }
  private flush(page: Page, state: Filmed) {
    const { waiting } = state
    state.waiting = undefined
    if (!waiting || this.over) return
    const { data, at } = waiting
    state.last = at
    state.data = data
    const pageId = idOf(page, 'page')
    const name = `${pageId}-${wallTime(at).toFixed(3)}.jpeg`
    this.pictures.set(name, data)
    this.write({ type: 'screencast-frame', pageId, sha1: name, ...imageSize(data), timestamp: at, frameSwapWallTime: wallTime(at) })
  }

  // ---- the end

  settle() { return this.network.settle() }
  stop() {
    if (this.over) return
    for (const [page, film] of this.films) { this.flush(page, film); film.stop() }
    this.over = true
    this.context.off('page', this.opened)
    for (const page of this.queues.keys()) { page.off('close', this.closed); page.off('download', this.downloaded) }
  }
  save(bundle: Bundle, name: string, since?: number) {
    bundle.add(`${name}.trace`, this.lines)
    bundle.add(`${name}.network`, this.network.lines(bundle, since))
    for (const [file, data] of this.pictures) bundle.keep(file, data)
  }
}
