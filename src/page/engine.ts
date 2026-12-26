// Runs inside the page. Every wait happens here, next to the thing being waited for: one message
// comes in, one answer goes back the moment the page is ready, and nothing polls across the pipe.
import {
  cached, checkedState, descriptionOf, isAriaHidden, isDisabled, isReadOnly, isVisible, nameOf, parentOf, roleOf, squash, styleOf, textOf,
} from './dom.ts'
import { query, refOf, toRegExp, type Step } from './select.ts'
import { snapshot, type SnapshotOptions } from './snapshot.ts'
import { filmControl, track } from './motion.ts'
import { naming } from './naming.ts'
import { nearest } from './nearest.ts'

type Real = { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout; requestAnimationFrame: typeof requestAnimationFrame; now: () => number }
const own: Real = {
  setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window), requestAnimationFrame: window.requestAnimationFrame.bind(window), now: performance.now.bind(performance),
}
/** The page's clock may be faked by the test. Our own waiting always runs on the real one. */
export const real = (): Real => (window as any).__bonkerClock?.real ?? own

export class PageError extends Error {}
type Failure = { failed: string; log?: string }
const oneLine = (text: string, max = 100) => { const flat = text.replace(/\s+/g, ' ').trim(); return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat }

/** `<button id="go" class="big">Go</button>`, short enough to read in an error. */
export function describe(element: Element) {
  const attributes = [...element.attributes].filter(({ name }) => name !== 'style').map(({ name, value }) => (value === '' ? name : `${name}="${oneLine(value, 60)}"`)).sort((a, b) => a.length - b.length)
  const open = oneLine(`${element.localName}${attributes.length ? ` ${attributes.join(' ')}` : ''}`, 200)
  const text = oneLine(element.textContent ?? '', 50)
  return element.childElementCount || text ? `<${open}>${element.childElementCount && !text ? '…' : text}</${element.localName}>` : `<${open}/>`
}

type Check<T> = () => { done: T } | { wait: string }
/** How long a wait may take. With `still`, a wait nobody chose a limit for, it also ends once the page
 *  has done nothing for that long: whatever is missing by then is not on its way. */
export type Limit = number | { most: number; still: number }
const most = (limit: Limit) => (typeof limit === 'number' ? limit : limit.most)
const less = (limit: Limit, left: number): Limit => (typeof limit === 'number' ? left : { ...limit, most: left })
class Stillness {
  private moved = real().now()
  private readonly observer?: MutationObserver
  readonly ms: number
  constructor(limit: Limit) {
    this.ms = typeof limit === 'number' ? 0 : limit.still
    if (!this.ms) return
    this.observer = new MutationObserver(() => { this.moved = real().now() })
    this.observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
  }
  /** A spinner, a moving element or a half-loaded page all mean that something is still coming. */
  over(): boolean {
    if (!this.ms || real().now() - this.moved < this.ms) return false
    const busy = document.readyState !== 'complete' || document.querySelector('[aria-busy=true]') || document.getAnimations().some((animation) => animation.playState === 'running')
    if (busy) this.moved = real().now() - this.ms + 500
    return !busy
  }
  end() { this.observer?.disconnect() }
}
/**
 * Runs `check` until it is done. A change in the page wakes it at once; a slow timer covers what
 * no event announces, such as a style that a media query or an animation changes.
 */
function until<T>(limit: Limit, check: Check<T>, stillness = new Stillness(limit)): Promise<{ done: T } | Failure> {
  const clock = real()
  const timeout = most(limit)
  const end = timeout > 0 ? clock.now() + timeout : Infinity
  let reason = ''
  const attempt = () => cached(() => {
    const result = check()
    if ('wait' in result) { reason = result.wait; return }
    return result
  })
  const first = attempt()
  if (first) { stillness.end(); return Promise.resolve(first) }
  return new Promise((resolve, reject) => {
    let timer = 0 as any
    let queued = false
    let pause = 16
    const events = ['transitionend', 'transitionstart', 'animationend', 'animationstart', 'focusin', 'focusout', 'input', 'change', 'scroll', 'load', 'toggle', 'resize']
    const finish = (settle: () => void) => {
      clock.clearTimeout(timer)
      observer.disconnect()
      stillness.end()
      for (const name of events) window.removeEventListener(name, wake, true)
      settle()
    }
    const run = () => {
      queued = false
      try {
        const result = attempt()
        if (result) return finish(() => resolve(result))
      } catch (error) { return finish(() => reject(error)) }
      const left = end - clock.now()
      if (left <= 0) return finish(() => resolve({ failed: 'timeout', log: reason }))
      if (stillness.over()) return finish(() => resolve({ failed: 'still', log: reason }))
      clock.clearTimeout(timer)
      timer = clock.setTimeout(run, Math.min(pause, left))
      pause = Math.min(pause * 1.5, 100)
    }
    // Many mutations in one task cause one check, after the page has finished its own work.
    const wake = () => { if (!queued) { queued = true; clock.clearTimeout(timer); timer = clock.setTimeout(run, 0) } }
    const observer = new MutationObserver(wake)
    observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
    for (const host of document.querySelectorAll('*')) if (host.shadowRoot) observer.observe(host.shadowRoot, { subtree: true, childList: true, attributes: true, characterData: true })
    for (const name of events) window.addEventListener(name, wake, true)
    timer = clock.setTimeout(run, 8)
  })
}
const frame = () => new Promise<number>((resolve) => real().requestAnimationFrame(() => resolve(real().now())))

class Strict extends Error {}
function one(steps: Step[], handles: Element[], strict: boolean): Element | undefined {
  const found = query(steps, document, handles)
  if (strict && found.length > 1) {
    const list = found.slice(0, 10).map((element, index) => `    ${index + 1}) ${describe(element)} aka ${naming(element)}`)
    if (found.length > 10) list.push('    ...')
    throw new Strict(`strict mode violation: %LOCATOR% resolved to ${found.length} elements:\n${list.join('\n')}\n`)
  }
  return found[0]
}

const labelTarget = (element: Element): Element => (element.nodeName === 'LABEL' ? (element as HTMLLabelElement).control ?? element : element)
const buttonTarget = (element: Element): Element => (element.matches('input,textarea,select') || (element as HTMLElement).isContentEditable ? element : element.closest('button,[role=button],a,[role=link]') ?? element)
/** Text inside a label or a wrapper stands for the control it belongs to. */
const control = (element: Element): Element => {
  if (element.matches('input,textarea,select') || (element as HTMLElement).isContentEditable) return element
  const label = element.closest('label')
  return label?.control ?? labelTarget(element)
}

const deepest = (x: number, y: number) => {
  let found: Element | null = null
  let root: Document | ShadowRoot = document
  for (;;) {
    const hit: Element | null = root.elementFromPoint(x, y)
    if (!hit || hit === found) return found
    found = hit
    if (!hit.shadowRoot || hit.shadowRoot === root) return found
    root = hit.shadowRoot
  }
}
function hits(target: Element, hit: Element | null | undefined): true | string {
  const wanted = buttonTarget(target)
  const chain: Element[] = []
  for (let element = hit ?? undefined; element; element = (element as any).assignedSlot ?? parentOf(element)) {
    if (element === target || element === wanted) return true
    chain.push(element)
  }
  if (!hit) return 'nothing is at that point'
  // Name the outermost layer that is not also around the target: that is the overlay in the way.
  let layer = hit
  for (const element of chain) if (!element.contains(target)) layer = element
  return layer === hit ? `${describe(hit)} intercepts pointer events` : `${describe(hit)} from ${describe(layer)} subtree intercepts pointer events`
}

function clickablePoint(element: Element, position?: { x: number; y: number }): { x: number; y: number } | string {
  if (position) {
    const rect = element.getBoundingClientRect()
    const style = styleOf(element)
    return { x: rect.left + parseFloat(style.borderLeftWidth || '0') + position.x, y: rect.top + parseFloat(style.borderTopWidth || '0') + position.y }
  }
  for (const rect of element.getClientRects()) {
    const left = Math.max(0, rect.left)
    const top = Math.max(0, rect.top)
    const right = Math.min(innerWidth, rect.right)
    const bottom = Math.min(innerHeight, rect.bottom)
    if (right - left > 0 && bottom - top > 0 && (right - left) * (bottom - top) > 0.99) return { x: (left + right) / 2, y: (top + bottom) / 2 }
  }
  return 'element is outside of the viewport'
}
/** Firefox has no `scrollIntoViewIfNeeded`. `nearest` leaves a box alone when the element already shows
 *  in it, so only the boxes that moved are the ones to centre. */
function centreIfNeeded(element: Element) {
  const boxes: { box: Element; top: number; left: number }[] = []
  for (let box = parentOf(element); box; box = parentOf(box)) boxes.push({ box, top: box.scrollTop, left: box.scrollLeft })
  element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  for (const { box, top, left } of boxes) {
    if (box.scrollTop === top && box.scrollLeft === left) continue
    const { x, y, width, height } = element.getBoundingClientRect()
    const page = box === document.scrollingElement
    const frame = box.getBoundingClientRect()
    const middleX = page ? innerWidth / 2 : frame.x + box.clientLeft + box.clientWidth / 2
    const middleY = page ? innerHeight / 2 : frame.y + box.clientTop + box.clientHeight / 2
    box.scrollBy({ left: box.scrollLeft === left ? 0 : x + width / 2 - middleX, top: box.scrollTop === top ? 0 : y + height / 2 - middleY, behavior: 'instant' })
  }
}
function scrollTo(element: Element, attempt: number) {
  const scrollers: HTMLElement[] = []
  for (let node: Element | undefined = element; node; node = parentOf(node)) if (getComputedStyle(node).scrollBehavior === 'smooth') scrollers.push(node as HTMLElement)
  const before = scrollers.map((node) => node.style.scrollBehavior)
  for (const node of scrollers) node.style.scrollBehavior = 'auto'
  const blocks = ['end', 'center', 'start'] as const
  const lined = element as Element & { scrollIntoViewIfNeeded?: (center: boolean) => void }
  if (attempt % 4 === 0) { if (lined.scrollIntoViewIfNeeded) lined.scrollIntoViewIfNeeded(true); else centreIfNeeded(element) }
  else element.scrollIntoView({ block: blocks[(attempt + 2) % 3 as 0 | 1 | 2], inline: blocks[(attempt + 2) % 3 as 0 | 1 | 2], behavior: 'instant' })
  scrollers.forEach((node, index) => { node.style.scrollBehavior = before[index]! })
}

const inView = (element: Element) => new Promise<number>((resolve) => {
  const observer = new IntersectionObserver((entries) => { observer.disconnect(); resolve(entries[0]!.intersectionRatio) })
  observer.observe(element)
  real().requestAnimationFrame(() => {})
})

/** WebKit scrolls to what was focused from a timer of its own. One of ours, set after it, fires once that scroll has landed. */
const revealed = () => new Promise<void>((resolve) => { real().setTimeout(resolve, 0) })

export type TargetOptions = {
  strict: boolean; timeout: Limit; force?: boolean; position?: { x: number; y: number }; visible?: boolean; stable?: boolean; enabled?: boolean; editable?: boolean; point?: boolean; hitTest?: boolean; guard?: 'mouse' | 'tap' | 'hover'
}

const guards: Record<string, string[]> = {
  hover: ['mousemove', 'pointermove', 'pointerover', 'mouseover', 'pointerenter', 'mouseenter'],
  tap: ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'touchcancel'],
  mouse: ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'click', 'auxclick', 'dblclick', 'contextmenu'],
}

export type Expectation = {
  kind: string; expected?: any; isNot: boolean; timeout: number; strict?: boolean; ignoreCase?: boolean; useInnerText?: boolean; attribute?: string; ratio?: number; pseudo?: string
}
type Reading = { pass: boolean; received?: any; missing?: boolean }

class Engine {
  private guard?: { hit?: true | string; end: () => void }

  // ---- values in and out

  parse(json: any, handles: any[]): any {
    const seen: any[] = []
    const read = (value: any): any => {
      if (value === null || typeof value !== 'object') return value
      if (Array.isArray(value)) { const list: any[] = []; seen.push(list); for (const item of value) list.push(read(item)); return list }
      if ('$b' in value) {
        const { $b: kind, v } = value
        switch (kind) {
          case 'u': return undefined
          case 'n': return v === '-0' ? -0 : Number(v)
          case 'i': return BigInt(v)
          case 'd': return new Date(v)
          case 'r': return new RegExp(v, value.f)
          case 'l': return new URL(v)
          case 'e': { const error = new Error(v); error.name = value.n; error.stack = value.s; return error }
          case 'h': return handles[v]
          case 't': { const bytes = Uint8Array.from(atob(v), (char) => char.charCodeAt(0)); return value.k === 'ArrayBuffer' ? bytes.buffer : new (window as any)[value.k](bytes.buffer) }
          case 's': return seen[v]
        }
      }
      const object: any = {}
      seen.push(object)
      for (const key of Object.keys(value)) object[key] = read(value[key])
      return object
    }
    return read(json)
  }

  /** Values JSON would lose (undefined, NaN, dates, errors, cycles) travel under a `$b` tag. */
  pack(input: any): any {
    const seen = new Map<object, number>()
    const write = (value: any): any => {
      if (value === undefined || typeof value === 'function' || typeof value === 'symbol') return { $b: 'u' }
      if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
      if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0) ? value : { $b: 'n', v: Object.is(value, -0) ? '-0' : String(value) }
      if (typeof value === 'bigint') return { $b: 'i', v: String(value) }
      if (value === window) return 'ref: <Window>'
      if (value instanceof Document) return 'ref: <Document>'
      if (value instanceof Node) return 'ref: <Node>'
      if (value instanceof Date) return { $b: 'd', v: Number.isNaN(Number(value)) ? NaN : value.toISOString() }
      if (value instanceof URL) return { $b: 'l', v: value.href }
      if (value instanceof RegExp) return { $b: 'r', v: value.source, f: value.flags }
      if (value instanceof Error) return { $b: 'e', n: value.name, v: value.message, s: String(value.stack ?? '') }
      const known = seen.get(value)
      if (known !== undefined) return { $b: 's', v: known }
      if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
        const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
        let text = ''
        for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
        return { $b: 't', k: value.constructor.name, v: btoa(text) }
      }
      seen.set(value, seen.size)
      if (Array.isArray(value)) return value.map(write)
      const keys = Object.keys(value)
      if (!keys.length && typeof value.toJSON === 'function') { try { return write(value.toJSON()) } catch { /* fall through to an empty object */ } }
      const out: any = {}
      for (const key of keys) { let item; try { item = value[key] } catch { continue } out[key] = write(item) }
      return out
    }
    return write(input)
  }

  private async packed(work: () => any) {
    try { return { v: this.pack(await work()) } } catch (error) {
      return { e: error instanceof Error ? { name: error.name, message: error.message, stack: String(error.stack ?? '') } : { name: 'Error', message: typeof error === 'object' ? JSON.stringify(error) : String(error), stack: '' } }
    }
  }
  evaluate(fn: any, arg: any, handles: any[]) { return this.packed(() => fn(this.parse(arg, handles))) }
  evaluateText(text: string, arg: any, handles: any[]) {
    return this.packed(() => { const value = (0, eval)(text); return typeof value === 'function' ? value(this.parse(arg, handles)) : value })
  }
  handleText(text: string, arg: any, handles: any[]) { const value = (0, eval)(text); return typeof value === 'function' ? value(this.parse(arg, handles)) : value }
  /** Waits for the element, then runs the caller's function on it, in one trip. */
  async evaluateOn(steps: Step[], fn: any, arg: any, handles: any[], timeout: Limit, count: number) {
    const waited = await this.settle(() => until(timeout, () => { const element = one(steps, handles.slice(count), true); return element ? { done: element } : { wait: '' } }))
    if (!('done' in waited)) return waited
    return this.packed(() => fn(waited.done, this.parse(arg, handles)))
  }
  evaluateAll(steps: Step[], fn: any, arg: any, handles: any[], count: number) { return this.packed(() => fn(query(steps, document, handles.slice(count)), this.parse(arg, handles))) }
  private async settle<T>(work: () => Promise<{ done: T } | Failure>): Promise<{ done: T } | Failure> {
    try { return await work() } catch (error) {
      if (error instanceof Strict) return { failed: 'strict', log: error.message }
      return { failed: 'error', log: error instanceof Error ? error.message : String(error) }
    }
  }
  async waitForFunction(fn: any, arg: any, handles: any[], timeout: number, polling: number | 'raf') {
    const clock = real()
    const end = timeout > 0 ? clock.now() + timeout : Infinity
    const value = this.parse(arg, handles)
    for (;;) {
      const result = await fn(value)
      if (result) return result
      if (clock.now() >= end) throw new PageError('__bonker_timeout__')
      await (polling === 'raf' ? frame() : new Promise((resolve) => clock.setTimeout(resolve, Math.min(polling, Math.max(0, end - clock.now())))))
    }
  }
  textFunction(text: string) { return (arg: any) => { const value = (0, eval)(text); return typeof value === 'function' ? value(arg) : value } }

  // ---- elements

  count(steps: Step[], handles: Element[]) { return query(steps, document, handles).length }
  find(steps: Step[], handles: Element[]) { return query(steps, document, handles) }
  first(steps: Step[], handles: Element[], strict: boolean) { return one(steps, handles, strict) ?? null }
  at(list: Element[], index: number) { return list[index] }
  describe(element: Element) { return describe(element) }

  waitFor(steps: Step[], handles: Element[], state: string, timeout: Limit, strict: boolean) {
    return this.settle(() => until(timeout, () => {
      const element = one(steps, handles, strict)
      const visible = Boolean(element && isVisible(element))
      const ok = state === 'attached' ? element : state === 'detached' ? !element : state === 'visible' ? visible : !visible
      return ok ? { done: true } : { wait: element ? `locator resolved to ${visible ? 'visible' : 'hidden'} ${describe(element)}` : '' }
    }))
  }
  async waitForHandle(steps: Step[], handles: Element[], timeout: number, strict: boolean) {
    const result = await until(timeout, () => { const element = one(steps, handles, strict); return element ? { done: element } : { wait: '' } })
    if ('done' in result) return result.done
    throw new PageError('__bonker_timeout__')
  }

  /** Reads one fact from the element once it exists. */
  read(steps: Step[], handles: Element[], what: string, arg: any, timeout: Limit) {
    return this.settle(() => until<any>(timeout, () => {
      const element = one(steps, handles, true)
      if (!element) return { wait: '' }
      switch (what) {
        case 'textContent': return { done: element.textContent }
        case 'innerText': if (!(element instanceof HTMLElement)) throw new Error('Node is not an HTMLElement'); return { done: element.innerText }
        case 'innerHTML': return { done: element.innerHTML }
        case 'attribute': return { done: element.getAttribute(arg) }
        case 'value': { const target = labelTarget(element) as HTMLInputElement; if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(target.nodeName)) throw new Error('Node is not an <input>, <textarea> or <select> element'); return { done: target.value } }
        case 'box': return { done: this.box(element) }
        case 'enabled': return { done: !isDisabled(labelTarget(element)) }
        case 'disabled': return { done: isDisabled(labelTarget(element)) }
        case 'editable': return { done: this.editable(element) }
        case 'checked': { const state = checkedState(labelTarget(element)); if (state === undefined) throw new Error('Not a checkbox or radio button'); return { done: state === true } }
        case 'aria': return { done: snapshot(element, arg as SnapshotOptions) }
        default: throw new Error(`Unknown read ${what}`)
      }
    }))
  }
  visible(steps: Step[], handles: Element[]) { const element = one(steps, handles, true); return Boolean(element && isVisible(element)) }
  box(element: Element) {
    if (!isRendered(element)) return null
    const { left, top, width, height } = element.getBoundingClientRect()
    return { x: left, y: top, width, height }
  }
  private editable(element: Element) {
    const target = control(element)
    const readOnly = isReadOnly(target)
    if (readOnly === undefined) throw new Error('Element is not an <input>, <textarea>, <select> or [contenteditable] and does not have a role allowing [aria-readonly]')
    return !readOnly && !isDisabled(target)
  }
  allTexts(steps: Step[], handles: Element[], inner: boolean) { return query(steps, document, handles).map((element) => (inner ? (element as HTMLElement).innerText : element.textContent ?? '')) }
  /** Where this frame's viewport sits in the top page, when it may look. */
  frameOffset() {
    let x = 0
    let y = 0
    let current: Window = window
    try {
      while (current !== current.parent) {
        const holder = current.frameElement
        if (!holder) return { x, y, partial: true }
        const inset = this.frameInset(holder)
        x += inset.x
        y += inset.y
        current = current.parent
      }
    } catch { return { x, y, partial: true } }
    return { x, y, partial: false }
  }
  frameInset(holder: Element) {
    const rect = holder.getBoundingClientRect()
    const style = getComputedStyle(holder)
    const inset = (side: string) => parseFloat((style as any)[`border${side}Width`]) + parseFloat((style as any)[`padding${side}`])
    return { x: rect.left + inset('Left'), y: rect.top + inset('Top') }
  }

  /**
   * Gets an element ready to be acted on: there, visible, enabled, still, scrolled into view and
   * not covered. Returns the point to press, and leaves a guard that proves the press landed.
   */
  async target(steps: Step[], handles: Element[], options: TargetOptions): Promise<{ done: { x: number; y: number; text: string } } | Failure> {
    this.guard?.end()
    const clock = real()
    const end = most(options.timeout) > 0 ? clock.now() + most(options.timeout) : Infinity
    const stillness = new Stillness(options.timeout)
    const over = () => (clock.now() >= end ? 'timeout' : stillness.over() ? 'still' : undefined)
    let log = ''
    try {
      for (let attempt = 0; ; attempt++) {
        const left = end === Infinity ? 0 : Math.max(1, end - clock.now())
        const ready = await until(less(options.timeout, left), () => {
          const element = one(steps, handles, options.strict)
          if (!element) return { wait: '' }
          const found = `locator resolved to ${describe(element)}`
          if (options.force) return { done: element }
          if (options.visible !== false && !isVisible(element)) return { wait: `${found}\nelement is not visible` }
          if (options.enabled && isDisabled(control(element))) return { wait: `${found}\nelement is not enabled` }
          if (options.editable && !this.editable(element)) return { wait: `${found}\nelement is not editable` }
          return { done: element }
        })
        if (!('done' in ready)) return { failed: ready.failed, log: [log, ready.log].filter(Boolean).join('\n') }
        const element = ready.done!
        if (options.stable !== false && !options.force && !(await still(element, end))) { log = 'element is not stable'; const late = over(); if (!late) continue; return { failed: late, log } }
        if (options.point === false) return { done: { x: 0, y: 0, text: describe(element) } }
        scrollTo(element, options.force ? 0 : attempt)
        const point = clickablePoint(element, options.position)
        if (typeof point === 'string') {
          log = point
          const late = over()
          if (options.force || late) return { failed: options.force ? 'error' : late!, log: options.force ? 'Element is outside of the viewport' : log }
          await frame()
          continue
        }
        if (options.hitTest !== false && !options.force) {
          const hit = hits(element, deepest(point.x, point.y))
          if (hit !== true) {
            log = hit
            const late = over()
            if (late) return { failed: late, log }
            await new Promise((resolve) => clock.setTimeout(resolve, attempt < 2 ? 16 : 60))
            continue
          }
          if (options.guard) this.protect(element, options.guard)
        }
        return { done: { ...point, text: describe(element) } }
      }
    } catch (error) {
      if (error instanceof Strict) return { failed: 'strict', log: error.message }
      return { failed: 'error', log: (error as Error).message }
    } finally { stillness.end() }
  }
  /** Between the check and the press the page may move. If the press would land elsewhere, stop it. */
  private protect(element: Element, kind: 'mouse' | 'tap' | 'hover') {
    const names = guards[kind]!
    const guard = { hit: undefined as true | string | undefined, end: () => { for (const name of names) window.removeEventListener(name, listen, true); if (this.guard === guard) this.guard = undefined } }
    const listen = (event: Event) => {
      if (!event.isTrusted) return
      const at = 'touches' in event ? (event as TouchEvent).changedTouches[0] : (event as MouseEvent)
      // What the event reached counts first. The page's own listeners run before this one, and one
      // that draws something over the spot on the press would make the point look covered.
      const reached = event.composedPath()[0]
      if (guard.hit === undefined && at) guard.hit = reached instanceof Element && hits(element, reached) === true ? true : hits(element, deepest(at.clientX, at.clientY))
      if (typeof guard.hit === 'string') { event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation() }
    }
    for (const name of names) window.addEventListener(name, listen, { capture: true, passive: false })
    this.guard = guard
  }
  /** Lets the page take `count` turns: each is one message it posts to itself. A framework that renders
   *  in slices posts its next slice the same way, so its slices run in between. */
  async turns(count: number, enough = () => false) {
    const { port1, port2 } = new MessageChannel()
    for (let i = 0; i < count && !enough(); i++) await new Promise<void>((resolve) => { port1.onmessage = () => resolve(); port2.postMessage(0) })
    port1.close()
    return true
  }
  /** How often the page added or removed something, and when it last did, from the moment the engine arrives. */
  private growth = { count: 0, at: real().now() }
  private readonly growing = new MutationObserver(() => { this.growth = { count: this.growth.count + 1, at: real().now() } })
  constructor() { this.growing.observe(document, { subtree: true, childList: true }) }
  /** Resolves once the page has stopped building itself: 30 of its turns in a row changed no element,
   *  and nothing changed one in the last 20 ms either. The turns are what counts on a slow machine,
   *  because they count the page's work and never the clock. A page that never stops gets `most`
   *  milliseconds. */
  async calm(most: number) {
    const clock = real()
    const end = clock.now() + most
    for (let seen = -1; seen !== this.growth.count && clock.now() < end;) {
      seen = this.growth.count
      const grew = () => seen !== this.growth.count
      await this.turns(30, grew)
      const rest = 20 - (clock.now() - this.growth.at)
      if (!grew() && rest > 0) await new Promise((resolve) => clock.setTimeout(resolve, rest))
    }
    this.growing.disconnect()
    return true
  }
  /** Resolves once the page has drawn a frame. A page that isn't drawing gets `most` milliseconds. */
  drawn(most = 50) { return new Promise<boolean>((resolve) => { const clock = real(); clock.requestAnimationFrame(() => clock.setTimeout(() => resolve(true), 0)); clock.setTimeout(() => resolve(false), most) }) }
  landed() {
    const { guard } = this
    guard?.end()
    return guard?.hit ?? true
  }

  // ---- forms

  async fill(steps: Step[], handles: Element[], value: string, options: TargetOptions) {
    const ready = await this.target(steps, handles, { ...options, stable: false, point: false, enabled: true, editable: true })
    if (!('done' in ready)) return ready
    const element = control(one(steps, handles, options.strict)!) as HTMLInputElement
    if (element instanceof HTMLInputElement) {
      const type = element.type.toLowerCase()
      const direct = ['color', 'date', 'time', 'datetime-local', 'month', 'range', 'week']
      if (!direct.includes(type) && !['', 'email', 'number', 'password', 'search', 'tel', 'text', 'url'].includes(type)) return { failed: 'error', log: `Input of type "${type}" cannot be filled` }
      if (type === 'number' && Number.isNaN(Number(value.trim()))) return { failed: 'error', log: 'Cannot type text into input[type=number]' }
      if (direct.includes(type)) {
        const text = value.trim()
        element.focus()
        element.value = text
        if (element.value.toLowerCase() !== text.toLowerCase()) return { failed: 'error', log: 'Malformed value' }
        element.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
        element.dispatchEvent(new Event('change', { bubbles: true }))
        return { done: 'set' }
      }
    }
    this.selectText(element)
    return { done: 'type' }
  }
  selectText(element: HTMLElement) {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) { element.select(); element.focus(); return }
    const range = document.createRange()
    range.selectNodeContents(element)
    const selection = getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    element.focus()
  }
  async selectTextOf(steps: Step[], handles: Element[], options: TargetOptions) {
    const ready = await this.target(steps, handles, { ...options, stable: false, point: false })
    if ('done' in ready) this.selectText(control(one(steps, handles, options.strict)!) as HTMLElement)
    return ready
  }
  async selectOption(steps: Step[], handles: Element[], wanted: { value?: string; label?: string; index?: number; valueOrLabel?: string }[], options: TargetOptions) {
    const ready = await this.target(steps, handles, { ...options, stable: false, point: false, enabled: true })
    if (!('done' in ready)) return ready
    return this.settle(() => until<string[]>(options.timeout, () => {
      const select = control(one(steps, handles, options.strict)!) as HTMLSelectElement
      if (select.nodeName !== 'SELECT') throw new Error('Element is not a <select> element')
      const left = [...wanted]
      const chosen: HTMLOptionElement[] = []
      ;[...select.options].forEach((option, index) => {
        const at = left.findIndex((item) => (item.valueOrLabel === undefined || item.valueOrLabel === option.value || item.valueOrLabel === option.label) && (item.value === undefined || item.value === option.value)
          && (item.label === undefined || item.label === option.label) && (item.index === undefined || item.index === index))
        if (at === -1 || (!select.multiple && chosen.length)) return
        chosen.push(option)
        left.splice(at, 1)
      })
      if (left.length) return { wait: 'did not find some options' }
      if (chosen.some(isDisabled)) return { wait: 'option being selected is not enabled' }
      if (select.multiple) for (const option of select.options) option.selected = false
      for (const option of chosen) option.selected = true
      select.dispatchEvent(new Event('input', { bubbles: true, composed: true }))
      select.dispatchEvent(new Event('change', { bubbles: true }))
      return { done: chosen.map((option) => option.value) }
    }))
  }
  async focus(steps: Step[], handles: Element[], timeout: Limit, clear = false) {
    let moved = false
    const result = await this.settle(() => until(timeout, () => {
      const element = one(steps, handles, true) as HTMLElement | undefined
      if (!element) return { wait: '' }
      // Focusing what is focused would be a no-op, but typing must start in a live document.
      if (!clear && deepActive() !== element) { element.focus(); moved = true }
      return { done: true }
    }))
    if (moved) await revealed()
    return result
  }
  blur(steps: Step[], handles: Element[], timeout: Limit) { return this.settle(() => until(timeout, () => { const element = one(steps, handles, true) as HTMLElement | undefined; if (!element) return { wait: '' }; element.blur(); return { done: true } })) }
  async scroll(steps: Step[], handles: Element[], timeout: Limit) {
    const ready = await this.target(steps, handles, { strict: true, timeout, point: false, enabled: false })
    if ('done' in ready) { const element = one(steps, handles, true); if (element) scrollTo(element, 0) }
    return ready
  }
  dispatch(steps: Step[], handles: Element[], type: string, init: any, timeout: Limit) {
    return this.settle(() => until(timeout, () => {
      const element = one(steps, handles, true)
      if (!element) return { wait: '' }
      const details = { bubbles: true, cancelable: true, composed: true, ...this.parse(init ?? {}, handles) }
      const kind = /^(auxclick|click|dblclick|mouse\w+|contextmenu)$/.test(type) ? MouseEvent : /^key/.test(type) ? KeyboardEvent : /^touch/.test(type) && 'TouchEvent' in window ? TouchEvent : /^(pointer\w+|\w+pointercapture)$/.test(type) ? PointerEvent
        : /^(focus|blur)/.test(type) ? FocusEvent : /^drag|^drop$/.test(type) ? DragEvent : type === 'wheel' ? WheelEvent : /^(input|beforeinput)$/.test(type) ? InputEvent : Event
      element.dispatchEvent(new kind(type, details))
      return { done: true }
    }))
  }

  // ---- expectations

  async expect(steps: Step[], handles: Element[], options: Expectation): Promise<{ done: Reading } | (Failure & { last?: Reading })> {
    let last: Reading | undefined
    let looks = 0
    if (options.kind === 'inViewport') return this.expectInView(steps, handles, options)
    const result = await this.settle(() => until<Reading>(options.timeout, () => {
      looks++
      last = this.check(steps, handles, options)
      return last.pass !== options.isNot ? { done: last } : { wait: '' }
    }))
    // What just changed may not be on screen yet. Whatever the test reads next should be.
    if ('done' in result && looks > 1) await this.drawn()
    return 'done' in result ? result : { ...result, last }
  }
  private async expectInView(steps: Step[], handles: Element[], options: Expectation) {
    const clock = real()
    const end = options.timeout > 0 ? clock.now() + options.timeout : Infinity
    let last: Reading
    try {
      for (;;) {
        const element = one(steps, handles, true)
        if (!element) last = { pass: false, missing: true }
        else {
          const ratio = await inView(element)
          last = { pass: ratio > 0 && ratio > (options.ratio ?? 0) - 1e-9, received: `viewport ratio ${ratio}` }
        }
        if (last.pass !== options.isNot) return { done: last }
        if (clock.now() >= end) return { failed: 'timeout', log: '', last }
        await frame()
      }
    } catch (error) { return { failed: error instanceof Strict ? 'strict' : 'error', log: (error as Error).message } }
  }
  private check(steps: Step[], handles: Element[], options: Expectation): Reading {
    const { kind, expected, isNot } = options
    if (kind === 'count') { const received = query(steps, document, handles).length; return { pass: received === expected, received } }
    if (kind === 'title') return this.matchText(document.title, expected, options)
    const many = Array.isArray(expected) && ['text', 'containText', 'class', 'containClass'].includes(kind)
    if (many) {
      const elements = query(steps, document, handles)
      const received = elements.map((element) => (kind === 'class' || kind === 'containClass' ? element.getAttribute('class') ?? '' : this.elementText(element, options)))
      const matches = (value: string, wanted: any) => (kind === 'containClass' ? hasClasses(value, wanted) : this.matchText(value, wanted, { ...options, kind }).pass)
      if (kind === 'containText') {
        let at = 0
        for (const value of received) if (at < expected.length && matches(value, expected[at])) at++
        return { pass: at === expected.length, received }
      }
      return { pass: received.length === expected.length && received.every((value, index) => matches(value, expected[index])), received }
    }
    const element = one(steps, handles, true)
    if (element) return this.checkElement(element, options)
    // An absent element is hidden and detached. Anything else needs an element to look at.
    if (kind === 'hidden' || kind === 'detached') return { pass: true, received: 'not found' }
    if (kind === 'visible' || kind === 'attached') return { pass: false, missing: true, received: '<element(s) not found>' }
    return { pass: isNot, missing: true, received: '<element(s) not found>' }
  }
  private checkElement(element: Element, options: Expectation): Reading {
    const { kind, expected } = options
    switch (kind) {
      case 'attached': return { pass: true, received: 'attached' }
      case 'detached': return { pass: false, received: 'attached' }
      case 'visible': { const pass = isVisible(element); return { pass, received: pass ? 'visible' : 'hidden' } }
      case 'hidden': { const visible = isVisible(element); return { pass: !visible, received: visible ? 'visible' : 'hidden' } }
      case 'enabled': { const pass = !isDisabled(labelTarget(element)); return { pass, received: pass ? 'enabled' : 'disabled' } }
      case 'disabled': { const pass = isDisabled(labelTarget(element)); return { pass, received: pass ? 'disabled' : 'enabled' } }
      case 'editable': { const pass = this.editable(element); return { pass, received: pass ? 'editable' : 'readonly' } }
      case 'readonly': { const pass = !this.editable(element); return { pass, received: pass ? 'readonly' : 'editable' } }
      case 'checked': case 'unchecked': case 'indeterminate': {
        const state = checkedState(labelTarget(element))
        if (state === undefined) throw new Error('Not a checkbox or radio button')
        return { pass: kind === 'indeterminate' ? state === 'mixed' : state === (kind === 'checked'), received: state === 'mixed' ? 'indeterminate' : state ? 'checked' : 'unchecked' }
      }
      case 'focused': { const pass = deepActive() === element && document.hasFocus(); return { pass, received: pass ? 'focused' : 'inactive' } }
      case 'empty': { const pass = ['INPUT', 'TEXTAREA'].includes(element.nodeName) ? !(element as HTMLInputElement).value : !element.textContent?.trim(); return { pass, received: pass ? 'empty' : 'notEmpty' } }
      case 'text': case 'containText': return this.matchText(this.elementText(element, options), expected, options)
      case 'attribute': { const value = element.getAttribute(options.attribute!); if (value === null) return { pass: false, received: null }; return expected === undefined ? { pass: true, received: value } : this.matchText(value, expected, { ...options, kind: 'exact' }) }
      case 'class': return this.matchText(element.getAttribute('class') ?? '', expected, options)
      case 'containClass': { const received = element.getAttribute('class') ?? ''; return { pass: hasClasses(received, expected), received } }
      case 'id': return this.matchText(element.id, expected, options)
      case 'css': return this.matchText(getComputedStyle(element, options.pseudo ? `::${options.pseudo}` : undefined).getPropertyValue(options.attribute!), expected, { ...options, kind: 'exact' })
      case 'property': { let target: any = element; for (const key of options.attribute!.split('.')) target = target?.[key]; const received = this.pack(target); return { pass: JSON.stringify(received) === JSON.stringify(expected), received } }
      case 'value': { const input = labelTarget(element) as HTMLInputElement; if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(input.nodeName)) throw new Error('Not an input element'); return this.matchText(input.value, expected, { ...options, kind: 'exact' }) }
      case 'values': {
        const select = labelTarget(element) as HTMLSelectElement
        if (select.nodeName !== 'SELECT' || !select.multiple) throw new Error('Not a select element with a multiple attribute')
        const received = [...select.selectedOptions].map((option) => option.value)
        return { pass: received.length === expected.length && received.every((value, index) => this.matchText(value, expected[index], { ...options, kind: 'exact' }).pass), received }
      }
      case 'accessibleName': return this.matchText(nameOf(element), expected, options)
      case 'accessibleDescription': return this.matchText(descriptionOf(element), expected, options)
      case 'accessibleError': return this.matchText(errorOf(element), expected, options)
      case 'role': { const received = roleOf(element) ?? ''; return { pass: received === expected, received } }
      default: throw new Error(`Unknown expectation ${kind}`)
    }
  }
  private elementText(element: Element, { useInnerText }: Expectation) { return useInnerText ? (element as HTMLElement).innerText : textOf(element).full }
  private matchText(received: string, wanted: string | { source: string; flags: string }, { kind, ignoreCase }: Partial<Expectation>): Reading {
    const normalize = kind !== 'exact'
    if (typeof wanted === 'object') {
      const flags = ignoreCase ? `${wanted.flags.replace('i', '')}i` : ignoreCase === false ? wanted.flags.replace('i', '') : wanted.flags
      return { pass: toRegExp({ source: wanted.source, flags }).test(received), received }
    }
    let left = normalize ? squash(received) : received
    let right = normalize ? squash(wanted) : wanted
    if (ignoreCase) { left = left.toLowerCase(); right = right.toLowerCase() }
    return { pass: kind === 'containText' ? left.includes(right) : left === right, received: normalize ? squash(received) : received }
  }

  // ---- reading the page, and motion

  snapshot(options: SnapshotOptions) { return cached(() => snapshot(document.body ?? document.documentElement, options)) }
  refFor(steps: Step[], handles: Element[]) { const element = one(steps, handles, true); return element ? refOf(element) : null }
  storage() { try { return Object.entries({ ...localStorage }).map(([name, value]) => ({ name, value: String(value) })) } catch { return [] } }
  hideCaret(on: boolean, css = '', stopMotion = false) {
    document.getElementById('__bonker_shot')?.remove()
    this.restoreMotion?.()
    this.restoreMotion = undefined
    if (!on) return
    const style = document.createElement('style')
    style.id = '__bonker_shot'
    style.textContent = css
    document.documentElement.append(style)
    if (stopMotion) {
      const paused: Animation[] = []
      for (const animation of document.getAnimations()) {
        // A finite animation jumps to its last frame, as it would look a moment later. A loop has
        // no last frame, so it goes back to its first.
        if (animation.playbackRate && animation.effect && Number.isFinite(animation.effect.getComputedTiming().endTime as number)) { try { animation.finish() } catch { animation.cancel() } }
        else { paused.push(animation); animation.pause(); animation.currentTime = 0 }
      }
      this.restoreMotion = () => { for (const animation of paused) if (animation.playState === 'paused') animation.play() }
    }
  }
  private restoreMotion?: () => void
  /** Jumps every finite animation to its last frame. */
  finishMotion() { let count = 0; for (const animation of document.getAnimations()) if (animation.playState === 'running' && animation.playbackRate && Number.isFinite(animation.effect?.getComputedTiming().endTime as number)) { try { animation.finish(); count++ } catch {} } return count }
  /** The engine draws a fresh frame for a picture by itself, so only fonts are worth a wait. */
  async painted() { await document.fonts?.ready; return true }
  /** The page is still when fonts, images, finite animations and layout have all come to rest. */
  settled(timeout: number) {
    let before = ''
    let since = 0
    const clock = real()
    return this.settle(() => until(timeout, () => {
      const running = document.getAnimations().filter((animation) => animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime as number))
      if (running.length) return { wait: `${running.length} animation(s) still running` }
      if (document.fonts?.status === 'loading') return { wait: 'fonts are loading' }
      const images = [...document.images].filter((image) => !image.complete && image.loading !== 'lazy' && isVisible(image))
      if (images.length) return { wait: `${images.length} image(s) loading` }
      const now = [...document.querySelectorAll('body *')].slice(0, 4000).map((element) => { const rect = element.getBoundingClientRect(); return `${rect.x | 0},${rect.y | 0},${rect.width | 0},${rect.height | 0}` }).join()
      // A smooth scroll hardly moves in its first frames, so two frames alike don't mean it is over.
      if (now !== before) { before = now; since = clock.now(); return { wait: 'layout is moving' } }
      return clock.now() - since >= 100 ? { done: true } : { wait: 'layout is moving' }
    }))
  }
  /** Where the page is scrolled to, in the window or in the one large box that scrolls instead of it. */
  private scroller() {
    const root = document.scrollingElement ?? document.documentElement
    if (root.scrollHeight > root.clientHeight + 1) return root
    let best: Element = root
    for (const element of document.querySelectorAll('body *')) if (element.clientHeight > innerHeight / 2 && element.scrollHeight > Math.max(element.clientHeight + 1, best === root ? 0 : best.scrollHeight) && /auto|scroll/.test(getComputedStyle(element).overflowY)) best = element
    return best
  }
  /** Waits for a scroll that is under way, then says how far down the page is and which heading is on top. */
  async view(from: number | undefined, most = 2000) {
    const clock = real()
    const box = this.scroller()
    const end = clock.now() + most
    for (let last = box.scrollTop, since = clock.now(); box.scrollTop !== from && clock.now() < end;) {
      await new Promise((resolve) => clock.setTimeout(resolve, 16))
      if (box.scrollTop !== last) { last = box.scrollTop; since = clock.now() } else if (clock.now() - since >= 100) break
    }
    const heading = [...document.querySelectorAll('h1,h2,h3,h4,[role=heading]')].find((element) => { const { top, height } = element.getBoundingClientRect(); return height > 0 && top > -height / 2 && top < innerHeight && isVisible(element) })
    return { top: Math.round(box.scrollTop), height: innerHeight, heading: heading && squash(textOf(heading).full).slice(0, 80) }
  }
  track = (steps: Step[], handles: Element[], options: any) => track(() => query(steps, document, handles), options)
  film = filmControl
  /** How a test would name this element: the shortest description that finds it and nothing else. */
  naming(steps: Step[], handles: Element[]) { const element = one(steps, handles, true); return element ? naming(element) : null }
  /** What to say about a locator that finds nothing. */
  nearest(steps: Step[], handles: Element[]) { return { ...nearest(steps, handles), title: document.title, blank: !document.body?.innerText.trim() && !document.querySelector('canvas,img,svg,video,input,iframe') } }
  /** Role and name of each match, for comparing against another tool. */
  audit(steps: Step[], handles: Element[]) { return cached(() => query(steps, document, handles).map((element) => [roleOf(element), nameOf(element), isAriaHidden(element), isVisible(element)])) }
}

const hasClasses = (value: string, wanted: string) => { const classes = new Set(value.split(/\s+/)); return wanted.split(/\s+/).filter(Boolean).every((name) => classes.has(name)) }
const isRendered = (element: Element) => element.isConnected && element.getClientRects().length > 0
function errorOf(element: Element) {
  const invalid = (element.getAttribute('aria-invalid') ?? '').toLowerCase()
  const native = (element as HTMLInputElement).validationMessage
  if (invalid && invalid !== 'false') { const root = element.getRootNode() as Document; return (element.getAttribute('aria-errormessage') ?? '').split(/\s+/).filter(Boolean).map((id) => root.getElementById(id)?.textContent ?? '').join(' ').trim() }
  return native ?? ''
}
export function deepActive() {
  let active = document.activeElement
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
  return active
}
/** Still means the same box on two looks at least most of a frame apart. */
async function still(element: Element, end: number) {
  const look = () => { const { x, y, width, height } = element.getBoundingClientRect(); return `${x},${y},${width},${height}` }
  const clock = real()
  let before = look()
  let at = clock.now()
  for (;;) {
    const now = await frame()
    if (!element.isConnected) return false
    if (now - at < 12) continue
    const after = look()
    if (after === before) return true
    if (clock.now() >= end) return false
    before = after
    at = now
  }
}

export const engine = new Engine()
