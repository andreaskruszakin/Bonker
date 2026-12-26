// Finds elements. A locator arrives as a list of steps; each step narrows or descends from the
// matches of the one before it.
import {
  cached, carriers, checkedState, descriptionOf, expandedState, isAriaHidden, isDisabled, isVisible, labelsOf, levelOf, nameOf, parentOf, pressedState, roleOf, selectedState, skipText, squash, textOf, type Name,
} from './dom.ts'
import { literalOf, mayBeNamed, needleOf } from './rule-out.ts'

export type TextMatch = { text: string; exact?: boolean } | { source: string; flags: string }
export type RoleQuery = {
  name?: TextMatch; description?: TextMatch; checked?: boolean | 'mixed'; pressed?: boolean | 'mixed'; disabled?: boolean; expanded?: boolean; selected?: boolean; level?: number; includeHidden?: boolean
}
export type Step =
  | { css: string } | { xpath: string } | { text: TextMatch; own?: boolean } | { label: TextMatch } | { attribute: string; value: TextMatch } | { role: string; query: RoleQuery }
  | { nth: number } | { hasText: TextMatch } | { hasNotText: TextMatch } | { has: Step[] } | { hasNot: Step[] } | { visible: boolean } | { and: Step[] } | { or: Step[] } | { ref: string } | { handle: number } | { custom: string; body: string }
  /** A whole locator looked up apart inside each match, so its `nth` counts within one parent. */
  | { inside: Step[] }

type Root = Document | Element | ShadowRoot

export const toRegExp = (match: { source: string; flags: string }) => new RegExp(match.source, match.flags.replace(/[gy]/g, ''))
/** Matching used by getByText, getByLabel and hasText: substring and case-blind unless exact. */
export function textMatcher(match: TextMatch, own = false): (name: Name) => boolean {
  if ('source' in match) { const pattern = toRegExp(match); return (name) => pattern.test(name.full) }
  const wanted = squash(match.text)
  if (match.exact) return own ? (name) => (!wanted && !name.immediate.length) || name.immediate.some((part) => squash(part) === wanted) : (name) => name.normalized === wanted
  const lower = wanted.toLowerCase()
  return (name) => name.normalized.toLowerCase().includes(lower)
}
const valueMatcher = (match: TextMatch): ((value: string) => boolean) => {
  if ('source' in match) { const pattern = toRegExp(match); return (value) => pattern.test(value) }
  const lower = match.text.toLowerCase()
  return match.exact ? (value) => value === match.text : (value) => value.toLowerCase().includes(lower)
}
const nameMatcher = (match: TextMatch): ((value: string) => boolean) => {
  if ('source' in match) return valueMatcher(match)
  const wanted = squash(match.text)
  return match.exact ? (value) => value === wanted : (value) => value.toLowerCase().includes(wanted.toLowerCase())
}

/** Every open shadow root under a node, outermost first. */
export function shadowRoots(root: Root): ShadowRoot[] {
  const found: ShadowRoot[] = []
  const scan = (node: Root) => {
    if ((node as Element).shadowRoot) { found.push((node as Element).shadowRoot!); scan((node as Element).shadowRoot!) }
    for (const element of node.querySelectorAll('*')) if (element.shadowRoot) { found.push(element.shadowRoot); scan(element.shadowRoot) }
  }
  scan(root)
  return found
}
function all(root: Root, selector: string, shadows = shadowRoots(root)): Element[] {
  const found = [...root.querySelectorAll(selector)]
  if (!shadows.length) return found
  for (const shadow of shadows) found.push(...shadow.querySelectorAll(selector))
  return inOrder(found)
}
function inOrder(elements: Element[]) {
  if (elements.length < 2) return elements
  const path = (element: Element) => { const nodes: Node[] = []; for (let node: Node | null = element; node; node = node.parentNode ?? (node as ShadowRoot).host ?? null) nodes.unshift(node); return nodes }
  const paths = new Map(elements.map((element) => [element, path(element)]))
  return [...paths.keys()].sort((a, b) => {
    const left = paths.get(a)!
    const right = paths.get(b)!
    let i = 0
    while (i < left.length && i < right.length && left[i] === right[i]) i++
    if (i === left.length) return -1
    if (i === right.length) return 1
    if (left[i]!.nodeType === 11) return -1
    if (right[i]!.nodeType === 11) return 1
    return left[i]!.compareDocumentPosition(right[i]!) & 4 ? -1 : 1
  })
}

// ---- css, with the extra pseudo-classes tests rely on

type Extra = { name: string; body: string }
type Compound = { css: string; extras: Extra[]; scope: boolean; joint: ' ' | '>' | '+' | '~' }
const layouts = ['near', 'left-of', 'right-of', 'above', 'below']
const extraNames = [...layouts, 'has-text', 'text-is', 'text-matches', 'text', 'visible', 'nth-match', 'light']
const usesExtras = /:(?:near|left-of|right-of|above|below|has-text|text-is|text-matches|text|visible|nth-match|light)\b/

/** Reads to the matching bracket or quote, so commas and spaces inside them stay put. */
function skip(css: string, start: number): number {
  const open = css[start]!
  if (open === '\\') return start + 2
  if (open === '"' || open === "'") {
    let i = start + 1
    while (i < css.length && css[i] !== open) i += css[i] === '\\' ? 2 : 1
    return i + 1
  }
  const close = open === '(' ? ')' : ']'
  let i = start + 1
  while (i < css.length && css[i] !== close) i = /[("'[\\]/.test(css[i]!) ? skip(css, i) : i + 1
  return i + 1
}
export function splitTop(css: string, separator: string): string[] {
  const parts: string[] = []
  let from = 0
  for (let i = 0; i < css.length;) {
    if (/[("'[\\]/.test(css[i]!)) { i = skip(css, i); continue }
    if (css[i] === separator) { parts.push(css.slice(from, i)); from = i + 1 }
    i++
  }
  parts.push(css.slice(from))
  return parts.map((part) => part.trim())
}
function parseCompound(text: string, joint: Compound['joint']): Compound {
  const out: Compound = { css: '', extras: [], scope: false, joint }
  for (let i = 0; i < text.length;) {
    if (text[i] === ':' && text[i + 1] !== ':') {
      const name = /^:([\w-]+)/.exec(text.slice(i))?.[1] ?? ''
      const after = i + 1 + name.length
      const end = text[after] === '(' ? skip(text, after) : after
      const body = text.slice(after + 1, Math.max(after + 1, end - 1))
      if (extraNames.includes(name)) out.extras.push({ name, body })
      else if (name === 'scope') out.scope = true
      else if (['is', 'not', 'has', 'where'].includes(name) && usesExtras.test(body)) out.extras.push({ name, body })
      else out.css += text.slice(i, end)
      i = end
    } else if (/[("'[\\]/.test(text[i]!)) { const end = skip(text, i); out.css += text.slice(i, end); i = end } else out.css += text[i++]
  }
  out.css ||= '*'
  return out
}
const parsed = new Map<string, Compound[][]>()
function parseCss(css: string): Compound[][] {
  let known = parsed.get(css)
  if (known) return known
  known = splitTop(css, ',').map((selector) => {
    const compounds: Compound[] = []
    let from = 0
    let joint: Compound['joint'] = ' '
    const push = (end: number) => { const text = selector.slice(from, end).trim(); if (text) compounds.push(parseCompound(text, joint)) }
    for (let i = 0; i < selector.length;) {
      if (/[("'[\\]/.test(selector[i]!)) { i = skip(selector, i); continue }
      const match = /^(\s*[>+~]\s*|\s+)/.exec(selector.slice(i))
      if (match) { push(i); joint = (match[0].trim() || ' ') as Compound['joint']; i += match[0].length; from = i } else i++
    }
    push(selector.length)
    return compounds
  })
  parsed.set(css, known)
  return known
}
const unquote = (text: string) => { const trimmed = text.trim(); return /^(["']).*\1$/s.test(trimmed) ? trimmed.slice(1, -1).replace(/\\(.)/g, '$1') : trimmed }

/** How far `box` lies from `other` in the asked direction, or nothing when it lies elsewhere. */
function apart(name: string, box: DOMRect, other: DOMRect, limit?: number): number | undefined {
  const gaps: Record<string, number> = { 'right-of': box.left - other.right, 'left-of': other.left - box.right, above: other.top - box.bottom, below: box.top - other.bottom }
  if (name === 'near') { const total = Object.values(gaps).reduce((sum, gap) => sum + Math.max(gap, 0), 0); return total > (limit ?? 50) ? undefined : total }
  const gap = gaps[name]!
  if (gap < 0 || (limit !== undefined && gap > limit)) return
  // An element that sits level with the other one beats one that is as close but off to the side.
  return gap + (name.endsWith('-of') ? Math.max(other.bottom - box.bottom, 0) + Math.max(box.top - other.top, 0) : Math.max(box.left - other.left, 0) + Math.max(other.right - box.right, 0))
}
/** What the running query knows about distance: the closest matches come first. */
let nearby: { score: Map<Element, number>; anchors: Map<string, { found: Element[]; limit?: number }> } | undefined
function placed(element: Element, name: string, body: string, base: Root) {
  let anchor = nearby!.anchors.get(body)
  if (!anchor) {
    const parts = splitTop(body, ',')
    const limit = parts.length > 1 && /^[\d.]+$/.test(parts.at(-1)!) ? Number(parts.pop()) : undefined
    if (!parts[0]) throw new Error(`"${name}" engine expects a selector list and optional maximum distance in pixels`)
    nearby!.anchors.set(body, (anchor = { found: queryCss(base, parts.join(', ')), limit }))
  }
  const box = element.getBoundingClientRect()
  const scores = anchor.found.filter((other) => other !== element).map((other) => apart(name, box, other.getBoundingClientRect(), anchor.limit)).filter((score) => score !== undefined)
  if (!scores.length) return false
  nearby!.score.set(element, Math.min(...scores))
  return true
}

function matchesCompound(element: Element, { css, extras, scope }: Compound, base: Root): boolean {
  if (scope && element !== (base.nodeType === 9 ? (base as Document).documentElement : base)) return false
  if (css !== '*' && !element.matches(css)) return false
  return extras.every(({ name, body }) => {
    if (layouts.includes(name)) return placed(element, name, body, base)
    switch (name) {
      case 'visible': return isVisible(element)
      case 'has-text': return !skipText(element) && textMatcher({ text: unquote(body) })(textOf(element))
      case 'text': return smallest(element, textMatcher({ text: unquote(body) }))
      case 'text-is': return smallest(element, textMatcher({ text: unquote(body), exact: true }, true))
      case 'text-matches': { const [source, flags] = splitTop(body, ',').map(unquote); return smallest(element, textMatcher({ source: source!, flags: flags ?? '' })) }
      case 'light': return element.matches(body) && element.getRootNode() === base.getRootNode()
      case 'nth-match': { const [selector, index] = [body.slice(0, body.lastIndexOf(',')), body.slice(body.lastIndexOf(',') + 1)]; return queryCss(base, selector)[Number(index) - 1] === element }
      case 'has': return queryCss(element, body).length > 0
      case 'not': return !parseCss(body).some((compounds) => matchesComplex(element, compounds, base))
      default: return parseCss(body).some((compounds) => matchesComplex(element, compounds, base))
    }
  })
}
function matchesComplex(element: Element, compounds: Compound[], base: Root, index = compounds.length - 1): boolean {
  const compound = compounds[index]!
  if (!matchesCompound(element, compound, base)) return false
  if (index === 0) return true
  const up = (node: Element) => (node === base ? undefined : parentOf(node))
  if (compound.joint === '>') { const parent = up(element); return Boolean(parent && matchesComplex(parent, compounds, base, index - 1)) }
  if (compound.joint === ' ') { for (let parent = up(element); parent; parent = up(parent)) if (matchesComplex(parent, compounds, base, index - 1)) return true; return false }
  if (element === base) return false
  if (compound.joint === '+') { const before = element.previousElementSibling; return Boolean(before && matchesComplex(before, compounds, base, index - 1)) }
  for (let before = element.previousElementSibling; before; before = before.previousElementSibling) if (matchesComplex(before, compounds, base, index - 1)) return true
  return false
}
/** `> span` means a child of the element we search in, which CSS only allows with `:scope` in front. */
const anchored = (css: string) => (/(^|,)\s*[>+~]/.test(css) ? splitTop(css, ',').map((part) => part.replace(/^([>+~])/, ':scope $1')).join(', ') : css)
export function queryCss(root: Root, given: string): Element[] {
  const css = anchored(given)
  const shadows = shadowRoots(root)
  const plain = !usesExtras.test(css)
  if (plain && !shadows.length) {
    const found = [...root.querySelectorAll(css)]
    // Natively an ancestor in the selector may sit outside the element we search in. Here it may not.
    if (root.nodeType === 9 || !/[\s>+~]/.test(css.trim())) return found
    const selectors = parseCss(css)
    return selectors.every((compounds) => compounds.length === 1) ? found : found.filter((element) => selectors.some((compounds) => matchesComplex(element, compounds, root)))
  }
  const selectors = parseCss(css)
  const found = new Set<Element>()
  for (const compounds of selectors) {
    const outer = nearby
    const mine = (nearby = { score: new Map(), anchors: new Map() })
    try {
      const matches = all(root, compounds.at(-1)!.css, shadows).filter((element) => matchesComplex(element, compounds, root))
      if (mine.score.size) matches.sort((a, b) => (mine.score.get(a) ?? Infinity) - (mine.score.get(b) ?? Infinity) || 0)
      for (const element of matches) found.add(element)
    } finally { nearby = outer }
  }
  return selectors.length > 1 ? inOrder([...found]) : [...found]
}

/** True when the element matches and no child does, so getByText returns the innermost one. */
function smallest(element: Element, matches: (name: Name) => boolean) {
  if (skipText(element) || !matches(textOf(element))) return false
  for (const child of element.children) if (matches(textOf(child))) return false
  return !(element.shadowRoot && matches(textOf(element.shadowRoot)))
}

/** The innermost elements that contain a text. Text that isn't in an element isn't in anything inside it either,
 *  so only the branches that have it are walked. The browser's own `textContent` says so far quicker than
 *  `textOf`, which is asked once the innermost ones are found. */
function containing(root: Root, text: string): Element[] {
  const lower = text.toLowerCase()
  const has = (element: Element) => textOf(element).normalized.toLowerCase().includes(lower)
  const words = lower.split(' ')
  // What `textContent` has and `textOf` leaves out can stand between two halves of a word, and buttons made of an
  // input say something it lacks.
  const odd = new Set<Node>()
  for (const element of root.querySelectorAll('script,style,noscript,input')) for (let node: Node | null = element; node && !odd.has(node); node = node.parentNode) odd.add(node)
  const may = (element: Element) => {
    if (odd.has(element)) return true
    const raw = element.textContent!.toLowerCase()
    return words.every((word) => raw.includes(word)) || /[\u200b\u00ad]/.test(raw)
  }
  const found: Element[] = []
  const walk = (element: Element) => {
    if (skipText(element) || !may(element)) return false
    let deeper = false
    for (const child of element.children) deeper = walk(child) || deeper
    if (deeper) return true
    if (!has(element)) return false
    found.push(element)
    return true
  }
  for (const element of root.nodeType === 1 ? [root as Element] : root.children) walk(element)
  return found
}

function queryXPath(root: Root, xpath: string): Element[] {
  const document = root.nodeType === 9 ? (root as Document) : root.ownerDocument!
  const relative = xpath.startsWith('/') && root.nodeType !== 9 ? `.${xpath}` : xpath
  const result = document.evaluate(relative, root, null, 7, null)
  const found: Element[] = []
  for (let i = 0; i < result.snapshotLength; i++) { const node = result.snapshotItem(i); if (node?.nodeType === 1) found.push(node as Element) }
  return found
}

function byRole(root: Root, role: string, query: RoleQuery): Element[] {
  const name = query.name && nameMatcher(query.name)
  const needle = query.name && ('source' in query.name ? literalOf(query.name) : needleOf(query.name.text, !query.name.exact))
  const description = query.description && nameMatcher(query.description)
  return all(root, carriers(role) ?? '*').filter((element) => {
    if (roleOf(element) !== role) return false
    if (query.selected !== undefined && selectedState(element) !== query.selected) return false
    if (query.checked !== undefined && (checkedState(element) ?? false) !== query.checked) return false
    if (query.pressed !== undefined && pressedState(element) !== query.pressed) return false
    if (query.expanded !== undefined && expandedState(element) !== query.expanded) return false
    if (query.level !== undefined && levelOf(element) !== query.level) return false
    if (query.disabled !== undefined && isDisabled(element) !== query.disabled) return false
    if (needle && !mayBeNamed(element, needle)) return false
    if (!query.includeHidden && isAriaHidden(element)) return false
    if (name && !name(squash(nameOf(element, query.includeHidden)))) return false
    return !description || description(squash(descriptionOf(element, query.includeHidden)))
  })
}

const refs = new Map<string, WeakRef<Element>>()
const refIds = new WeakMap<Element, string>()
let lastRef = 0
/** A short handle an agent can use to point back at an element it has read about. */
export function refOf(element: Element) {
  let ref = refIds.get(element)
  if (!ref) { ref = `e${++lastRef}`; refIds.set(element, ref); refs.set(ref, new WeakRef(element)) }
  return ref
}

type CustomEngine = { query?(root: Root, body: string): Element | null | undefined; queryAll(root: Root, body: string): Iterable<Element> }
/** Engines a test registered, by name. They are put here before the page asks for anything. */
export const customEngines: Record<string, CustomEngine> = {}
function byCustom(root: Root, name: string, body: string) {
  const engine = customEngines[name]
  if (!engine) throw new Error(`The page was open before the selector engine "${name}" was registered. Register it before creating the page.`)
  return [...engine.queryAll(root, body)]
}

export const query = (steps: Step[], base: Root = document, handles: Element[] = []): Element[] => cached(() => resolve(steps, base, handles))
function resolve(steps: Step[], base: Root, handles: Element[]): Element[] {
  let matches: Element[] | undefined
  const roots = (): Root[] => matches ?? [base]
  const descend = (find: (root: Root) => Element[]) => {
    const from = roots()
    if (from.length === 1) { matches = find(from[0]!); return }
    const found = new Set<Element>()
    for (const root of from) for (const element of find(root)) found.add(element)
    matches = from.length > 1 ? inOrder([...found]) : []
  }
  for (const step of steps) {
    if ('css' in step) descend((root) => queryCss(root, step.css))
    else if ('role' in step) descend((root) => byRole(root, step.role, step.query))
    else if ('text' in step) { const { text } = step; const matcher = textMatcher(text, step.own); const loose = 'text' in text && !text.exact && squash(text.text); descend((root) => { if (loose && !shadowRoots(root).length) return containing(root, loose); const found = all(root, '*').filter((element) => smallest(element, matcher)); if (root.nodeType === 1 && smallest(root as Element, matcher)) found.unshift(root as Element); return found }) }
    else if ('label' in step) { const matcher = textMatcher(step.label); descend((root) => all(root, '*').filter((element) => labelsOf(element).some(matcher))) }
    else if ('attribute' in step) { const matcher = valueMatcher(step.value); descend((root) => all(root, `[${step.attribute}]`).filter((element) => matcher(element.getAttribute(step.attribute)!))) }
    else if ('xpath' in step) descend((root) => queryXPath(root, step.xpath))
    else if ('inside' in step) descend((root) => query(step.inside, root, handles))
    else if ('custom' in step) descend((root) => byCustom(root, step.custom, step.body))
    else if ('ref' in step) { const element = refs.get(step.ref)?.deref(); matches = element?.isConnected ? [element] : [] }
    else if ('handle' in step) matches = [handles[step.handle]!]
    else if ('nth' in step) { const list: Element[] = matches ?? []; const picked = step.nth < 0 ? list[list.length + step.nth] : list[step.nth]; matches = picked ? [picked] : [] }
    else if ('hasText' in step) { const matcher = textMatcher(step.hasText); matches = (matches ?? []).filter((element) => matcher(textOf(element))) }
    else if ('hasNotText' in step) { const matcher = textMatcher(step.hasNotText); matches = (matches ?? []).filter((element) => !matcher(textOf(element))) }
    else if ('has' in step) matches = (matches ?? []).filter((element) => query(step.has, element, handles).length > 0)
    else if ('hasNot' in step) matches = (matches ?? []).filter((element) => !query(step.hasNot, element, handles).length)
    else if ('visible' in step) matches = (matches ?? []).filter((element) => isVisible(element) === step.visible)
    else if ('and' in step) { const other = new Set(query(step.and, base, handles)); matches = (matches ?? []).filter((element) => other.has(element)) }
    else if ('or' in step) matches = inOrder([...new Set([...(matches ?? []), ...query(step.or, base, handles)])])
  }
  return matches ?? []
}
