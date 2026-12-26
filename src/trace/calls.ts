// Finds out which calls a test makes. The methods below are wrapped when the first trace of a
// process starts, and never before, so a run without traces runs the plain methods.
import { AsyncLocalStorage } from 'node:async_hooks'
import type { BrowserContext as Context } from '../api/context.ts'
import { BrowserContext } from '../api/context.ts'
import { Frame } from '../api/frame.ts'
import { JSHandle } from '../api/handle.ts'
import { Keyboard, Mouse, Touchscreen } from '../api/input.ts'
import { Locator } from '../api/locator.ts'
import { APIRequestContext, Route, type APIResponse } from '../api/network.ts'
import { Page } from '../api/page.ts'
import { callStack, nextId, now, wallTime, type StackFrame } from './bundle.ts'
import { Network, routed } from './network.ts'
import { Recorder } from './recorder.ts'
import { selectorOf } from './selector.ts'

/** A step of the test runner that calls can sit under. */
export type Step = { id: string; category: string; title: string; claimed?: boolean; /** When the call that shares this step had its answer, before the picture after it was taken. */ ended?: number }
/** What the runner's half of a trace answers to. */
export type Runner = {
  recorder(context: Context): Recorder | undefined
  begin(id: string, method: string, title: string, params: object, stack: StackFrame[], parent?: string): void
  end(id: string, error?: unknown, at?: number): void
  api(method: string, url: string, options: any, at: number, response: APIResponse | undefined, took: number, error?: Error): void
  step?: Step
}
type Scope = { runner?: Runner; step?: Step; call?: Call; quiet?: boolean }
/** Who is calling: it follows the test's own code through every await. */
export const scope = new AsyncLocalStorage<Scope>()
export const active: { runner?: Runner; contexts: WeakMap<Context, Recorder> } = { contexts: new WeakMap() }
const recorderOf = (context: Context | undefined) => context && (active.contexts.get(context) ?? active.runner?.recorder(context))
/** Bonker's own work inside a test, which is nobody's step. */
export const quietly = <T>(work: () => T): T => scope.run({ quiet: true }, work)

/** `act` changes the page: it gets a picture before and after. `look` reads or waits: it starts at once, and gets one after. `plain` gets none. */
type Kind = 'act' | 'look' | 'plain'
type Row = [method: string, as: string, kind: Kind, params?: (self: any, args: any[]) => Record<string, unknown>]

const text = (fn: unknown) => String(fn).slice(0, 20_000)
const on = (more: (args: any[]) => object = () => ({})) => (self: Locator, args: any[]) => ({ selector: selectorOf(self), ...more(args) })
const options = (at: number) => on((args) => args[at] ?? {})
const files = (given: any) => [given].flat().map((file) => (typeof file === 'string' ? file : file?.name))
const url = (self: any, args: any[]) => ({ url: typeof args[0] === 'string' ? (self._page ?? self)._resolve(args[0]) : String(args[0]) })

const rows: [object, string, Row[]][] = [
  [Locator.prototype, 'Frame', [
    ...['click', 'dblclick', 'hover', 'tap'].map((name): Row => [name, name, 'act', options(0)]),
    ['setChecked', 'check', 'act', (self, args) => ({ selector: selectorOf(self), checked: args[0], ...args[1] })],
    ['fill', 'fill', 'act', on(([value, more]) => ({ value, ...more }))], ['clear', 'fill', 'act', on(() => ({ value: '' }))],
    ['press', 'press', 'act', on(([key, more]) => ({ key, ...more }))], ['pressSequentially', 'type', 'act', on(([value, more]) => ({ text: value, ...more }))],
    ['focus', 'focus', 'act', options(0)], ['blur', 'blur', 'act', options(0)], ['selectText', 'selectText', 'act', options(0)], ['scrollIntoViewIfNeeded', 'scrollIntoViewIfNeeded', 'act', options(0)],
    ['selectOption', 'selectOption', 'act', on(([values]) => ({ options: [values].flat() }))], ['setInputFiles', 'setInputFiles', 'act', on(([given]) => ({ localPaths: files(given) }))],
    ['dispatchEvent', 'dispatchEvent', 'act', on(([type]) => ({ type }))], ['drop', 'drop', 'act', on()],
    ['dragTo', 'dragAndDrop', 'act', (self, [target]) => ({ source: selectorOf(self), target: selectorOf(target) })],
    ...['textContent', 'innerText', 'innerHTML', 'inputValue', 'isEnabled', 'isDisabled', 'isEditable', 'isChecked', 'isVisible', 'isHidden', 'ariaSnapshot'].map((name): Row => [name, name, 'look', options(0)]),
    ['getAttribute', 'getAttribute', 'look', on(([name]) => ({ name }))], ['count', 'queryCount', 'look', on()], ['boundingBox', 'boundingBox', 'look', on()], ['allTextContents', 'allTextContents', 'look', on()], ['allInnerTexts', 'allInnerTexts', 'look', on()],
    ['evaluate', 'evalOnSelector', 'look', on(([fn]) => ({ expression: text(fn) }))], ['evaluateAll', 'evalOnSelectorAll', 'look', on(([fn]) => ({ expression: text(fn) }))],
    ['waitFor', 'waitForSelector', 'look', on(([more]) => ({ state: 'visible', ...more }))], ['screenshot', 'screenshot', 'look', on(([more]) => ({ path: more?.path }))],
    ['_expect', 'expect', 'look', on(([query, timeout]) => ({ expression: query.kind, isNot: query.isNot, expected: query.expected, timeout }))],
  ]],
  [Frame.prototype, 'Frame', [
    ['goto', 'goto', 'act', (self, args) => ({ ...url(self, args), waitUntil: args[1]?.waitUntil ?? 'load', timeout: args[1]?.timeout })], ['setContent', 'setContent', 'act', (_, [html]) => ({ html: text(html) })],
    ['evaluate', 'evaluateExpression', 'look', (_, [fn]) => ({ expression: text(fn) })], ['evaluateHandle', 'evaluateExpressionHandle', 'look', (_, [fn]) => ({ expression: text(fn) })],
    ['addScriptTag', 'addScriptTag', 'look', (_, [tag]) => ({ url: tag?.url ?? tag?.path })], ['addStyleTag', 'addStyleTag', 'look', (_, [tag]) => ({ url: tag?.url ?? tag?.path })],
    ['waitForFunction', 'waitForFunction', 'look', (_, [fn]) => ({ expression: text(fn) })], ['waitForLoadState', 'waitForLoadState', 'look', (_, [state = 'load']) => ({ state })],
    ['waitForURL', 'waitForURL', 'look', url], ['waitForNavigation', 'waitForNavigation', 'look'], ['waitForTimeout', 'waitForTimeout', 'look', (_, [waitTimeout]) => ({ waitTimeout })],
    ['title', 'title', 'plain'], ['content', 'content', 'look'],
  ]],
  [Page.prototype, 'Page', [
    ['reload', 'reload', 'act'], ['goBack', 'goBack', 'act'], ['goForward', 'goForward', 'act'], ['screenshot', 'screenshot', 'look', (_, [more]) => ({ type: more?.type ?? 'png', fullPage: Boolean(more?.fullPage), path: more?.path })],
    ['setViewportSize', 'setViewportSize', 'act', (_, [viewportSize]) => ({ viewportSize })], ['emulateMedia', 'emulateMedia', 'act', (_, [media]) => ({ ...media })], ['waitForTimeout', 'waitForTimeout', 'look', (_, [waitTimeout]) => ({ waitTimeout })],
    ['waitForEvent', 'waitForEvent', 'look', (_, [name]) => ({ event: name })], ['waitForRequest', 'waitForRequest', 'look', url], ['waitForResponse', 'waitForResponse', 'look', url],
    ['ariaSnapshot', 'ariaSnapshot', 'look'], ['pdf', 'pdf', 'plain'], ['close', 'close', 'plain'], ['bringToFront', 'bringToFront', 'plain'], ['addInitScript', 'addInitScript', 'plain'], ['exposeBinding', 'exposeBinding', 'plain', (_, [name]) => ({ name })],
    ['route', 'setNetworkInterceptionPatterns', 'plain', url], ['setExtraHTTPHeaders', 'setExtraHTTPHeaders', 'plain'], ['settled', 'settled', 'look'], ['track', 'track', 'look'], ['film', 'film', 'look'],
  ]],
  [Keyboard.prototype, 'Page', [
    ['down', 'keyboardDown', 'act', (_, [key]) => ({ key })], ['up', 'keyboardUp', 'act', (_, [key]) => ({ key })], ['press', 'keyboardPress', 'act', (_, [key]) => ({ key })], ['type', 'keyboardType', 'act', (_, [value]) => ({ text: value })], ['insertText', 'keyboardInsertText', 'act', (_, [value]) => ({ text: value })],
  ]],
  [Mouse.prototype, 'Page', [
    ['move', 'mouseMove', 'act', (_, [x, y]) => ({ x, y })], ['down', 'mouseDown', 'act', (_, [more]) => ({ button: 'left', ...more })], ['up', 'mouseUp', 'act', (_, [more]) => ({ button: 'left', ...more })],
    ['click', 'mouseClick', 'act', (_, [x, y, more]) => ({ x, y, ...more })], ['dblclick', 'mouseClick', 'act', (_, [x, y, more]) => ({ x, y, clickCount: 2, ...more })], ['wheel', 'mouseWheel', 'act', (_, [deltaX, deltaY]) => ({ deltaX, deltaY })],
  ]],
  [Touchscreen.prototype, 'Page', [['tap', 'touchscreenTap', 'act', (_, [x, y]) => ({ x, y })]]],
  [JSHandle.prototype, 'JSHandle', [['evaluate', 'evaluateExpression', 'look', (_, [fn]) => ({ expression: text(fn) })], ['evaluateHandle', 'evaluateExpressionHandle', 'look', (_, [fn]) => ({ expression: text(fn) })]]],
  [BrowserContext.prototype, 'BrowserContext', [
    ['newPage', 'newPage', 'plain'], ['close', 'close', 'plain'], ['addCookies', 'addCookies', 'plain'], ['clearCookies', 'clearCookies', 'plain'], ['cookies', 'cookies', 'plain'], ['storageState', 'storageState', 'plain'], ['addInitScript', 'addInitScript', 'plain'],
    ['exposeBinding', 'exposeBinding', 'plain', (_, [name]) => ({ name })], ['grantPermissions', 'grantPermissions', 'plain', (_, [permissions]) => ({ permissions })], ['setGeolocation', 'setGeolocation', 'plain'], ['setOffline', 'setOffline', 'plain', (_, [offline]) => ({ offline })],
    ['route', 'setNetworkInterceptionPatterns', 'plain', (_, [match]) => ({ url: String(match) })], ['waitForEvent', 'waitForEvent', 'plain', (_, [name]) => ({ event: name })],
  ]],
]
/** The object each class reaches its page and context through. */
const pageOf = (self: any): Page | undefined => (self instanceof Page ? self : self instanceof Locator ? self.page() : self instanceof Frame ? self._page : self instanceof JSHandle ? pageOf(self['realm']) : self instanceof BrowserContext ? undefined : self.page)

/** One call, from the moment a test makes it until it answers. */
class Call {
  readonly id: string
  over = false
  /** The call that moves the pointer for this one is where the click lands. */
  aiming: boolean
  readonly target?: Locator
  readonly page?: Page
  constructor(private readonly recorder: Recorder, private readonly kind: Kind, self: unknown, id: string) {
    this.id = id
    this.page = pageOf(self)
    if (self instanceof Locator) this.target = self
    this.aiming = kind === 'act' && Boolean(this.target)
  }
  log(message: string) { this.recorder.log(this.id, message) }
  async aim(x: number, y: number) {
    this.aiming = false
    this.log(`pointer goes to ${Math.round(x * 10) / 10}, ${Math.round(y * 10) / 10}`)
    await this.recorder.input(this.id, this.page!, { x, y }, true, this.target)
  }
  begin(as: string, method: string, params: Record<string, unknown>, stack: StackFrame[], startTime: number, title: string | undefined, parent: string | undefined) {
    const began = this.recorder.begin({ id: this.id, class: as, method, title, params, stack, page: this.page, parent }, startTime, this.kind === 'act', this.target)
    if (this.target) this.log(`waiting for ${this.target}`)
    return began
  }
  async end(error?: unknown) {
    this.over = true
    const [, lines] = String((error as Error | undefined)?.message ?? '').split(/\nCall log:\n/)
    for (const line of lines?.split('\n') ?? []) { const said = line.replace(/^\s*- /, ''); if (said && !said.startsWith('waiting for ')) this.log(said) }
    await this.recorder.end(this.id, this.page, this.kind !== 'plain', this.target, error)
  }
}

const tidy = (params: Record<string, unknown>) => { try { return JSON.parse(JSON.stringify(params, (_, value) => (typeof value === 'function' ? text(value) : value instanceof RegExp ? String(value) : typeof value === 'bigint' ? String(value) : value))) as Record<string, unknown> } catch { return {} } }

function wrap(proto: any, as: string, [name, method, kind, describe]: Row) {
  const plain = proto[name]
  // A method that is not there yet, or has gone, is a line missing from the trace and nothing worse.
  if (typeof plain !== 'function') return
  proto[name] = function traced(this: any, ...args: any[]) {
    const here = scope.getStore()
    if (here?.quiet) return plain.apply(this, args)
    if (here?.call && !here.call.over) {
      // A click sends its move, press and release in one go. A wait in front of the move would let the press overtake it.
      const pointer = here.call.aiming && (this instanceof Mouse ? name === 'click' || name === 'move' : this instanceof Touchscreen)
      return pointer ? here.call.aim(args[0], args[1]).then(() => plain.apply(this, args)) : plain.apply(this, args)
    }
    const { runner } = active
    const recorder = recorderOf(this instanceof BrowserContext ? this : pageOf(this)?.context())
    if (!recorder) return plain.apply(this, args)
    const stack = callStack()
    // Nothing of the user's is on the way here, so this is Bonker answering an event.
    if (!stack.length) return plain.apply(this, args)
    const startTime = now()
    const step = runner && (here?.runner === runner ? here.step : undefined) || runner?.step
    // `expect(locator)` is one line in the viewer: the runner's step and the question it asks share an id.
    const shared = name === '_expect' && step?.category === 'expect' && !step.claimed ? step : undefined
    if (shared) shared.claimed = true
    const parent = recorder.under(step?.id)
    const call = new Call(recorder, kind, this, shared?.id ?? nextId())
    const params = tidy(describe?.(this, args) ?? {})
    if (!shared) runner?.begin(call.id, 'pw:api', `${as[0]!.toLowerCase()}${as.slice(1)}.${name}`, params, stack, parent)
    const title = name === '_expect' ? undefined : name === 'setChecked' ? (args[0] ? 'Check' : 'Uncheck') : titles[method]
    const ready = call.begin(as, method === 'check' && !args[0] ? 'uncheck' : method, params, stack, startTime, shared ? shared.title : title, shared ? undefined : parent)
    const work = () => scope.run({ ...here, call }, () => plain.apply(this, args))
    const run = async () => {
      let value: any
      const finish = async (error?: unknown) => {
        if (shared) shared.ended = now()
        else runner?.end(call.id, error)
        await call.end(error)
      }
      try { value = await (kind === 'act' ? ready.then(work) : work()) } catch (error) { await finish(error); throw error }
      const refused = name === '_expect' && value.failed
      if (refused) for (const line of String(value.log ?? '').split('\n')) if (line) call.log(line)
      // Inside a runner the assertion decides what a refusal means, and says so on the same line.
      await finish(refused && !shared ? new Error(`expect(locator) failed: ${value.log || value.failed}`) : undefined)
      return value
    }
    return run()
  }
}
/** Names for calls the viewer has none for. */
const titles: Record<string, string> = {
  selectText: 'Select text', scrollIntoViewIfNeeded: 'Scroll into view', boundingBox: 'Get bounding box', allTextContents: 'Get all text contents', allInnerTexts: 'Get all inner texts', waitForLoadState: 'Wait for load state "{state}"', waitForURL: 'Wait for URL "{url}"', waitForNavigation: 'Wait for navigation',
  waitForEvent: 'Wait for event "{event}"', waitForRequest: 'Wait for request "{url}"', waitForResponse: 'Wait for response "{url}"', settled: 'Wait until settled', track: 'Track motion', film: 'Film',
}

let ready = false
export function watchCalls() {
  if (ready) return
  ready = true
  // Bodies are read from the page, so a page that closes waits for the ones on their way.
  for (const proto of [Page.prototype, BrowserContext.prototype] as any[]) {
    const { close } = proto
    proto.close = async function (...args: any[]) { await recorderOf(this instanceof Page ? this.context() : this)?.settle(); return close.apply(this, args) }
  }
  for (const [proto, as, list] of rows) for (const row of list) wrap(proto, as, row)

  // What the page answered on the way, for the call's log.
  const locator = Locator.prototype as any
  const { must } = locator
  if (must) locator.must = async function (...args: any[]) {
    const answer = await must.apply(this, args)
    const call = scope.getStore()?.call
    if (call && !call.over && typeof answer?.done?.text === 'string') call.log(`found ${answer.done.text}`)
    return answer
  }
  // Events a listener would change the meaning of: a dialog somebody listens for is not dismissed.
  const page = Page.prototype as any
  for (const [name, tell] of [['consoleMessage', 'console'], ['pageError', 'pageError'], ['dialogOpened', 'dialog']] as const) {
    const plain = page[name]
    page[name] = function (this: Page, info: any) { recorderOf(this.context())?.[tell](this, info); return plain.call(this, info) }
  }
  for (const [name, mark] of [['fulfill', '_wasFulfilled'], ['abort', '_wasAborted'], ['continue', '_wasContinued']] as const) {
    const route = Route.prototype as any
    const plain = route[name]
    route[name] = function (this: any, ...args: any[]) { routed.set(this._request, mark); return plain.apply(this, args) }
  }
  const { fetch } = APIRequestContext.prototype
  APIRequestContext.prototype.fetch = async function (target, more = {}) {
    const here = scope.getStore()
    const context = (this as any)._browser?.host as Context | undefined
    const recorder = recorderOf(context)
    const { runner } = active
    const stack = here?.quiet || (here?.call && !here.call.over) || !(recorder ?? runner) ? [] : callStack()
    if (!stack.length) return fetch.call(this, target, more)
    const id = nextId()
    const at = now()
    const method = (more.method ?? (typeof target === 'string' ? 'GET' : target.method())).toUpperCase()
    const address = typeof target === 'string' ? target : target.url()
    const params = { url: address, method }
    const step = runner && (here?.runner === runner ? here.step : undefined) || runner?.step
    const parent = recorder ? recorder.under(step?.id) : step?.id
    runner?.begin(id, 'pw:api', recorder ? method : `${method} ${address}`, params, stack, parent)
    void recorder?.begin({ id, class: 'APIRequestContext', method: 'fetch', params, stack, parent }, at, false)
    const done = (response: APIResponse | undefined, error?: Error) => {
      if (context && recorder) Network.of(context).api(method, address, more, wallTime(at), response, now() - at, error)
      else runner?.api(method, address, more, wallTime(at), response, now() - at, error)
      void recorder?.end(id, undefined, false, undefined, error)
      runner?.end(id, error)
    }
    try { const response = await fetch.call(this, target, more); done(response); return response } catch (error) { done(undefined, error as Error); throw error }
  }
}
