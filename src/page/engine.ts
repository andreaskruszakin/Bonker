// Runs inside the page. Every wait happens here, next to the thing being waited for: one message
// comes in, one answer goes back the moment the page is ready, and nothing polls across the pipe.
import {
  cached, checkedState, descriptionOf, isAriaHidden, isDisabled, isReadOnly, isVisible, nameOf, parentOf, roleOf, squash, styleOf, textOf,
  visibleTextNode,
} from './dom.ts'
import { query, refOf, shadowRoots, toRegExp, type Step } from './select.ts'
import { snapshot, type SnapshotOptions } from './snapshot.ts'
import { filmControl, track } from './motion.ts'
import { Values } from './values.ts'
import { named, naming } from './naming.ts'
import { nearest } from './nearest.ts'
import { asIs, placeOf, within, type Place } from './place.ts'
import type { Method, Work } from './work.ts'

type Real = { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout; requestAnimationFrame: typeof requestAnimationFrame; now: () => number }
const work = (window as any).__bonkerWork as Work | undefined
/** Has the browser itself do something with an element. A page can put its own function in the place of the browser's,
 *  such as a `focus` that does nothing, and React does so with `value` on every field, to tell its own changes from a
 *  person's: a date set through it would be no news to React. */
const ask = (element: Element, name: Method, ...args: unknown[]) => {
  const does = work?.own(element, name) ?? (name === 'value' ? Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set : (element as any)[name])
  return does.apply(element, args)
}
const own: Real = {
  setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window), requestAnimationFrame: window.requestAnimationFrame.bind(window), ...work?.native, now: performance.now.bind(performance),
}
/** With JavaScript off a page runs nothing, and our timers and messages stop with it. Frames still call back, so timers count those. */
const scriptless = window.matchMedia?.('(scripting: none)').matches ?? false
if (scriptless) {
  const waiting = new Map<number, { at: number; run: () => void }>()
  let last = 0
  const tick = () => {
    for (const [id, { at, run }] of [...waiting]) if (own.now() >= at && waiting.delete(id)) run()
    if (waiting.size) own.requestAnimationFrame(tick)
  }
  own.setTimeout = ((run: () => void, ms = 0) => { if (waiting.set(++last, { at: own.now() + ms, run }).size === 1) own.requestAnimationFrame(tick); return last }) as unknown as typeof setTimeout
  own.clearTimeout = ((id?: number) => { waiting.delete(id!) }) as typeof clearTimeout
}
/** A page in WebKit that needs longer than a frame to draw one, and draws without a pause, gets no timer and no message
 *  for as long as it does. Its frames still call back, so ours count those too, and stop waiting when three have
 *  gone by. A page's own timer that is merely late has run by then. */
const starves = /^Apple/.test(navigator.vendor)
const patience = 3
if (starves && !scriptless) {
  const { setTimeout, clearTimeout } = own
  const waiting = new Map<ReturnType<typeof setTimeout>, { at: number; run: () => void; late: number }>()
  let watching = false
  const watch = () => {
    for (const [id, timer] of [...waiting]) if (own.now() >= timer.at && ++timer.late > patience && waiting.delete(id)) { clearTimeout(id); timer.run() }
    watching = waiting.size > 0
    if (watching) own.requestAnimationFrame(watch)
  }
  own.setTimeout = ((run: () => void, ms = 0) => {
    const id = setTimeout(() => { waiting.delete(id); run() }, ms)
    waiting.set(id, { at: own.now() + ms, run, late: 0 })
    if (!watching) { watching = true; own.requestAnimationFrame(watch) }
    return id
  }) as unknown as typeof setTimeout
  own.clearTimeout = ((id: ReturnType<typeof setTimeout>) => { waiting.delete(id); clearTimeout(id) }) as typeof clearTimeout
}
/** The page's clock may be faked by the test. Our own waiting always runs on the real one. */
export const real = (): Real => (window as any).__bonkerClock?.real ?? own

/** What an animation can change without moving anything. */
const paint = /^(color|background(Color|Image|Position[XY]?)?|opacity|boxShadow|textShadow|fill|stroke|filter|backdropFilter|visibility|outline(Color)?|caretColor|accentColor|(border|textDecoration|columnRule)(Top|Right|Bottom|Left)?Color)$/
const moving = (animation: Animation) => {
  if (animation.playState !== 'running') return false
  const { effect } = animation
  return !(effect instanceof KeyframeEffect) || effect.getKeyframes().some((frame) => Object.keys(frame).some((name) => !['offset', 'computedOffset', 'easing', 'composite'].includes(name) && !paint.test(name)))
}
const running = ({ playState }: Animation) => playState === 'running'
/** Whether a movement ends where the element then stays. One with more than a beginning and an end may rest on the
 *  way: a message that slides in, waits and slides out again can be a single animation. */
const ends = ({ effect, timeline, playbackRate }: Animation) => timeline === document.timeline && playbackRate > 0 && (effect as KeyframeEffect).getKeyframes().length === 2 && effect!.getTiming().iterations === 1
const frames = 'iframe,frame,object,embed'
/** How many dialogs were open at the last look. Chromium tells the page of a closed one in the next frame. */
let dialogs = 0
/** Whether the page is known to have nothing left to do in the next `ms` milliseconds, so that a wait for it
 *  can be skipped. Not in a frame inside a page, which can be moved from outside, nor under a clock of ours,
 *  which holds the page's timers. */
function quiet(ms: number, matters = moving, scrolling = false) {
  const before = dialogs
  dialogs = document.querySelectorAll('dialog[open]').length
  if (dialogs < before) return false
  if (!work || (window as any).__bonkerClock || window !== window.parent || document.readyState !== 'complete') return false
  return !document.getAnimations().some(matters) && work.over(ms, scrolling)
}
/** The same, with what the page hears of only in a frame, such as a size that changed. */
const done = (ms: number, matters = moving) => (!work?.watching && quiet(ms, matters))
/** Whether a page that has loaded is complete: its scripts have run and left nothing behind that could still add to it. */
const finished = () => done(20) && !work!.posted
/** Starts an observer of ours, which says nothing about what the page watches. */
function watch(start: () => void) {
  const before = work?.watching
  start()
  if (work) work.watching = before!
}

export class PageError extends Error {}
type Failure = { failed: string; log?: string; windows?: number }
const oneLine = (text: string, max = 100) => { const flat = text.replace(/\s+/g, ' ').trim(); return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat }

/** `<button id="go" class="big">Go</button>`, short enough to read in an error. */
const opening = (element: Element) => {
  const attributes = [...element.attributes].filter(({ name }) => name !== 'style').map(({ name, value }) => (value === '' ? name : `${name}="${oneLine(value, 60)}"`)).sort((a, b) => a.length - b.length)
  return oneLine(`${element.localName}${attributes.length ? ` ${attributes.join(' ')}` : ''}`, 200)
}
export function describe(element: Element) {
  const open = opening(element)
  const text = oneLine(element.textContent ?? '', 50)
  return element.childElementCount || text ? `<${open}>${element.childElementCount && !text ? '…' : text}</${element.localName}>` : `<${open}/>`
}

type Check<T> = () => { done: T } | { wait: string }
/** How long a wait may take. With `still`, a wait nobody chose a limit for, it also ends once the page
 *  has done nothing for that long: whatever is missing by then is not on its way. With `sure`, any wait ends
 *  once nothing in the page can change it before its limit and the page has been quiet for that long. */
export type Limit = number | { most: number; still: number; sure: number }
const most = (limit: Limit) => (typeof limit === 'number' ? limit : limit.most)
const less = (limit: Limit, left: number): Limit => (typeof limit === 'number' ? left : { ...limit, most: left })
const arriving = (page = document) => page.readyState !== 'complete' || [page, ...shadowRoots(page)].some((root) => root.querySelector('[aria-busy=true]') || root.getAnimations().some((animation) => animation.playState === 'running'))
/** Hears of every change in the page, inside its web components too. */
class Changes {
  private readonly heard = new WeakSet<ShadowRoot>()
  private readonly observer: MutationObserver
  private readonly every = { subtree: true, childList: true, attributes: true, characterData: true }
  constructor(note: (records: MutationRecord[]) => void) { this.observer = new MutationObserver(note); this.observer.observe(document, this.every) }
  /** Starts on the web components that have come since the last time. True when there were any: nothing
   *  announces them, so nobody knows yet whether they are still. */
  widen(): boolean {
    const found = shadowRoots(document).filter((root) => !this.heard.has(root))
    for (const root of found) { this.heard.add(root); this.observer.observe(root, this.every) }
    return found.length > 0
  }
  end() { this.observer.disconnect() }
}
/** How many frames in a row had time for one turn only, on a page that draws in all of them. */
let crowded = 0
/** Lets the page take `count` turns: each is one message it posts to itself. A framework that renders
 *  in slices posts its next slice the same way, so its slices run in between. A page that spends its whole time drawing,
 *  as a shader does without a graphics card, gives a turn per frame at best, and 20 of those would take a second. */
async function turns(count: number, enough: () => boolean = () => false) {
  if (scriptless) return
  const { port1, port2 } = new MessageChannel()
  let over = false, late = 0, taken = 0, given = () => {}
  const watch = () => {
    if (over) return
    crowded = taken < 2 && work?.drawing() ? crowded + 1 : 0
    taken = 0
    if (starves && ++late > patience) { over = true; given() } else own.requestAnimationFrame(watch)
  }
  own.requestAnimationFrame(watch)
  for (let i = 0; i < count && !over && crowded < 5 && !enough(); i++) await new Promise<void>((resolve) => {
    late = 0
    given = resolve
    port1.onmessage = () => { taken++; resolve() }
    if (work) work.post(port2); else port2.postMessage(0)
  })
  over = true
  port1.close()
}
/** What brings about a change with no script of the page: a picture or a font on its way, something that plays, a page that reloads itself. */
const busy = (page: Document) => arriving(page) || page.fonts?.status === 'loading' || page.querySelector('animate,animateTransform,animateMotion,set,meta[http-equiv=refresh i],marquee') !== null
  || [...page.images].some((image) => !image.complete && image.loading !== 'lazy') || [...page.querySelectorAll<HTMLMediaElement>('video,audio')].some((media) => (!media.paused && !media.ended) || media.networkState === media.NETWORK_LOADING)
type Realm = Window & { __bonkerWork?: Work; __bonkerClock?: unknown }
/** The page and every frame in it, from wherever this runs. A frame of the same site can change the page at any time, and
 *  the page can change the frame, so a wait asks them all. None when one belongs to another site, because nothing
 *  of that can be seen from here. A frame inside a web component isn't in this list, so whoever asked counts them too.
 *  Nor from a frame without an origin of its own: Chromium 161 crashes when a `blob:` frame in a page without an address
 *  looks at the page around it. */
function realms(): Realm[] | undefined {
  if (window !== window.parent && window.origin === 'null') return
  const all: Realm[] = []
  const visit = (at: Realm) => { if (!at.document) throw undefined; all.push(at); for (let i = 0; i < at.length; i++) visit(at[i] as Realm) }
  try { visit(window.top as Realm) } catch { return }
  return all
}
/** Whether a change can be a sign that something is on its way. Pages that shift a theme's colours write to the
 *  style of the root for as long as they are open, and that never brings an element. */
const stirs = (records: MutationRecord[]) => records.some(({ type, attributeName, target }) => type !== 'attributes' || attributeName !== 'style' || (target !== document.documentElement && target !== document.body))
/** When the page last changed, once `Engine.watch` keeps note of it, and when it last did so in a way that counts for `stirs`. */
let changed: number | undefined
let stirred: number | undefined
let changes: Changes | undefined
class Stillness {
  private moved = stirred ?? real().now()
  private readonly changes?: Changes
  private wide = false
  readonly ms: number
  private readonly sure: number
  private readonly from = real().now()
  private count = 0
  constructor(limit: Limit) {
    this.ms = typeof limit === 'number' ? 0 : limit.still
    this.sure = typeof limit === 'number' ? 0 : limit.sure
    if (this.ms || this.sure) this.changes = new Changes((records) => { this.count++; if (stirs(records)) this.moved = real().now() })
  }
  private proof?: { marks: string; done: boolean }
  /** How many windows had their say in the last answer of `settled`. */
  windows = 0
  /**
   * Whether nothing can change the page in the next `left` milliseconds. It has no timer due by then, no frame,
   * request or animation, and no way in from outside. That is asked twice, with everything the page may still
   * have been told in between: two frames, the browser having time to spare and 40 turns. So a slow machine takes
   * longer to be sure. `again` hears when there is something to ask for the second time. The frames of the page are
   * asked the same.
   */
  settled(left: number, again: () => void): boolean {
    const all = this.sure && work ? realms() : undefined
    if (!all || all.some(({ __bonkerWork: work, __bonkerClock: clock, document }) => !work || clock || !work.shut() || !work.over(left) || busy(document)) || this.changes!.widen()) { this.proof = undefined; return false }
    this.windows = all.length
    const marks = `${all.map(({ __bonkerWork: work }) => work!.marks)} ${this.count}`
    if (this.proof?.marks === marks) return this.proof.done && real().now() - this.from >= this.sure
    const proof: { marks: string; done: boolean } = { marks, done: false }
    this.proof = proof
    void (async () => {
      for (let round = 0; round < 2; round++) {
        await new Promise((resolve) => own.requestAnimationFrame(resolve))
        await new Promise<void>((resolve) => work!.spare(resolve))
        await turns(20)
      }
      proof.done = true
      again()
    })()
    return false
  }
  /** A spinner, a moving element or a half-loaded page all mean that something is still coming. */
  over(): boolean {
    if (!this.ms) return false
    // Not in the constructor, because most waits are over at the first look.
    if (!this.wide) { this.wide = true; this.changes!.widen() }
    if (real().now() - this.moved < this.ms) return false
    if (this.changes!.widen()) { this.moved = real().now(); return false }
    const busy = arriving()
    if (busy) this.moved = real().now() - this.ms + 500
    return !busy
  }
  end() { this.changes?.end() }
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
  const several = new Several()
  const attempt = () => cached(() => {
    let result
    try { result = check() } catch (error) { if (several.pass(error)) return; throw error }
    several.error = undefined
    if ('wait' in result) { reason = result.wait; return }
    return result
  })
  const first = attempt()
  if (first) { stillness.end(); return Promise.resolve(first) }
  return new Promise((resolve, reject) => {
    let timer = 0 as any
    let queued = false
    let ended = false
    let pause = 16
    const events = ['transitionend', 'transitionstart', 'animationend', 'animationstart', 'focusin', 'focusout', 'input', 'change', 'scroll', 'load', 'toggle', 'resize']
    const finish = (settle: () => void) => {
      ended = true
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
      const give = (failure: Failure) => finish(() => (several.error ? reject(several.error) : resolve(failure)))
      if (left <= 0) return give({ failed: 'timeout', log: reason })
      if (stillness.over()) return give({ failed: 'still', log: reason })
      if (stillness.settled(left, wake)) return give({ failed: 'idle', log: reason, windows: stillness.windows })
      clock.clearTimeout(timer)
      timer = clock.setTimeout(run, Math.min(pause, left))
      pause = Math.min(pause * 1.5, 100)
    }
    // Many mutations in one task cause one check, after the page has finished its own work.
    const wake = () => { if (!queued && !ended) { queued = true; clock.clearTimeout(timer); timer = clock.setTimeout(run, 0) } }
    const observer = new MutationObserver(wake)
    observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
    for (const host of document.querySelectorAll('*')) if (host.shadowRoot) observer.observe(host.shadowRoot, { subtree: true, childList: true, attributes: true, characterData: true })
    for (const name of events) window.addEventListener(name, wake, true)
    timer = clock.setTimeout(run, 8)
  })
}
/** The next drawn frame. An iframe that is scrolled away is not drawn at all, so there a timer steps in. */
const frame = () => new Promise<number>((resolve) => {
  const clock = real()
  const done = () => resolve(clock.now())
  clock.requestAnimationFrame(done)
  if (window !== window.parent) clock.setTimeout(done, 100)
})

class Strict extends Error {}
/** A page that puts one element in the place of another can have both for a frame or two. Bonker looks in every
 *  frame, so it sees that, and a tool that looks a few times a second mostly doesn't. Several elements where a test
 *  means one are a mistake once the page has done nothing for 100 ms, or when they are still there after a second. */
class Several {
  error?: Error
  private since = 0
  /** Since when every look has found the page with nothing to do. It hears in a later frame that a fade is over. */
  private rested?: number
  /** Whether what went wrong may be over at the next look. */
  pass(error: unknown): boolean {
    if (!(error instanceof Strict)) return false
    const now = real().now()
    if (!this.error) { this.since = now; this.rested = undefined }
    this.error = error
    this.rested = quiet(1000, running) ? this.rested ?? now : undefined
    return now - this.since < 1000 && (this.rested === undefined || now - this.rested < 100)
  }
}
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
  const what = layer === hit ? `${describe(hit)} intercepts pointer events` : `${describe(hit)} from ${describe(layer)} subtree intercepts pointer events`
  // Nothing lies on top in these two cases. The click goes through the target, and what gets it is not to blame.
  const inert = target.closest('[inert]')
  if (inert) return `${what}, because ${inert === target ? 'the element' : `<${opening(inert)}>`} is inert`
  if (getComputedStyle(target).pointerEvents !== 'none') return what
  let source = target
  for (let above = parentOf(source); above && getComputedStyle(above).pointerEvents === 'none'; above = parentOf(above)) source = above
  return `${what}, because ${source === target ? 'the element' : `<${opening(source)}>`} has pointer-events: none`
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
  ask(element, 'scrollIntoView', { block: 'nearest', inline: 'nearest', behavior: 'instant' })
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
/** An element with `display: contents` has no box, and what a person sees of it is what it holds: the first element
 *  in it that has one, or its words. */
function held(element: Element): Element | Range | undefined {
  for (const child of element.childNodes) {
    if (child.nodeType === 3 && visibleTextNode(child)) { const words = document.createRange(); words.selectNodeContents(child); return words }
    if (!(child instanceof Element)) continue
    const found = styleOf(child).display === 'contents' ? held(child) : child.getClientRects().length ? child : undefined
    if (found) return found
  }
  return undefined
}
/** Nothing scrolls to words by itself, so every box around them that doesn't show them is moved. */
function scrollToWords(words: Range) {
  for (let box = words.startContainer.parentElement as Element | undefined; box; box = parentOf(box)) {
    const page = box === document.scrollingElement
    if (!page && getComputedStyle(box).overflowY === 'visible') continue
    const { x, y, width, height } = words.getBoundingClientRect()
    const frame = page ? new DOMRect(0, 0, innerWidth, innerHeight) : box.getBoundingClientRect()
    if (y >= frame.top && y + height <= frame.bottom && x >= frame.left && x + width <= frame.right) continue
    box.scrollBy({ left: x + width / 2 - (frame.x + frame.width / 2), top: y + height / 2 - (frame.y + frame.height / 2), behavior: 'instant' })
  }
}
function scrollTo(element: Element, attempt: number) {
  const scrollers: HTMLElement[] = []
  for (let node: Element | undefined = element; node; node = parentOf(node)) if (getComputedStyle(node).scrollBehavior === 'smooth') scrollers.push(node as HTMLElement)
  const before = scrollers.map((node) => node.style.scrollBehavior)
  for (const node of scrollers) node.style.scrollBehavior = 'auto'
  const blocks = ['end', 'center', 'start'] as const
  if (attempt % 4 === 0) { if ('scrollIntoViewIfNeeded' in element) ask(element, 'scrollIntoViewIfNeeded', true); else centreIfNeeded(element) }
  else ask(element, 'scrollIntoView', { block: blocks[(attempt + 2) % 3 as 0 | 1 | 2], inline: blocks[(attempt + 2) % 3 as 0 | 1 | 2], behavior: 'instant' })
  scrollers.forEach((node, index) => { node.style.scrollBehavior = before[index]! })
}
/** The same, and the page counts as busy until it has heard of the scroll, if there was one. */
function bring(element: Element, attempt: number) {
  if (styleOf(element).display === 'contents') {
    const inside = held(element)
    if (inside instanceof Range) return work ? work.scroll(() => { scrollToWords(inside); return true }) : scrollToWords(inside)
    element = inside ?? element
  }
  if (!work) return scrollTo(element, attempt)
  work.scroll(() => {
    const { x, y } = element.getBoundingClientRect()
    scrollTo(element, attempt)
    const now = element.getBoundingClientRect()
    return now.x !== x || now.y !== y
  })
}

const inView = (element: Element) => new Promise<number>((resolve) => {
  const observer = new IntersectionObserver((entries) => { observer.disconnect(); resolve(entries[0]!.intersectionRatio) })
  watch(() => observer.observe(element))
  real().requestAnimationFrame(() => {})
})

/** WebKit scrolls to what was focused from a timer of its own. One of ours, set after it, fires once that scroll has landed. */
const revealed = () => new Promise<void>((resolve) => { real().setTimeout(resolve, 0) })

export type TargetOptions = {
  strict: boolean; timeout: Limit; force?: boolean; position?: { x: number; y: number }; visible?: boolean; stable?: boolean; enabled?: boolean; editable?: boolean; point?: boolean; hitTest?: boolean; guard?: 'mouse' | 'tap' | 'hover'; scroll?: 'auto' | 'none'
  /** Take a transition that is carrying the element to its end, instead of watching it get there. */
  arrive?: boolean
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

class Engine extends Values {
  private guard?: { hit?: true | string; end: () => void }

  /** Runs the caller's function on the element in one trip when it is there. When it isn't, nobody waits here:
   *  a page that is replaced during the wait couldn't tell whether the function had run. */
  evaluateOn(steps: Step[], fn: any, arg: any, handles: any[], count: number) {
    let element: Element | undefined
    // Several elements count as none here, because `waitFor` knows whether to wait for them or to say so.
    try { element = cached(() => one(steps, handles.slice(count), true)) } catch (error) { return error instanceof Strict ? { failed: 'absent' } : { failed: 'error', log: error instanceof Error ? error.message : String(error) } }
    return element ? this.packed(() => fn(element, this.parse(arg, handles))) : { failed: 'absent' }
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
  /** How the top page draws this frame's content, as far up as this frame may look. */
  framePlace(): { place: Place; partial: boolean } {
    let place = asIs
    let current: Window = window
    try {
      while (current !== current.parent) {
        const holder = current.frameElement
        if (!holder) return { place, partial: true }
        place = within(placeOf(holder), place)
        current = current.parent
      }
    } catch { return { place, partial: true } }
    return { place, partial: false }
  }
  placeOf(holder: Element) { return placeOf(holder) }

  /**
   * Gets an element ready to be acted on: there, visible, enabled, still, scrolled into view and
   * not covered. Returns the point to press, and leaves a guard that proves the press landed.
   */
  async target(steps: Step[], handles: Element[], options: TargetOptions): Promise<{ done: { x: number; y: number; text: string; own?: boolean } } | Failure> {
    this.guard?.end()
    const clock = real()
    const end = most(options.timeout) > 0 ? clock.now() + most(options.timeout) : Infinity
    const stillness = new Stillness(options.timeout)
    const over = () => (clock.now() >= end ? 'timeout' : stillness.over() ? 'still' : stillness.settled(end - clock.now(), () => {}) ? 'idle' : undefined)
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
        if (!('done' in ready)) return { failed: ready.failed, log: [log, ready.log].filter(Boolean).join('\n'), windows: ready.windows }
        const element = ready.done!
        if (options.stable !== false && !options.force && !this.atRest() && !(await this.resting(element)) && !(await still(element, end, options.arrive ? () => this.arrive(element) : undefined))) { log = 'element is not stable'; const late = over(); if (!late) continue; return { failed: late, log, windows: stillness.windows } }
        if (options.point === false) return { done: { x: 0, y: 0, text: describe(element) } }
        if (options.scroll !== 'none') bring(element, options.force ? 0 : attempt)
        const point = clickablePoint(element, options.position)
        if (typeof point === 'string') {
          log = point
          const late = over()
          if (options.force || late) return { failed: options.force ? 'error' : late!, log: options.force ? 'Element is outside of the viewport' : log, windows: stillness.windows }
          await frame()
          continue
        }
        if (options.hitTest !== false && !options.force) {
          const hit = hits(element, deepest(point.x, point.y))
          if (hit !== true) {
            log = hit
            const late = over()
            if (late) return { failed: late, log, windows: stillness.windows }
            await new Promise((resolve) => clock.setTimeout(resolve, attempt < 2 ? 16 : 60))
            continue
          }
          if (options.guard) this.protect(element, options.guard)
        }
        // A press on a box around a frame can go into the frame, so what counts is what lies under the point.
        return { done: { ...point, text: describe(element), own: options.hitTest !== false && !options.force && !deepest(point.x, point.y)?.matches(frames) } }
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
    dialogs = document.querySelectorAll('dialog[open]').length
  }
  /** Whether the page has nothing left to do that could move something. The answer that has just put an element
   *  there counts as dealt with a few turns later, which is sooner than the two frames of looking at it. */
  private async resting(element: Element) {
    for (let round = 0; round < 4 && !quiet(20); round++) { if (!work || document.getAnimations().some(moving)) return false; await this.turns(20) }
    if (!quiet(20)) return false
    if (!work!.watching) return true
    // It hears that something has another size only in its next frame, and may move the element because of that.
    const before = placed(element)
    await frame()
    await this.turns(20)
    return element.isConnected && placed(element) === before && quiet(20)
  }
  /** Takes an element that is on its way in to where it is going. The page hears that the movement is over, as it
   *  would a moment later. Left alone is whatever may go with more than the movement: a page that has set a timer
   *  or a request which comes before its end, one that draws frames by itself, and a movement that could stop on the way.
   *  A scroll doesn't count, because what slides in changes how far the box around it can scroll. */
  private async arrive(element: Element) {
    const carriers = new Set<Element>()
    for (let at: Element | null = element; at; at = at.assignedSlot ?? at.parentElement ?? (at.getRootNode() as ShadowRoot).host ?? null) carriers.add(at)
    let left = 0
    const under = document.getAnimations().filter((animation) => {
      const { effect } = animation
      if (!moving(animation) || !(effect instanceof KeyframeEffect) || effect.pseudoElement || !carriers.has(effect.target!)) return false
      const { progress, endTime } = effect.getComputedTiming()
      if (progress === null) return false
      left = Math.max(left, ends(animation) ? (Number(endTime) - Number(animation.currentTime)) / animation.playbackRate : Infinity)
      return true
    })
    if (!under.length || left > 1000 || !quiet(left + 100, () => false, true)) return false
    for (const animation of under) animation.finish()
    // The browser says so in the next frame, and then the page may do something about it.
    await frame()
    await this.turns(20)
    return true
  }
  async turns(count: number, enough?: () => boolean) { await turns(count, enough); return true }
  /** The same for a page that has just arrived. One that has set nothing for later is done as it is, unless a `fresh`
   *  script has come that may not have run yet. */
  async built(count: number, fresh: boolean) { if (fresh || !finished()) await turns(count); return true }
  /** How often the page added or removed something, and when it last did, from the moment the engine arrives. */
  private growth = { count: 0, at: real().now() }
  private readonly growing = new MutationObserver(() => { this.growth = { count: this.growth.count + 1, at: real().now() } })
  constructor() { super(); this.growing.observe(document, { subtree: true, childList: true }) }
  /** Resolves once the page has stopped building itself: 30 of its turns in a row changed no element,
   *  and nothing changed one in the last 20 ms either. The turns are what counts on a slow machine,
   *  because they count the page's work and never the clock. The 20 ms are for what the page has set for
   *  later, so a page that has set nothing doesn't wait them. A page that never stops gets `most`
   *  milliseconds. Time in which it was frozen is given back, up to `limit` in all: a new page in WebKit
   *  on a Mac can stop for over a second and then carry on building. Behind a `fresh` script nothing is skipped. */
  async calm(most: number, limit: number, fresh: boolean) {
    if (!fresh && finished()) { this.growing.disconnect(); return true }
    const clock = real()
    const last = clock.now() + limit
    let end = clock.now() + most
    for (let seen = -1; seen !== this.growth.count && clock.now() < end;) {
      const from = clock.now()
      seen = this.growth.count
      const grew = () => seen !== this.growth.count
      await this.turns(30, grew)
      if (!fresh && !grew() && quiet(20)) break
      // Asked for even when the 20 ms are over. Timers run in the order they are due, so one the page set
      // earlier and a slow machine is late with still runs before this one.
      if (!grew()) await new Promise((resolve) => clock.setTimeout(resolve, Math.max(0, 20 - (clock.now() - (fresh ? from : this.growth.at)))))
      // One round takes about 20 ms. What is far over that is the page standing still.
      end = Math.min(last, end + Math.max(0, clock.now() - from - 100))
    }
    this.growing.disconnect()
    return true
  }
  /** Waits a frame when the focus is on nothing, or on something hidden that is about to pass it on. */
  async focusLanded(most: number) {
    const at = document.activeElement
    if (!at || at === document.body || at === document.documentElement || at.getAttribute('aria-hidden') === 'true' || !isVisible(at)) await this.drawn(most)
    return true
  }
  /** Resolves once the page has drawn a frame after the last input and done the work that frame set off,
   *  such as a list that draws more rows when it scrolls. A timer that is about to run belongs to the answer too. */
  async answered(most: number) {
    const { typed } = this
    if (typed) {
      await this.turns(20)
      const idle = !typed.stirred() && done(20)
      typed.end()
      if (idle) return true
    }
    const { now, setTimeout } = real()
    const end = now() + 50
    do {
      await this.inFrame(() => {}, most)
      await this.turns(20)
      // A busy browser can take long to find time for the page's idle work. Ours stands behind it in the same line.
      if (work?.idling()) await Promise.race([new Promise<void>((resolve) => work!.spare(resolve)), new Promise((resolve) => setTimeout(resolve, most))])
    } while ((work?.idling() || work?.due(20)) && now() < end)
    return true
  }
  /** Text went into a field, and from here on this knows whether the page did anything about it. A frame
   *  is worth waiting for only then. */
  private listen(field: Element) {
    if (this.typed) return
    let moved = false
    const note = (records: MutationRecord[]) => { moved ||= records.some(({ type, target }) => type !== 'attributes' || target !== field) }
    const observer = new MutationObserver(note)
    observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
    this.typed = { stirred: () => { note(observer.takeRecords()); return moved }, end: () => { observer.disconnect(); this.typed = undefined } }
  }
  private typed?: { stirred: () => boolean; end: () => void }
  /** What has just appeared is on the screen, and the page has done what it does once it is. */
  async appeared(most: number) {
    await this.turns(20)
    return done(0) || this.drawn(most)
  }
  /** Resolves once the page has drawn a frame. A page that isn't drawing gets `most` milliseconds. */
  drawn(most = 50) { return new Promise<boolean>((resolve) => { const clock = real(); clock.requestAnimationFrame(() => clock.setTimeout(() => resolve(true), 0)); clock.setTimeout(() => resolve(false), most) }) }
  /** Whether the page let a long wait pass without a frame, as one that nobody can see does. True until it draws again. */
  private undrawn = false
  /** Runs `look` in the next frame, or after `most` milliseconds without one: after everything the page does
   *  in it, and before it is painted. Painting can take a busy machine 200 ms, and an animation goes on meanwhile. The size of the root is observed
   *  because a browser reports sizes last, once every animation callback of the frame has run. A page that
   *  has nothing to do in that frame is looked at right away. */
  async inFrame<T>(look: () => T, most: number, own = true): Promise<T> {
    this.typed?.end()
    let begun!: () => void
    const looking = new Promise<void>((resolve) => { begun = resolve })
    this.looks.add(looking)
    const clock = real()
    // The page is known to hear something in that frame, so a late one is worth its wait. Not while something
    // moves: a slow machine would then look at the end of the animation instead of its start.
    const always = most > 50
    const closed = document.querySelectorAll('dialog[open]').length < dialogs
    const sure = (closed || work?.framed()) && !document.getAnimations().some(running)
    if (sure) most = Math.max(most, this.undrawn ? 200 : 2000)
    // Asked for before the turns below, or the look would just miss this frame and wait for the one after.
    const frame = new Promise<void>((resolve) => {
      const late = clock.setTimeout(() => { this.undrawn ||= !!sure; resolve() }, most)
      clock.requestAnimationFrame(() => {
        this.undrawn = false
        const last = new ResizeObserver(() => { last.disconnect(); clock.clearTimeout(late); resolve() })
        if (document.documentElement) watch(() => last.observe(document.documentElement))
        clock.setTimeout(resolve, 0)
      })
    })
    // What the input set off in slices comes first: a list that React filters a little at a time, say. An idle
    // page takes these turns in well under a millisecond. The limit is for a page that never rests: a starved
    // machine needs 300 ms for work that takes 40 on a quiet one.
    const late = clock.now() + 500
    await this.turns(20, () => clock.now() > late)
    if (always || !done(16, own ? moving : running)) await frame
    this.looks.delete(looking)
    begun()
    return look()
  }
  /** The looks that still wait for their frame. */
  private readonly looks = new Set<Promise<void>>()
  /** Every look that was asked for before this has begun. */
  async looked() { await Promise.all(this.looks); return true }
  /** Waits until this document is on the screen and the browser draws it at a steady pace, two frames
   *  in a row within 40 ms. No person could press sooner, and a short animation that such a press starts is
   *  over before anyone has seen a frame of it. Null when a press into a frame would still have to wait. */
  async shown(most: number, early: boolean, own: boolean) {
    const clock = real()
    const painted = () => performance.getEntriesByType('paint').length > 0
    // Only a press into a frame gets lost before that. None of 1,800 did in a page without one, in any engine, and
    // none of 1,500 clicks and keys that were meant for the page around a frame. Those are `own`.
    const framed = document.querySelector(frames)
    if ((early || painted()) && (own || !framed) && quiet(0)) return framed ? null : false
    const waited = !painted()
    const next = () => new Promise<void>((resolve) => { clock.requestAnimationFrame(() => resolve()); clock.setTimeout(resolve, Math.max(0, end - clock.now())) })
    const end = clock.now() + most
    await next()
    for (let steady = 0, frames = 1, last = clock.now(), before = 0; (steady < 2 || (!painted() && frames < 3)) && clock.now() < end; frames++) {
      await next()
      const now = clock.now()
      const took = now - last
      // A page whose own drawing takes longer than that is steady when every frame takes as long as the last.
      steady = took < 40 || (work?.drawing() && took < 150 && Math.abs(took - before) < 10) ? steady + 1 : 0
      before = took
      last = now
    }
    return waited
  }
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
        ask(element, 'focus')
        ask(element, 'value', text)
        if (element.value.toLowerCase() !== text.toLowerCase()) return { failed: 'error', log: 'Malformed value' }
        ask(element, 'dispatchEvent', new Event('input', { bubbles: true, composed: true }))
        ask(element, 'dispatchEvent', new Event('change', { bubbles: true }))
        return { done: 'set' }
      }
    }
    this.selectText(element)
    this.listen(element)
    return { done: 'type' }
  }
  selectText(element: HTMLElement) {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) { ask(element, 'select'); ask(element, 'focus'); return }
    const range = document.createRange()
    range.selectNodeContents(element)
    const selection = getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    ask(element, 'focus')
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
      if (left.length) return { wait: `did not find some options, only ${[...select.options].slice(0, 20).map(({ label }) => JSON.stringify(label)).join(', ') || 'an empty list'}` }
      if (chosen.some(isDisabled)) return { wait: 'option being selected is not enabled' }
      if (select.multiple) for (const option of select.options) option.selected = false
      for (const option of chosen) option.selected = true
      ask(select, 'dispatchEvent', new Event('input', { bubbles: true, composed: true }))
      ask(select, 'dispatchEvent', new Event('change', { bubbles: true }))
      return { done: chosen.map((option) => option.value) }
    }))
  }
  async focus(steps: Step[], handles: Element[], timeout: Limit, clear = false) {
    let moved = false
    const result = await this.settle(() => until(timeout, () => {
      const element = one(steps, handles, true) as HTMLElement | undefined
      if (!element) return { wait: '' }
      // Focusing what is focused would be a no-op, but typing must start in a live document.
      if (!clear && deepActive() !== element) { ask(element, 'focus'); moved = true }
      this.listen(element)
      return { done: true }
    }))
    if (moved) await revealed()
    return result
  }
  blur(steps: Step[], handles: Element[], timeout: Limit) { return this.settle(() => until(timeout, () => { const element = one(steps, handles, true) as HTMLElement | undefined; if (!element) return { wait: '' }; ask(element, 'blur'); return { done: true } })) }
  async scroll(steps: Step[], handles: Element[], timeout: Limit) {
    const ready = await this.target(steps, handles, { strict: true, timeout, point: false, enabled: false })
    if ('done' in ready) { const element = one(steps, handles, true); if (element) bring(element, 0) }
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

  async expect(steps: Step[], handles: Element[], options: Expectation): Promise<{ done: Reading; waited?: boolean } | (Failure & { last?: Reading })> {
    let last: Reading | undefined
    let looks = 0
    if (options.kind === 'inViewport') return this.expectInView(steps, handles, options)
    const result = await this.settle(() => until<Reading>(options.timeout, () => {
      looks++
      last = this.check(steps, handles, options)
      return last.pass !== options.isNot ? { done: last } : { wait: '' }
    }))
    return 'done' in result ? { ...result, waited: looks > 1 } : { ...result, last }
  }
  private async expectInView(steps: Step[], handles: Element[], options: Expectation) {
    const clock = real()
    const end = options.timeout > 0 ? clock.now() + options.timeout : Infinity
    const several = new Several()
    let last: Reading
    try {
      for (;;) {
        let element: Element | undefined
        try { element = one(steps, handles, true); several.error = undefined } catch (error) {
          if (clock.now() >= end || !several.pass(error)) throw error
          await frame()
          continue
        }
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
  /**
   * Gets the page ready for a picture, and puts it back. A rule for every element would hide the caret too, but
   * taking it away again makes Chromium draw parts of the page anew, and a curve comes out a shade different. So the
   * first picture of a still page didn't match the second. Only what can hold a caret is touched.
   */
  dress(on: boolean, css = '', caret = false, stopMotion = false) {
    for (const undo of this.undress.splice(0)) undo()
    if (!on) return
    const roots: (Document | ShadowRoot)[] = [document]
    for (const root of roots) for (const element of root.querySelectorAll('*')) if (element.shadowRoot) roots.push(element.shadowRoot)
    for (const root of roots) {
      if (css) {
        const style = document.createElement('style')
        style.textContent = css
        ;(root === document ? document.documentElement : root).append(style)
        this.undress.push(() => style.remove())
      }
      if (caret) for (const field of root.querySelectorAll<HTMLElement>('input,textarea,[contenteditable]')) {
        const bare = !field.hasAttribute('style')
        const [value, priority] = [field.style.getPropertyValue('caret-color'), field.style.getPropertyPriority('caret-color')]
        field.style.setProperty('caret-color', 'transparent', 'important')
        this.undress.push(() => { field.style.setProperty('caret-color', value, priority); if (bare && !field.style.length) field.removeAttribute('style') })
      }
    }
    if (stopMotion) {
      const paused: Animation[] = []
      for (const animation of document.getAnimations()) {
        // A finite animation jumps to its last frame, as it would look a moment later. A loop has
        // no last frame, so it goes back to its first.
        if (animation.playbackRate && animation.effect && Number.isFinite(animation.effect.getComputedTiming().endTime as number)) { try { animation.finish() } catch { animation.cancel() } }
        else { paused.push(animation); animation.pause(); animation.currentTime = 0 }
      }
      this.undress.push(() => { for (const animation of paused) if (animation.playState === 'paused') animation.play() })
    }
  }
  private undress: (() => void)[] = []
  /** Jumps every finite animation to its last frame. */
  finishMotion() { let count = 0; for (const animation of document.getAnimations()) if (animation.playState === 'running' && animation.playbackRate && Number.isFinite(animation.effect?.getComputedTiming().endTime as number)) { try { animation.finish(); count++ } catch {} } return count }
  /** The engine draws a fresh frame for a picture by itself, so only fonts are worth a wait. */
  async painted() { await document.fonts?.ready; return true }
  /** Keeps note of when the page last changed or scrolled, so that a picture asked for a while later doesn't
   *  have to watch a page that has been still all along. For a session that stays open between commands. */
  watch() {
    if (changes) { if (changes.widen()) changed = stirred = real().now(); return }
    const clock = real()
    const note = () => { changed = stirred = clock.now() }
    note()
    changes = new Changes((records) => { if (stirs(records)) note(); else changed = clock.now() })
    changes.widen()
    for (const event of ['load', 'scroll', 'transitionend', 'animationend']) document.addEventListener(event, note, { capture: true, passive: true })
    addEventListener('resize', note)
    document.fonts?.addEventListener('loadingdone', note)
  }
  /** Nothing has changed for `ms` milliseconds and nothing is about to, as far as `watch` can tell. */
  atRest(ms = 100) { return this.restingSince(changed, ms) }
  /** The same for something that isn't there: nothing is on its way. */
  idle(ms: number) { return this.restingSince(stirred, ms) }
  private restingSince(last: number | undefined, ms: number) {
    // A page that has asked for its next frame may move in it, and a slow machine can take long to draw one.
    if (last === undefined || real().now() - last < (work?.framed() ? Math.max(ms, 1000) : ms)) return false
    if (changes!.widen()) { changed = stirred = real().now(); return false }
    return !arriving() && !work?.scrolling()
  }
  /** The page is still when fonts, images, finite animations and layout have all come to rest. */
  settled(timeout: number) {
    let before = ''
    let since = 0
    const clock = real()
    // Time alone doesn't show that the page stands still: a slow machine can go 100 ms without drawing a frame.
    let frames = 0
    let from = 0
    let over = false
    const count = () => { frames++; if (!over) clock.requestAnimationFrame(count) }
    clock.requestAnimationFrame(count)
    return this.settle(() => until(timeout, () => {
      const running = document.getAnimations().filter((animation) => animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime as number))
      if (running.length) return { wait: `${running.length} animation(s) still running` }
      if (document.fonts?.status === 'loading') return { wait: 'fonts are loading' }
      const images = [...document.images].filter((image) => !image.complete && image.loading !== 'lazy' && isVisible(image))
      if (images.length) return { wait: `${images.length} image(s) loading` }
      const now = [...document.querySelectorAll('body *')].slice(0, 4000).map((element) => { const rect = element.getBoundingClientRect(); return `${rect.x | 0},${rect.y | 0},${rect.width | 0},${rect.height | 0}` }).join()
      // A smooth scroll hardly moves in its first frames, so two frames alike don't mean it is over.
      if (now !== before) { since = before ? clock.now() : changed ?? clock.now(); from = frames; before = now; return { wait: 'layout is moving' } }
      const still = clock.now() - Math.max(since, changed ?? 0)
      return still >= 100 && (!work?.framed() || frames - from >= 4 || still >= 1000) ? { done: true } : { wait: 'layout is moving' }
    })).finally(() => { over = true })
  }
  /** Where the page is scrolled to, in the window or in the one large box that scrolls instead of it. */
  private scroller() {
    const root = document.scrollingElement ?? document.documentElement
    if (root.scrollHeight > root.clientHeight + 1) return root
    let best: Element = root
    for (const element of document.querySelectorAll('body *')) if (element.clientHeight > innerHeight / 2 && element.scrollHeight > Math.max(element.clientHeight + 1, best === root ? 0 : best.scrollHeight) && /auto|scroll/.test(getComputedStyle(element).overflowY)) best = element
    return best
  }
  /** What keeps a person from using the page, or a large part of it. An outline lists the controls all the same. */
  private blocked(): string | undefined {
    const open = [...document.querySelectorAll('dialog:modal')].at(-1)
    if (open) return `only the ${nameOf(open) ? `dialog "${nameOf(open)}"` : 'open dialog'} can be used now, not the page behind it`
    const inert = [...document.querySelectorAll('[inert]')].find((element) => isVisible(element) && element.querySelector('a[href],button,input,select,textarea,[tabindex]'))
    return inert && `nothing in <${opening(inert)}> can be used now, because it is inert`
  }
  /** Waits for a scroll that is under way, then says how far down the page is and which heading is on
   *  top. `jumped` is for a click on a link to a place on this page. A smooth scroll there starts on a
   *  later frame, and a busy machine can pause it half-way, so while the place is still far away the
   *  scroll gets half a second to go on. A page that nobody has looked at yet, and that is at its top,
   *  isn't scrolling. */
  async view(from: number | undefined, jumped = false, most = 2000) {
    const clock = real()
    const box = this.scroller()
    const place = jumped && document.querySelector(':target')
    const away = () => place && Math.abs(place.getBoundingClientRect().top) > innerHeight / 2
    if (away()) for (const start = clock.now(); box.scrollTop === from && clock.now() - start < 500;) await new Promise((resolve) => clock.setTimeout(resolve, 16))
    const end = clock.now() + most
    for (let last = box.scrollTop, since = changed ?? clock.now(); box.scrollTop !== (from ?? 0) && clock.now() < end;) {
      await new Promise((resolve) => clock.setTimeout(resolve, 16))
      if (box.scrollTop !== last) { last = box.scrollTop; since = clock.now() } else if (clock.now() - since >= (away() ? 500 : 100)) break
    }
    const heading = [...document.querySelectorAll('h1,h2,h3,h4,[role=heading]')].find((element) => { const { top, height } = element.getBoundingClientRect(); return height > 0 && top > -height / 2 && top < innerHeight && isVisible(element) })
    return { top: Math.round(box.scrollTop), height: innerHeight, heading: heading && squash(textOf(heading).full).slice(0, 80), blocked: this.blocked() }
  }
  track = (steps: Step[], handles: Element[], options: any) => track(() => query(steps, document, handles), options)
  film = filmControl
  /** How a test would name this element: the shortest description that finds it and nothing else. */
  naming(steps: Step[], handles: Element[]) { return this.named(steps, handles)?.[0] ?? null }
  named(steps: Step[], handles: Element[]) { const element = one(steps, handles, true); return element ? named(element) : null }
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
const placed = (element: Element) => { const { x, y, width, height } = element.getBoundingClientRect(); return `${x},${y},${width},${height}` }
/** Still means the same box on two looks, with a frame of the page between them and whatever its timers owed it in 12 ms.
 *  A slow machine draws several frames before it gets to a timer, and a box that a timer moves stands still in all of
 *  them. Timers run in the order they are due, so one of ours is behind the page's. `arrive` may take the element to where it is going. */
async function still(element: Element, end: number, arrive?: () => Promise<boolean>) {
  const look = () => placed(element)
  const clock = real()
  const time = () => document.timeline.currentTime
  const began = clock.now()
  let before = look()
  let drawn = time()
  let moved = -Infinity
  let again = true
  for (;;) {
    // Asked again on every frame: a page that is busy as the element sets off may have finished before it gets there.
    if (await arrive?.()) { before = look(); drawn = time() }
    await Promise.all([frame(), new Promise((resolve) => clock.setTimeout(resolve, 12))])
    // That is the start of the frame. The page hears of a new size at its end, and moves things a turn or two later.
    if (work?.watching !== false) await turns(20)
    if (!element.isConnected) return false
    const after = look()
    const now = clock.now()
    // A machine that falls behind can draw two frames with the same time on them, and in those a movement stands still.
    // So does one that the browser hasn't started yet. It does that a frame or more after the element is there, and
    // never in a frame inside the page that isn't drawn, so that is waited for a second at most.
    const same = after === before && document.getAnimations().some((animation) => moving(animation) && (time() === drawn || (animation.pending && now - began < 1000)))
    drawn = time()
    if (same && now < end) continue
    // A box that scrolls can pause between two steps, and says when it has arrived.
    if (after === before && !work?.scrolling(element)) {
      // With a timer set for the next moment it may be between two steps. That is worth one more look, and more of
      // them for something that has just moved.
      if (!work?.due(20)) return true
      if (now - moved > 250) { if (!again) return true; again = false }
    }
    if (now >= end) return false
    if (after !== before) moved = now
    before = after
  }
}

export const engine = new Engine()
