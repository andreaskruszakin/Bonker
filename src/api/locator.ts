import { resolve as resolvePath } from 'node:path'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { MouseButton, Rect } from '../engine/driver.ts'
import { scratch } from '../engine/scratch.ts'
import type { RoleQuery, Step } from '../page/select.ts'
import type { Expectation, TargetOptions } from '../page/engine.ts'
import type { TrackRequest, MotionSample, Declared } from '../page/motion.ts'
import { deadline, functionText, isGone, isRegExp, packMatch, sleep, TimeoutError, type Deadline, type Pattern } from './util.ts'
import { payloadOf, type FilePayload } from './network.ts'
import type { ElementHandle, JSHandle } from './handle.ts'
import type { Frame } from './frame.ts'
import type { Modifier } from './input.ts'
import type { ScreenshotOptions } from './page.ts'

export type ActionOptions = { timeout?: number; force?: boolean; noWaitAfter?: boolean; trial?: boolean; strict?: boolean }
export type PointOptions = ActionOptions & { position?: { x: number; y: number }; modifiers?: Modifier[]; button?: MouseButton; clickCount?: number; delay?: number; steps?: number; scroll?: 'auto' | 'none' }
export type ReadOptions = { timeout?: number; strict?: boolean }
export type KeyOptions = ActionOptions & { delay?: number }
export type DragOptions = PointOptions & { sourcePosition?: { x: number; y: number }; targetPosition?: { x: number; y: number } }
type OptionValue = { value?: string; label?: string; index?: number }
export type OptionValues = string | readonly string[] | OptionValue | readonly OptionValue[] | ElementHandle | readonly ElementHandle[] | null
export type InputFiles = string | readonly string[] | FilePayload | readonly FilePayload[]
export type ByRoleOptions = { name?: Pattern; description?: Pattern; exact?: boolean; checked?: boolean; pressed?: boolean; disabled?: boolean; expanded?: boolean; selected?: boolean; level?: number; includeHidden?: boolean }
export type FilterOptions = { hasText?: Pattern; hasNotText?: Pattern; has?: Locator; hasNot?: Locator; visible?: boolean }

const show = (value: Pattern) => (typeof value === 'string' ? `'${value.replace(/'/g, "\\'")}'` : String(value))
let testIdAttribute = 'data-testid'
export const setTestIdAttribute = (name: string) => { testIdAttribute = name }

/** Engines a test wrote itself, by name, as the text that builds each one in the page. */
const customEngines = new Map<string, string>()
const ownNames = ['css', 'xpath', 'text', 'role', 'id', 'nth', 'visible', 'data-testid', 'data-test-id', 'data-test', 'aria-ref', '_react', '_vue']
export function registerEngine(name: string, source: string) {
  if (!/^[\w-]+$/.test(name)) throw new Error('Selector engine name may only contain [a-zA-Z0-9_] characters')
  if (ownNames.includes(name)) throw new Error(`"${name}" is a predefined selector engine`)
  if (customEngines.has(name)) throw new Error(`"${name}" selector engine has been already registered`)
  customEngines.set(name, source)
}
/** Runs inside the page, right after Bonker's own code. */
export const customEngineSource = () => [...customEngines].map(([name, source]) => `__bonkerModule.customEngines[${JSON.stringify(name)}] = ${source};`).join('\n')

const splitChain = (selector: string) => {
  const parts: string[] = []
  let quote = ''
  let from = 0
  for (let i = 0; i < selector.length; i++) {
    const char = selector[i]!
    if (char === '\\') { i++; continue }
    if (quote) { if (char === quote) quote = '' } else if (char === '"' || char === "'" || char === '`') quote = char
    else if (char === '>' && selector[i + 1] === '>') { parts.push(selector.slice(from, i)); from = i + 2; i++ }
  }
  parts.push(selector.slice(from))
  return parts.map((part) => part.trim())
}
const textBody = (body: string) => {
  const pattern = /^\/(.*)\/([a-z]*)$/s.exec(body)
  if (pattern) return { source: pattern[1]!, flags: pattern[2]! }
  const quoted = /^(["'])(.*)\1$/s.exec(body)
  return quoted ? { text: quoted[2]!.replace(/\\(.)/g, '$1'), exact: true } : { text: body }
}
const parsed = new Map<string, { path: Step[][]; steps: Step[] }>()
/** Reads a selector string: CSS by default, or `text=`, `xpath=`, `role=`, `id=`, `nth=`, chained with `>>`. */
export function parseSelector(selector: string): { path: Step[][]; steps: Step[] } {
  const known = parsed.get(selector)
  if (known) return known
  const path: Step[][] = []
  let steps: Step[] = []
  let capture: number | undefined
  for (const part of splitChain(selector)) {
    const match = /^\*?([\w:+-]+)\s*=(.*)$/s.exec(part)
    if (match && part.startsWith('*')) {
      if (capture !== undefined) throw new Error('Only one of the selectors can capture using * modifier')
      capture = steps.length + 1
    }
    const [engine, body] = match && !part.startsWith('[') ? [match[1]!, match[2]!] : ['', part]
    if (engine === 'text') steps.push({ text: textBody(body), own: true })
    else if (engine === 'xpath' || (!engine && /^(\(*\/\/|\.\.)/.test(part))) steps.push({ xpath: body })
    else if (!engine && /^(["']).*\1$/s.test(part)) steps.push({ text: textBody(part), own: true })
    else if (engine === 'aria-ref') steps.push({ ref: body })
    else if (engine === 'nth') steps.push({ nth: Number(body) })
    else if (engine === 'visible') steps.push({ visible: body === 'true' })
    else if (engine === 'id') steps.push({ css: `[id=${JSON.stringify(body)}]` })
    else if (/^data-(testid|test-id|test)$/.test(engine)) steps.push({ css: `[${engine}=${JSON.stringify(body)}]` })
    else if (engine === 'internal:control' && body === 'enter-frame') { if (capture !== undefined) throw new Error('Can not capture the selector before diving into the frame. Only use * after the last frame has been selected'); path.push(steps); steps = [] }
    else if (engine === 'role') {
      const role = /^\w+/.exec(body)?.[0] ?? ''
      const query: RoleQuery = {}
      for (const attribute of body.slice(role.length).matchAll(/\[\s*([\w-]+)\s*(?:=\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\/(?:[^/\\]|\\.)*\/\w*|[\w-]+)\s*([is]?)\s*)?\]/g)) {
        const [, name = '', raw = 'true', flag] = attribute
        const value = /^["'/]/.test(raw) ? textBody(raw) : raw === 'true' ? true : raw === 'false' ? false : Number.isNaN(Number(raw)) ? raw : Number(raw)
        const key = name === 'include-hidden' ? 'includeHidden' : name
        ;(query as any)[key] = typeof value === 'object' && 'text' in value ? { ...value, exact: flag !== 'i' } : value
      }
      steps.push({ role, query })
    } else if (customEngines.has(engine)) steps.push({ custom: engine, body })
    else if (engine && engine !== 'css' && engine !== 'css:light') throw new Error(`Unknown engine "${engine}" while parsing selector ${selector}`)
    else steps.push({ css: engine === 'css:light' ? `:light(${body})` : engine ? body : part })
  }
  // `*css=article >> text=Hello` is the article, not the text in it.
  if (capture !== undefined && capture < steps.length) steps.push({ has: steps.splice(capture) })
  const out = { path, steps }
  parsed.set(selector, out)
  return out
}

/** The getBy… family, shared by pages, frames, locators and frame locators. */
export abstract class LocatorOwner {
  /** @internal */ abstract _locate(steps: Step[], text: string): Locator
  getByRole(role: string, { name, description, exact, ...rest }: ByRoleOptions = {}): Locator {
    const query: RoleQuery = { ...rest }
    if (name !== undefined) query.name = packMatch(name, exact)
    if (description !== undefined) query.description = packMatch(description, exact)
    const said = Object.entries({ name, description, exact, ...rest }).filter(([, value]) => value !== undefined).map(([key, value]) => `${key}: ${typeof value === 'string' || isRegExp(value) ? show(value as Pattern) : value}`)
    return this._locate([{ role, query }], `getByRole('${role}'${said.length ? `, { ${said.join(', ')} }` : ''})`)
  }
  getByText(text: Pattern, { exact }: { exact?: boolean } = {}) { return this._locate([{ text: packMatch(text, exact) }], `getByText(${show(text)}${exact ? ', { exact: true }' : ''})`) }
  getByLabel(text: Pattern, { exact }: { exact?: boolean } = {}) { return this._locate([{ label: packMatch(text, exact) }], `getByLabel(${show(text)}${exact ? ', { exact: true }' : ''})`) }
  private attribute(method: string, attribute: string, text: Pattern, exact?: boolean) { return this._locate([{ attribute, value: packMatch(text, exact) }], `${method}(${show(text)}${exact ? ', { exact: true }' : ''})`) }
  getByPlaceholder(text: Pattern, { exact }: { exact?: boolean } = {}) { return this.attribute('getByPlaceholder', 'placeholder', text, exact) }
  getByAltText(text: Pattern, { exact }: { exact?: boolean } = {}) { return this.attribute('getByAltText', 'alt', text, exact) }
  getByTitle(text: Pattern, { exact }: { exact?: boolean } = {}) { return this.attribute('getByTitle', 'title', text, exact) }
  getByTestId(id: Pattern) { return this._locate([{ attribute: testIdAttribute, value: packMatch(id, true) }], `getByTestId(${show(id)})`) }
}

const filterSteps = ({ hasText, hasNotText, has, hasNot, visible }: FilterOptions) => {
  const steps: Step[] = []
  if (hasText !== undefined) steps.push({ hasText: packMatch(hasText) })
  if (hasNotText !== undefined) steps.push({ hasNotText: packMatch(hasNotText) })
  if (has) steps.push({ has: has._steps })
  if (hasNot) steps.push({ hasNot: hasNot._steps })
  if (visible !== undefined) steps.push({ visible })
  const text = Object.entries({ hasText, hasNotText, has, hasNot, visible }).filter(([, value]) => value !== undefined).map(([key, value]) => `${key}: ${value instanceof Locator ? value : typeof value === 'boolean' ? value : show(value as Pattern)}`).join(', ')
  return { steps, text }
}

/** Steps whose answer depends on where the search starts, so they can't just be added to another locator's. */
const relative = (steps: Step[]) => steps.some((step) => 'nth' in step || 'and' in step || 'or' in step || 'inside' in step)
/** Why a wait ended before its limit. */
export const overAndDone = 'The page had no timer, request or animation left that could change it before then.'
/** What `locateOnlyVisible` means: `nth` counts visible elements, and what is found at the end is
 *  visible, unless the locator says something about visibility itself. */
function visibly(steps: Step[], ending: boolean): Step[] {
  const out: Step[] = []
  const add = () => { const last = out.findLast((step) => !('nth' in step)); if (last && !('visible' in last)) out.push({ visible: true }) }
  for (const step of steps) {
    if ('nth' in step) add()
    if ('has' in step) out.push({ has: visibly(step.has, false) })
    else if ('hasNot' in step) out.push({ hasNot: visibly(step.hasNot, false) })
    else if ('and' in step) out.push({ and: visibly(step.and, false) })
    else if ('or' in step) out.push({ or: visibly(step.or, false) })
    else if ('inside' in step) out.push({ inside: visibly(step.inside, false) })
    else out.push(step)
  }
  if (ending) add()
  return out
}

export class Locator extends LocatorOwner {
  /** `path` leads through iframes: one list of steps per frame to enter.
   * @internal */
  constructor(readonly _frame: Frame, readonly _path: Step[][], readonly _steps: Step[], readonly _text: string, readonly _handles: ElementHandle[] = []) { super() }
  /** @internal */ _locate(steps: Step[], text: string) { return new Locator(this._frame, this._path, [...this._steps, ...steps], `${this._text}.${text}`, this._handles) }
  toString() { return this._text }
  private plain = false
  /** The same locator for the methods that take a selector, which `locateOnlyVisible` leaves alone.
   * @internal */
  _plain() { const made = new Locator(this._frame, this._path, this._steps, this._text, this._handles); made.plain = true; return made }
  /** The steps to look with.
   * @internal */
  get _wanted(): Step[] { return this.plain || this._handles.length || !this.page().context()._options.locateOnlyVisible ? this._steps : visibly(this._steps, true) }
  private described?: string
  description() { return this.described ?? null }
  describe(text: string) { const made = new Locator(this._frame, this._path, this._steps, text, this._handles); made.described = text; return made }
  page() { return this._frame._page }

  // ---- narrowing

  locator(selector: string | Locator, options?: FilterOptions): Locator {
    const made = typeof selector === 'string'
      ? (() => { const { path, steps } = parseSelector(selector); const text = `locator(${show(selector)})`; return path.length ? new Locator(this._frame, [...this._path, [...this._steps, ...path[0]!], ...path.slice(1)], steps, `${this._text}.${text}`, this._handles) : this._locate(steps, text) })()
      : this._locate(relative(selector._steps) ? [{ inside: selector._steps }] : selector._steps, `locator(${selector})`)
    return options ? made.filter(options) : made
  }
  /** This locator, looked up inside each element that `parent` matches. */
  within(parent: Locator): Locator { return parent.locator(this) }
  frameLocator(selector: string) { return new FrameLocator(this.locator(selector)) }
  contentFrame() { return new FrameLocator(this) }
  visible() { return this.filter({ visible: true }) }
  filter(options: FilterOptions = {}) { const { steps, text } = filterSteps(options); return this._locate(steps, `filter({ ${text} })`) }
  first() { return this._locate([{ nth: 0 }], 'first()') }
  last() { return this._locate([{ nth: -1 }], 'last()') }
  nth(index: number) { return this._locate([{ nth: index }], `nth(${index})`) }
  and(other: Locator) { return this._locate([{ and: other._steps }], `and(${other})`) }
  or(other: Locator) { return this._locate([{ or: other._steps }], `or(${other})`) }

  // ---- plumbing

  private limit(timeout: number | undefined) { return deadline(timeout, this.page()._timeout(), this.page()._chosen()) }
  /** Walks into the iframes on the way, waiting for each to be there.
   * @internal */
  async _enter(limit: Deadline): Promise<Frame> {
    let frame = this._frame
    const path = this.page().context()._options.locateOnlyVisible ? this._path.map((steps) => visibly(steps, false)) : this._path
    for (const steps of path) {
      for (;;) {
        const { objectId } = await frame._call('function(s, t) { return this.waitForHandle(s, [], t, true) }', [{ value: steps }, { value: limit.left() }], false, limit).catch((error) => {
          if (/__bonker_timeout__/.test(error.message)) throw new TimeoutError(`${this._text}: Timeout ${limit.limit}ms exceeded.\nCall log:\n  - waiting for the frame\n`)
          if (/strict mode/.test(error.message)) throw new Error(error.message.replace('%LOCATOR%', this._text))
          if (isGone(error) && !this.page().isClosed() && !limit.over()) return { objectId: undefined }
          throw error
        })
        if (objectId) {
          const id = await this.page().driver.contentFrameId(objectId).catch(() => undefined)
          const next = id && this.page()._frameById(id)
          if (next) { frame = next; break }
        }
        if (limit.over()) throw new TimeoutError(`${this._text}: Timeout ${limit.limit}ms exceeded waiting for the frame.`)
        await sleep(10)
      }
    }
    return frame
  }
  /** One question to the page about this locator. Follows it into frames that get replaced.
   * @internal */
  async _ask<T>(method: string, rest: (left: any) => any[], limit: Deadline, now = false, early = now): Promise<{ value: T; frame: Frame }> {
    for (;;) {
      const frame = await this._enter(limit)
      try { return { value: await frame._ask<T>(method, this._wanted, rest, { handles: this._handles, limit, now, early }), frame } } catch (error) {
        if (this._path.length && isGone(error) && !this.page().isClosed() && !limit.over()) { await sleep(5); continue }
        throw error
      }
    }
  }
  private async fail(action: string, limit: Deadline, log = '', failed = 'timeout'): Promise<Error> {
    const lines = [`waiting for ${this._text}`, ...log.split('\n').filter(Boolean)]
    const near = log || limit.limit < 1000 ? '' : await this._nearest()
    const why = failed === 'timeout' ? `Timeout ${limit.limit}ms exceeded.` : failed === 'idle' ? `Timeout ${limit.limit}ms exceeded ahead of time, after ${Math.round(limit.spent())}ms. ${overAndDone}` : limit.spent() < 100 ? 'There was nothing to wait for. The page had been still for a while and nothing was loading.' : `Timeout after ${(limit.spent() / 1000).toFixed(1)} s of ${Math.round(limit.limit / 1000)} s, because the page had stopped changing and nothing was loading.`
    return new TimeoutError(`${action}: ${why}\nCall log:\n${lines.map((line) => `  - ${line}`).join('\n')}\n${near && `\n${near}\n`}`)
  }
  /** What to say when nothing matched: where the page is, which part of the locator fails and what comes closest.
   * @internal */
  async _nearest(): Promise<string> {
    const limit = deadline(1500, 1500)
    try {
      const { value: { why, near, title, blank }, frame } = await this._ask<{ why: string; near: string[]; title: string; blank: boolean }>('nearest', () => [], limit)
      const where = `${frame.url()}${title ? ` ("${title}")` : ''}`
      if (blank) return `The page is blank: ${where}`
      const elsewhere: string[] = []
      for (const other of this.page().frames()) if (other !== frame && !this._path.length && !limit.over()) { const count = await other._ask<number>('count', this._wanted, () => [], { limit }).catch(() => 0); if (count) elsewhere.push(`It is in the frame ${other.url()}. Reach it with ${other.name() ? `frameLocator('[name="${other.name()}"]')` : 'frameLocator()'}.`) }
      return [`Nothing matches on ${where}.${why && ` ${why}`}`, ...elsewhere, ...(near.length && !elsewhere.length ? ['Closest:', ...near.map((line) => `  - ${line}`)] : [])].join('\n')
    } catch { return '' }
  }
  /** Asks, and turns a refusal into the error a test author can act on. */
  private async must<T>(action: string, method: string, rest: (left: any) => any[], limit: Deadline, early = false): Promise<{ done: T; frame: Frame }> {
    try {
      const { value, frame } = await this._ask<any>(method, rest, limit, false, early)
      if ('done' in value) return { done: value.done, frame }
      if (['timeout', 'still', 'idle'].includes(value.failed)) throw await this.fail(action, limit, value.log, value.failed)
      throw new Error(`${action}: ${value.failed === 'strict' ? 'Error: ' : ''}${String(value.log).replace('%LOCATOR%', this._text)}`)
    } catch (error) {
      if (error instanceof TimeoutError && error.message === 'hung') throw await this.fail(action, limit, 'the page did not answer')
      throw error
    }
  }
  private async read<T>(action: string, what: string, arg: any, timeout: number | undefined) { await this.page().beforeRead(); const limit = this.limit(timeout); return this.must<T>(`locator.${action}`, 'read', (left) => [what, arg, left], limit).then(({ done }) => done) }

  // ---- reading

  textContent(options: { timeout?: number } = {}) { return this.read<string | null>('textContent', 'textContent', undefined, options.timeout) }
  innerText(options: { timeout?: number } = {}) { return this.read<string>('innerText', 'innerText', undefined, options.timeout) }
  innerHTML(options: { timeout?: number } = {}) { return this.read<string>('innerHTML', 'innerHTML', undefined, options.timeout) }
  getAttribute(name: string, options: { timeout?: number } = {}) { return this.read<string | null>('getAttribute', 'attribute', name, options.timeout) }
  inputValue(options: { timeout?: number } = {}) { return this.read<string>('inputValue', 'value', undefined, options.timeout) }
  isEnabled(options: { timeout?: number } = {}) { return this.read<boolean>('isEnabled', 'enabled', undefined, options.timeout) }
  isDisabled(options: { timeout?: number } = {}) { return this.read<boolean>('isDisabled', 'disabled', undefined, options.timeout) }
  isEditable(options: { timeout?: number } = {}) { return this.read<boolean>('isEditable', 'editable', undefined, options.timeout) }
  isChecked(options: { timeout?: number } = {}) { return this.read<boolean>('isChecked', 'checked', undefined, options.timeout) }
  /** The element as an outline of roles and names. */
  ariaSnapshot(options: { timeout?: number; mode?: string; depth?: number; boxes?: boolean } = {}) { return this.read<string>('ariaSnapshot', 'aria', { refs: options.mode === 'ai', depth: options.depth, boxes: options.boxes }, options.timeout) }
  async isVisible(_options?: { timeout?: number }): Promise<boolean> {
    const { value } = await this._ask<boolean>('visible', () => [], deadline(0, 0)).catch((error) => { if (/strict mode/.test(error.message)) throw new Error(`locator.isVisible: ${error.message.replace('%LOCATOR%', this._text)}`); throw error })
    return value
  }
  async isHidden(_options?: { timeout?: number }) { return !(await this.isVisible()) }
  async count(): Promise<number> { return (await this._ask<number>('count', () => [], deadline(0, 0))).value }
  async all(): Promise<Locator[]> { return Array.from({ length: await this.count() }, (_, index) => this.nth(index)) }
  async allTextContents(): Promise<string[]> { return (await this._ask<string[]>('allTexts', () => [false], deadline(0, 0))).value }
  async allInnerTexts(): Promise<string[]> { return (await this._ask<string[]>('allTexts', () => [true], deadline(0, 0))).value }
  async boundingBox(options: { timeout?: number } = {}): Promise<Rect | null> {
    await this.page().beforeRead()
    const limit = this.limit(options.timeout)
    const { done, frame } = await this.must<Rect | null>('locator.boundingBox', 'read', (left) => ['box', undefined, left], limit)
    if (!done || !frame._parent) return done
    const { x, y } = await frame._offset()
    return { ...done, x: done.x + x, y: done.y + y }
  }
  private async evaluateSteps(fn: any, arg: any, all: boolean, limit: Deadline) {
    if (typeof fn === 'string') fn = new Function('element', `const value = (${fn}); return typeof value === 'function' ? value(element) : value`)
    // A frame gets a new document more often than a page does, and a function sent to one that is about to go may
    // or may not run. So in a frame the element is there before the function leaves.
    let found = all || !(this._path.length || this._frame._parent)
    for (;;) {
      if (!found) { await this.must('locator.evaluate', 'waitFor', (left) => ['attached', left, true], limit); found = true }
      const frame = await this._enter(limit)
      try {
        const result = await frame._evaluate(fn, arg, false, { steps: this._wanted, all, limit, handles: this._handles })
        if (result?.failed === 'absent') { found = false; continue }
        if (result?.failed) throw new Error(`locator.evaluate: ${result.failed === 'strict' ? 'Error: ' : ''}${String(result.log).replace('%LOCATOR%', this._text)}`)
        return result
      } catch (error) {
        // Nothing ran yet when the document was already gone, so asking again is safe.
        if (isGone(error) && !this.page().isClosed() && !limit.over() && /Cannot find context|Missing injected|Could not find object|Cannot find object/.test((error as Error).message)) { await sleep(1); continue }
        throw error
      }
    }
  }
  async evaluate<R, E extends SVGElement | HTMLElement = SVGElement | HTMLElement, A = any>(fn: string | ((element: E, arg: A) => R), arg?: A, options: { timeout?: number } = {}): Promise<Awaited<R>> { await this.page().beforeRead(); return this.evaluateSteps(fn, arg, false, this.limit(options.timeout)) }
  async evaluateAll<R, E extends SVGElement | HTMLElement = SVGElement | HTMLElement, A = any>(fn: string | ((elements: E[], arg: A) => R), arg?: A): Promise<Awaited<R>> { return this.evaluateSteps(fn, arg, true, deadline(0, 0)) }
  async evaluateHandle(fn: string | ((element: any, arg: any) => any), arg?: unknown, options: { timeout?: number } = {}): Promise<JSHandle> { return (await this.elementHandle(options)).evaluateHandle(fn, arg) }
  async elementHandle(options: { timeout?: number } = {}): Promise<ElementHandle> {
    await this.page().beforeRead()
    const limit = this.limit(options.timeout)
    for (;;) {
      const frame = await this._enter(limit)
      const remote = await frame._call('function(s, t, ...h) { return this.waitForHandle(s, h, t, true) }', [{ value: this._wanted }, { value: limit.left() }, ...this._handles.map((handle) => ({ objectId: handle._objectId }))], false, limit).catch(async (error) => {
        if (/__bonker_timeout__/.test(error.message)) throw await this.fail('locator.elementHandle', limit)
        // Looking changes nothing, so a page that was replaced meanwhile is asked again.
        if (isGone(error) && !this.page().isClosed() && !this._handles.length && !limit.over()) return sleep(1)
        throw new Error(`locator.elementHandle: ${error.message.replace('%LOCATOR%', this._text)}`)
      })
      if (remote) return frame._handle(remote) as ElementHandle
    }
  }
  async elementHandles(): Promise<ElementHandle[]> {
    await this._frame._arrived()
    const limit = deadline(0, 0)
    const frame = await this._enter(limit)
    const list = await frame._call('function(s, ...h) { return this.find(s, h) }', [{ value: this._wanted }, ...this._handles.map((handle) => ({ objectId: handle._objectId }))], false, limit)
    const { value: count } = await frame._call('function(l) { return l.length }', [{ objectId: list.objectId }], true, limit)
    return Promise.all(Array.from({ length: count }, async (_, index) => frame._handle(await frame._call('function(l, i) { return l[i] }', [{ objectId: list.objectId }, { value: index }], false, limit)) as ElementHandle))
  }
  /** Waits until `fn`, run on the element, says something true. An element that is replaced is looked up again. */
  async waitForFunction<A = any, E extends SVGElement | HTMLElement = SVGElement | HTMLElement>(fn: string | ((element: E, arg: A) => unknown), arg?: A, options: { timeout?: number } = {}): Promise<void> {
    const limit = this.limit(options.timeout)
    const ask = typeof fn === 'string' ? `((element) => { const value = (${fn}); return typeof value === 'function' ? value(element) : value })` : functionText(fn)
    for (;;) {
      // It looks for up to a second at a time in the page itself, so a page that went away is noticed.
      const watch = `(async (element, arg) => { const { setTimeout: later, now } = window.__bonkerClock?.real ?? { setTimeout: window.setTimeout.bind(window), now: () => performance.now() }; const end = now() + ${Math.max(1, Math.min(1000, limit.left()))}; do { if (await ${ask}(element, arg)) return true; await new Promise((go) => later(go, 16)) } while (element.isConnected && now() < end); return false })`
      const met = await this.evaluateSteps({ toString: () => watch }, arg, false, limit).catch((error) => { if (isGone(error) && !this.page().isClosed()) return sleep(1); throw error })
      if (met) return
      if (limit.over()) throw await this.fail('locator.waitForFunction', limit)
    }
  }
  /** The same element by what a person would call it: its role and name, its test id, its text. */
  async normalize(): Promise<Locator> {
    await this.waitFor({ state: 'attached' })
    const { value, frame } = await this._ask<[string, Step[]]>('named', () => [], deadline(0, 0))
    return new Locator(frame, [], value[1], value[0])
  }
  async waitFor({ state = 'visible', timeout }: { state?: 'attached' | 'detached' | 'visible' | 'hidden'; timeout?: number } = {}) {
    const limit = this.limit(timeout)
    const absent = state === 'hidden' || state === 'detached'
    try { await this.must('locator.waitFor', 'waitFor', (left) => [state, left, true], limit, !absent) } catch (error) {
      // A frame that went away took the element with it.
      if (absent && this._path.length && !this.page().isClosed() && !(error instanceof TimeoutError)) return
      throw error
    }
  }
  /** @internal */ async _ready(state: string, { timeout }: { timeout?: number }) { await this.must('elementHandle.waitForElementState', 'target', (left) => [{ strict: true, timeout: left, point: false, visible: state === 'stable' || state === 'editable', enabled: state === 'enabled', editable: state === 'editable', stable: state === 'stable' }], this.limit(timeout)) }
  /** @internal */ async _expect(options: Omit<Expectation, 'timeout'>, timeout: number) {
    const limit = deadline(timeout, timeout)
    // Zero means "look once" to an assertion, where it means "no limit" to an action.
    const once = timeout <= 0
    // What is not there yet and what will never be there look the same while a page is still arriving.
    if (once || options.isNot || ['hidden', 'detached', 'empty', 'unchecked', 'readonly'].includes(options.kind) || (options.kind === 'count' && !options.expected)) await this._frame._arrived()
    const { value } = await this._ask<any>('expect', (left) => [{ ...options, timeout: once ? 0.001 : left }], limit, true)
    // The test has just watched the page arrive, so the reads that follow don't wait for it again.
    if (value.waited) { this.page()._unseen = true; this._frame._landed() }
    return { ...value, spent: limit.spent() } as { spent: number; done?: { pass: boolean; received: any; missing?: boolean }; failed?: string; log?: string; last?: { pass: boolean; received: any; missing?: boolean } }
  }

  // ---- acting

  /** Whether this is an element of the page itself. A page with a frame in it that has yet to be drawn can lose
   *  what goes to the frame, and nothing else. */
  private own() { return !this._frame._parent && !this._path.length && !this._handles.length }
  /** Readies the element, does `act` at its point, and checks the page saw it land there. */
  private async point(action: string, options: PointOptions, target: Partial<TargetOptions>, act: (x: number, y: number, own: boolean) => Promise<void>) {
    const limit = this.limit(options.timeout)
    const page = this.page()
    await page._beforeAction(true)
    const before = options.modifiers && (await page.keyboard.hold(options.modifiers))
    try {
      for (;;) {
        const { done, frame } = await this.must<{ x: number; y: number; own: boolean }>(`locator.${action}`, 'target', (left) => [{ strict: true, timeout: left, force: options.force, position: options.position, scroll: options.scroll, arrive: page._arrives(), ...target }], limit)
        // Whether the press goes into a frame is only known now. If that had yet to be drawn, look for the spot again.
        const own = done.own && !frame._parent
        if (!own && (await Promise.all([page.mainFrame()._shown(), frame._parent && frame._shown()])).some(Boolean)) continue
        if (options.trial) { await frame._ask('landed', [], () => []).catch(() => {}); return }
        const offset = frame._parent ? await this.offset(frame, done, limit) : { x: 0, y: 0 }
        if (page._slowMo) await sleep(page._slowMo)
        await act(done.x + offset.x, done.y + offset.y, own)
        if (options.force) break
        const landed = await frame[target.guard === 'hover' ? '_call' : '_send']('function() { return this.landed() }', [], true, deadline(5000, 5000)).then(({ value }) => value, (error) => { if (isGone(error) || frame._detached || error instanceof TimeoutError) return true; throw error })
        if (landed === true) break
        if (limit.over()) throw await this.fail(`locator.${action}`, limit, landed)
        await sleep(20)
      }
    } finally { if (before) await page.keyboard.hold(before) }
    if (!options.noWaitAfter) await page._afterAction(limit)
  }
  /** Where the frame is once the point can be seen. A frame in another process has to ask its parent to scroll, and that takes a moment. */
  private async offset(frame: Frame, { x, y }: { x: number; y: number }, limit: Deadline) {
    const page = this.page()
    const { width, height } = page.viewportSize() ?? await page.mainFrame().evaluate(() => ({ width: innerWidth, height: innerHeight }))
    for (let look = 0; ; look++) {
      const at = await frame._offset()
      if ((x + at.x >= 0 && y + at.y >= 0 && x + at.x <= width && y + at.y <= height) || look === 50 || limit.over()) return at
      await sleep(20)
    }
  }
  async click(options: PointOptions = {}) { await this.point('click', options, { enabled: true, guard: 'mouse' }, (x, y, own) => this.page().mouse.click(x, y, options, own)) }
  async dblclick(options: PointOptions = {}) { await this.point('dblclick', options, { enabled: true, guard: 'mouse' }, (x, y, own) => this.page().mouse.click(x, y, { ...options, clickCount: 2 }, own)) }
  async hover(options: PointOptions = {}) { await this.point('hover', options, { guard: 'hover' }, (x, y) => this.page().mouse.move(x, y)) }
  async tap(options: PointOptions = {}) {
    if (!this.page().hasTouch()) throw new Error('locator.tap: The page does not support tap. Use hasTouch context option to enable touch support.')
    await this.point('tap', options, { enabled: true, guard: 'tap' }, (x, y) => this.page().touchscreen.tap(x, y))
  }
  async fill(value: string, options: ActionOptions = {}) {
    if (typeof value !== 'string') throw new Error('locator.fill: value: expected string, got ' + typeof value)
    await this.page()._beforeAction(this.own())
    const { done } = await this.must<'type' | 'set'>('locator.fill', 'fill', (left) => [value, { strict: true, timeout: left, force: options.force }], this.limit(options.timeout))
    if (done === 'type') { if (value) await this.page().keyboard.insertText(value); else await this.page().keyboard.press('Delete', {}, this.own()) }
    await this.page().afterInput()
  }
  async clear(options: ActionOptions = {}) { await this.fill('', options) }
  /** The page settles first: one that is still building may replace the element, and the focus is lost with it. */
  async focus(options: ActionOptions = {}) { await this.page()._beforeAction(this.own()); await this.must('locator.focus', 'focus', (left) => [left], this.limit(options.timeout)) }
  async blur(options: ActionOptions = {}) { await this.must('locator.blur', 'blur', (left) => [left], this.limit(options.timeout)) }
  async press(key: string, options: KeyOptions = {}) {
    const limit = this.limit(options.timeout)
    await this.page()._beforeAction(this.own())
    await this.must('locator.press', 'focus', (left) => [left], limit)
    await this.page().keyboard.press(key, options, this.own())
    if (!options.noWaitAfter) await this.page()._afterAction(limit)
  }
  async pressSequentially(text: string, options: KeyOptions = {}) { await this.focus(options); await this.page().keyboard.type(text, options, this.own()) }
  async type(text: string, options: KeyOptions = {}) { await this.pressSequentially(text, options) }
  async setChecked(checked: boolean, options: PointOptions = {}) {
    const name = checked ? 'check' : 'uncheck'
    if ((await this.isChecked(options)) === checked) return
    await this.point(name, options, { enabled: true, guard: 'mouse' }, (x, y, own) => this.page().mouse.click(x, y, {}, own))
    if (!options.trial && (await this.isChecked(options)) !== checked) throw new Error(`locator.${name}: Clicking the checkbox did not change its state`)
  }
  async check(options: PointOptions = {}) { await this.setChecked(true, options) }
  async uncheck(options: PointOptions = {}) { await this.setChecked(false, options) }
  async selectOption(values: OptionValues, options: ActionOptions = {}): Promise<string[]> {
    const given = (values === null ? [] : Array.isArray(values) ? values : [values]) as (string | OptionValue | ElementHandle)[]
    const wanted = await Promise.all(given.map(async (value) => (typeof value === 'string' ? { valueOrLabel: value } : '_objectId' in value ? { index: await value.evaluate((option: HTMLOptionElement) => option.index) } : value)))
    await this.page()._beforeAction(this.own())
    return (await this.must<string[]>('locator.selectOption', 'selectOption', (left) => [wanted, { strict: true, timeout: left, force: options.force }], this.limit(options.timeout))).done
  }
  async selectText(options: ActionOptions = {}) { await this.page()._beforeAction(this.own()); await this.must('locator.selectText', 'selectTextOf', (left) => [{ strict: true, timeout: left, force: options.force }], this.limit(options.timeout)) }
  async scrollIntoViewIfNeeded(options: { timeout?: number } = {}) { await this.must('locator.scrollIntoViewIfNeeded', 'scroll', (left) => [left], this.limit(options.timeout)) }
  async dispatchEvent(type: string, init: Record<string, unknown> = {}, options: { timeout?: number } = {}) {
    if (Object.values(init).some((value) => value && typeof value === 'object' && '_objectId' in value)) {
      const handle = await this.elementHandle(options)
      await handle.evaluate((element: Element, { type, init }: any) => { const Kind = /^drag|^drop$/.test(type) ? DragEvent : Event; element.dispatchEvent(new Kind(type, { bubbles: true, cancelable: true, composed: true, ...init })) }, { type, init })
      return
    }
    await this.must('locator.dispatchEvent', 'dispatch', (left) => [type, init, left], this.limit(options.timeout))
  }
  async setInputFiles(files: InputFiles, options: ActionOptions = {}) {
    await this.page()._beforeAction(this.own())
    const handle = await this.elementHandle(options)
    const target = (await handle.evaluateHandle((node: any) => (node.nodeName === 'LABEL' ? node.control : node))) as ElementHandle
    await setFiles(target, files)
  }
  async dragTo(target: Locator, options: DragOptions = {}) {
    const { mouse } = this.page()
    const limit = this.limit(options.timeout)
    await this.point('dragTo', { ...options, timeout: limit.limit, position: options.sourcePosition }, { hitTest: true, guard: 'hover' }, async (x, y) => { await mouse.move(x, y) })
    await mouse.down()
    await target.point('dragTo', { ...options, force: true, timeout: limit.limit, position: options.targetPosition }, { hitTest: false }, // Entering the target and hovering over it are separate events, and a drop needs both.
      async (x, y) => { await mouse.move(x, y, { steps: options.steps ?? 2 }); await mouse.move(x, y) })
    await mouse.up()
  }
  async drop(payload: { files?: string | string[] | FilePayload | FilePayload[]; data?: Record<string, string> }, options: { position?: { x: number; y: number }; timeout?: number } = {}) {
    const given = await Promise.all([payload.files ?? []].flat().map((file) => (typeof file === 'string' ? payloadOf(file) : file)))
    const files = given.map((file) => ({ name: file.name, type: file.mimeType, text: file.buffer.toString('base64') }))
    await this.evaluate((element, { files, data, position }) => {
      const transfer = new DataTransfer()
      for (const file of files) transfer.items.add(new File([Uint8Array.from(atob(file.text), (char) => char.charCodeAt(0))], file.name, { type: file.type }))
      for (const [type, value] of Object.entries(data)) transfer.setData(type, value)
      const { x, y, width, height } = element.getBoundingClientRect()
      for (const name of ['dragenter', 'dragover', 'drop']) element.dispatchEvent(new DragEvent(name, { bubbles: true, cancelable: true, composed: true, dataTransfer: transfer, clientX: x + (position?.x ?? width / 2), clientY: y + (position?.y ?? height / 2) }))
    }, { files, data: payload.data ?? {}, position: options.position }, { timeout: options.timeout })
  }
  async screenshot(options: Omit<ScreenshotOptions, 'clip' | 'fullPage'> & { timeout?: number } = {}): Promise<Buffer> {
    await this.must('locator.screenshot', 'target', (left) => [{ strict: true, timeout: left, stable: true, hitTest: false }], this.limit(options.timeout))
    const box = await this.boundingBox(options)
    if (!box) throw new Error('locator.screenshot: Element has no size')
    const scroll = await this.page().evaluate(() => ({ x: scrollX, y: scrollY }))
    const left = Math.floor(box.x + scroll.x + 1e-3)
    const top = Math.floor(box.y + scroll.y + 1e-3)
    return this.page()._shoot({ ...options, clip: { x: left, y: top, width: Math.ceil(box.x + scroll.x + box.width - 1e-3) - left, height: Math.ceil(box.y + scroll.y + box.height - 1e-3) - top } }, true)
  }
  /** Draws a box round every element that fits now, until `hideHighlight` or the next page. */
  async highlight({ style }: { style?: string | Record<string, string | number> } = {}) {
    const css = typeof style === 'string' ? style : Object.entries(style ?? {}).map(([name, value]) => `${name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}:${value}`).join(';')
    const name = this.toString()
    await this.hideHighlight()
    await this.evaluateAll((elements, { css, name }) => {
      for (const element of elements) {
        const { x, y, width, height } = element.getBoundingClientRect()
        const box = document.createElement('bonker-highlight')
        box.dataset.locator = name
        box.style.cssText = `position:fixed;z-index:2147483647;pointer-events:none;left:${x}px;top:${y}px;width:${width}px;height:${height}px;background:rgb(111 168 220 / 50%);${css}`
        document.documentElement.append(box)
      }
    }, { css, name })
    return { dispose: () => this.hideHighlight(), [Symbol.asyncDispose]: () => this.hideHighlight() }
  }
  async hideHighlight() { await this._frame.evaluate((name) => { for (const box of document.querySelectorAll<HTMLElement>('bonker-highlight')) if (name === '' || box.dataset.locator === name) box.remove() }, this.toString()) }
  /** Where this element is at exact times, in milliseconds from now. See `page.track`.
   * @internal */
  async _track(options: TrackRequest) { return (await this._ask<{ samples: MotionSample[]; declared: Declared[] }>('track', () => [options], deadline(0, 0))).value }
  /** The code that finds this element in a test, such as `getByRole('button', { name: 'Save' })`. */
  async toCode(options: { timeout?: number } = {}) { await this.waitFor({ state: 'attached', ...options }); return (await this._ask<string | null>('naming', () => [], deadline(0, 0))).value ?? '' }
}

/** Gives a file input its files. In-memory payloads are written to a scratch folder first. */
export async function setFiles(target: ElementHandle, files: InputFiles) {
  const list = (Array.isArray(files) ? files : [files]) as (string | FilePayload)[]
  const paths: string[] = []
  let folder: string | undefined
  for (const [index, file] of list.entries()) {
    if (typeof file === 'string') { paths.push(resolvePath(file)); continue }
    folder ??= scratch('files')
    const path = join(await mkdtemp(join(folder, `${index}-`)), file.name)
    await writeFile(path, file.buffer)
    paths.push(path)
  }
  if (!paths.length) {
    await target.evaluate((node: HTMLInputElement) => { node.value = ''; node.dispatchEvent(new Event('input', { bubbles: true, composed: true })); node.dispatchEvent(new Event('change', { bubbles: true })) })
    return
  }
  const multiple = await target.evaluate((node: any) => { if (node?.nodeName !== 'INPUT' || node.type !== 'file') throw new Error('Node is not an HTMLInputElement of type file'); return node.multiple || node.webkitdirectory })
  if (paths.length > 1 && !multiple) throw new Error('Non-multiple file input can only accept single file')
  await target._frame._page.driver.setFiles(target._objectId!, paths)
  if (target._frame._page.context().browser()?.browserType().name() === 'webkit') await target.evaluate((node: any) => { node.dispatchEvent(new Event('input', { bubbles: true, composed: true })); node.dispatchEvent(new Event('change', { bubbles: true })) })
}

export class FrameLocator extends LocatorOwner {
  constructor(private readonly holder: Locator) { super() }
  /** @internal */ _locate(steps: Step[], text: string) { const { _frame, _path, _steps, _text } = this.holder; return new Locator(_frame, [..._path, _steps], steps, `${_text}.contentFrame().${text}`) }
  locator(selector: string | Locator, options?: FilterOptions) {
    const made = typeof selector === 'string' ? this._locate(parseSelector(selector).steps, `locator(${show(selector)})`) : this._locate(selector._steps, String(selector))
    return options ? made.filter(options) : made
  }
  frameLocator(selector: string) { return new FrameLocator(this.locator(selector)) }
  owner() { return this.holder }
  first() { return new FrameLocator(this.holder.first()) }
  last() { return new FrameLocator(this.holder.last()) }
  nth(index: number) { return new FrameLocator(this.holder.nth(index)) }
}
