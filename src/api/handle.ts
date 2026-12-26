import type { Remote } from '../engine/driver.ts'
import type { Frame } from './frame.ts'
import { Locator, type ActionOptions, type InputFiles, type KeyOptions, type OptionValues, type PointOptions } from './locator.ts'
import { functionText } from './util.ts'

/** The first match, or the complaint strict mode makes about a second one. */
export function one(found: ElementHandle[], selector: string, strict: boolean) {
  if (strict && found.length > 1) throw new Error(`strict mode violation: locator(${quote(selector)}) resolved to ${found.length} elements`)
  return found[0] ?? null
}
export const quote = (text: string) => `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`

/** Where the values of a handle live: a document, or a worker. */
export interface Realm { _evaluate(fn: Function | string, arg: unknown, asHandle: boolean): Promise<any>; _release(objectId: string): void }

/** A value that stays in the page. */
export class JSHandle<T = any> {
  /** @internal */ readonly _objectId?: string
  private readonly inline?: any
  /** @internal */ constructor(private readonly realm: Realm, readonly _remote: Remote) { this._objectId = _remote.objectId; this.inline = _remote.value }
  async evaluate<R>(fn: string | ((value: T, arg: any) => R), arg?: unknown): Promise<Awaited<R>> {
    if (typeof fn === 'string') return this.realm._evaluate(fn, this, false)
    return this.realm._evaluate(wrap(fn), [this, arg], false)
  }
  async evaluateHandle(fn: string | ((value: T, arg: any) => any), arg?: unknown): Promise<JSHandle> { return this.realm._evaluate(typeof fn === 'string' ? fn : wrap(fn), typeof fn === 'string' ? this : [this, arg], true) }
  async jsonValue(): Promise<T> { return this._objectId ? this.evaluate((value: any) => value) as Promise<T> : this.inline }
  async getProperty(name: string): Promise<JSHandle> { return this.evaluateHandle((value: any, key: string) => value[key], name) }
  async getProperties(): Promise<Map<string, JSHandle>> {
    const out = new Map<string, JSHandle>()
    for (const name of await this.evaluate((value: any) => Object.keys(value))) out.set(name, await this.getProperty(name))
    return out
  }
  asElement(): ElementHandle | null { return null }
  async dispose() { if (this._objectId) this.realm._release(this._objectId) }
  async [Symbol.asyncDispose]() { await this.dispose() }
  toString() { return this._remote.description ?? String(this.inline) }
}
// The page calls `fn(value, arg)`, so the pair is spread inside it.
const wrap = (fn: Function) => `((f) => ([value, arg]) => f(value, arg))(${functionText(fn)})` as unknown as string

export class ElementHandle<T extends Node = any> extends JSHandle<T> {
  /** @internal */ constructor(readonly _frame: Frame, remote: Remote) { super(_frame, remote) }
  /** The same actions as a locator, aimed at exactly this element. */
  private get self() { return new Locator(this._frame, [], [{ handle: 0 }], 'elementHandle', [this]) }
  asElement() { return this }
  async contentFrame(): Promise<Frame | null> { const id = await this._frame._page.driver.contentFrameId(this._objectId!); return id && id !== this._frame._id ? this._frame._page._frameById(id) ?? null : null }
  async ownerFrame(): Promise<Frame | null> { return this._frame }
  boundingBox() { return this.self.boundingBox() }
  screenshot(options?: Parameters<Locator['screenshot']>[0]) { return this.self.screenshot(options) }
  click(options?: PointOptions) { return this.self.click(options) }
  dblclick(options?: PointOptions) { return this.self.dblclick(options) }
  hover(options?: PointOptions) { return this.self.hover(options) }
  tap(options?: PointOptions) { return this.self.tap(options) }
  fill(value: string, options?: ActionOptions) { return this.self.fill(value, options) }
  type(text: string, options?: KeyOptions) { return this.self.pressSequentially(text, options) }
  press(key: string, options?: KeyOptions) { return this.self.press(key, options) }
  focus() { return this.self.focus() }
  check(options?: PointOptions) { return this.self.check(options) }
  uncheck(options?: PointOptions) { return this.self.uncheck(options) }
  setChecked(checked: boolean, options?: PointOptions) { return this.self.setChecked(checked, options) }
  selectOption(values: OptionValues, options?: ActionOptions) { return this.self.selectOption(values, options) }
  selectText(options?: ActionOptions) { return this.self.selectText(options) }
  setInputFiles(files: InputFiles, options?: ActionOptions) { return this.self.setInputFiles(files, options) }
  scrollIntoViewIfNeeded(options?: { timeout?: number }) { return this.self.scrollIntoViewIfNeeded(options) }
  textContent() { return this.self.textContent() }
  innerText() { return this.self.innerText() }
  innerHTML() { return this.self.innerHTML() }
  inputValue(options?: { timeout?: number }) { return this.self.inputValue(options) }
  getAttribute(name: string) { return this.self.getAttribute(name) }
  isVisible() { return this.self.isVisible() }
  isHidden() { return this.self.isHidden() }
  isEnabled() { return this.self.isEnabled() }
  isDisabled() { return this.self.isDisabled() }
  isEditable() { return this.self.isEditable() }
  isChecked() { return this.self.isChecked() }
  dispatchEvent(type: string, init?: Record<string, unknown>) { return this.self.dispatchEvent(type, init) }
  waitForElementState(state: 'visible' | 'hidden' | 'stable' | 'enabled' | 'disabled' | 'editable', options: { timeout?: number } = {}) { return state === 'visible' || state === 'hidden' ? this.self.waitFor({ state, ...options }) : this.self._ready(state, options) }
  async $(selector: string, { strict }: { strict?: boolean } = {}): Promise<ElementHandle | null> { return one(await this.self.locator(selector).elementHandles(), selector, Boolean(strict)) }
  async waitForSelector(selector: string, options: { state?: 'attached' | 'detached' | 'visible' | 'hidden'; timeout?: number; strict?: boolean } = {}): Promise<ElementHandle | null> {
    const locator = options.strict ? this.self.locator(selector) : this.self.locator(selector).first()
    await locator.waitFor(options)
    return options.state === 'hidden' || options.state === 'detached' ? null : (await locator.elementHandles())[0] ?? null
  }
  async $$(selector: string): Promise<ElementHandle[]> { return this.self.locator(selector).elementHandles() }
  async $eval(selector: string, fn: (element: any, arg: any) => any, arg?: unknown) { return this.self.locator(selector).first().evaluate(fn, arg) }
  async $$eval(selector: string, fn: (elements: any[], arg: any) => any, arg?: unknown) { return this.self.locator(selector).evaluateAll(fn, arg) }
}
