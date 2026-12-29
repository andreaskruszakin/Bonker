// What a person and a screen reader get from an element: is it there, what is it, what is it
// called. Names follow the W3C accessible name computation, roles follow HTML-AAM.

export type Name = { full: string; readonly normalized: string; immediate: string[] }

export const parentOf = (node: Node): Element | undefined => {
  const parent = node.parentNode
  if (!parent) return
  if (parent.nodeType === 11) return (parent as ShadowRoot).host ?? undefined
  return parent.nodeType === 1 ? (parent as Element) : undefined
}
export const tag = (element: Element) => (element instanceof HTMLFormElement ? 'FORM' : element.tagName.toUpperCase())
export const squash = (text: string) => text.replace(/[\u200b\u00ad]/g, '').trim().replace(/\s+/g, ' ')

// One check reads the same styles and names many times. The cache lives for one synchronous pass.
let styles = new Map<Element, CSSStyleDeclaration>()
let hidden = new Map<Element, boolean>()
let silent = new Map<Element, boolean>()
let texts = new Map<Node, Name>()
let roles = new Map<Element, string | null>()
let around = new Map<Element, { '::before'?: string; '::after'?: string }>()
let styled: { by?: Set<Element> } | undefined
let labelled: Map<Element, HTMLLabelElement[]> | undefined
let depth = 0
export function cached<T>(work: () => T): T {
  if (depth++ === 0) { styles = new Map(); hidden = new Map(); silent = new Map(); texts = new Map(); roles = new Map(); around = new Map(); styled = labelled = undefined }
  try { return work() } finally { depth-- }
}
export const styleOf = (element: Element) => {
  if (!depth) return getComputedStyle(element)
  let style = styles.get(element)
  if (!style) {
    const view = element.ownerDocument.defaultView
    styles.set(element, (style = view && view !== window ? view.getComputedStyle(element) : getComputedStyle(element)))
  }
  return style
}

export const visibleTextNode = (node: Node) => {
  const range = node.ownerDocument!.createRange()
  range.selectNode(node)
  const rect = range.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0
}
const isWebKit = !('chrome' in window) && /AppleWebKit/.test(navigator.userAgent) && !/Chrome|HeadlessChrome/.test(navigator.userAgent)
function styleVisible(element: Element, style: CSSStyleDeclaration) {
  if (!isWebKit) { if (!element.checkVisibility()) return false } else {
    const details = element.closest('details,summary')
    if (details !== element && details?.nodeName === 'DETAILS' && !(details as HTMLDetailsElement).open) return false
  }
  return style.visibility === 'visible'
}
export function isVisible(element: Element): boolean {
  if (!element.isConnected) return false
  const style = styleOf(element)
  if (style.display === 'contents') {
    for (let child = element.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 1 && isVisible(child as Element)) return true
      if (child.nodeType === 3 && visibleTextNode(child)) return true
    }
    return false
  }
  if (!styleVisible(element, style)) return false
  const rect = element.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0
}

// ---- text

const skipsText = (node: Node) => {
  const name = node.nodeName
  return name === 'SCRIPT' || name === 'NOSCRIPT' || name === 'STYLE' || Boolean(node.ownerDocument?.head?.contains(node))
}
export function textOf(root: Element | ShadowRoot): Name {
  const known = depth ? texts.get(root) : undefined
  if (known) return known
  let normalized: string | undefined
  // Worked out when somebody asks: most elements are passed over because of what is around them.
  const value: Name = { full: '', get normalized() { return (normalized ??= squash(this.full)) }, immediate: [] }
  if (!skipsText(root)) {
    if (root instanceof HTMLInputElement && (root.type === 'submit' || root.type === 'button')) {
      value.full = root.value
      value.immediate.push(root.value)
    } else {
      let run = ''
      for (let child = root.firstChild; child; child = child.nextSibling) {
        if (child.nodeType === 3) { value.full += child.nodeValue; run += child.nodeValue }
        else if (child.nodeType !== 8) {
          if (run) value.immediate.push(run)
          run = ''
          if (child.nodeType === 1) value.full += textOf(child as Element).full
        }
      }
      if (run) value.immediate.push(run)
      if ((root as Element).shadowRoot) value.full += textOf((root as Element).shadowRoot!).full
    }
  }
  if (depth) texts.set(root, value)
  return value
}
export const skipText = skipsText

// ---- hidden from assistive tech

const ignored = (element: Element) => /^(STYLE|SCRIPT|NOSCRIPT|TEMPLATE)$/.test(element.nodeName)
export function isAriaHidden(element: Element): boolean {
  if (ignored(element)) return true
  const style = styleOf(element)
  const slot = element.nodeName === 'SLOT'
  if (style.display === 'contents' && !slot) {
    for (let child = element.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 1 && !isAriaHidden(child as Element)) return false
      if (child.nodeType === 3 && visibleTextNode(child)) return false
    }
    return true
  }
  const option = element.nodeName === 'OPTION' && element.closest('select')
  if (!option && !slot && !styleVisible(element, style)) return true
  // What is drawn has nothing around it that isn't, so only what the page says to a screen reader is left.
  if (!isWebKit && !option && !slot && element.getRootNode() === document) return silenced(element)
  return hiddenByTree(element)
}
function silenced(element: Element): boolean {
  let known = depth ? silent.get(element) : undefined
  if (known === undefined) {
    const { parentElement } = element
    known = element.getAttribute('aria-hidden') === 'true' || Boolean(parentElement && ((parentElement.shadowRoot && !element.assignedSlot) || silenced(parentElement)))
    if (depth) silent.set(element, known)
  }
  return known
}
function hiddenByTree(element: Element): boolean {
  let known = hidden.get(element)
  if (known === undefined || !depth) {
    known = false
    if (element.parentElement?.shadowRoot && !element.assignedSlot) known = true
    if (!known) known = styleOf(element).display === 'none' || element.getAttribute('aria-hidden') === 'true'
    if (!known) { const parent = parentOf(element); if (parent) known = hiddenByTree(parent) }
    if (depth) hidden.set(element, known)
  }
  return known
}

// ---- roles

const validRoles = new Set(('alert alertdialog application article banner blockquote button caption cell checkbox code columnheader combobox complementary contentinfo definition deletion dialog directory document emphasis feed figure form generic grid gridcell group heading img insertion link list listbox listitem log main mark marquee math meter menu menubar menuitem menuitemcheckbox menuitemradio navigation none note option paragraph presentation progressbar radio radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status strong subscript superscript switch tab table tablist tabpanel term textbox time timer toolbar tooltip tree treegrid treeitem').split(' '))
const landmarkBlocker = 'article:not([role]),aside:not([role]),main:not([role]),nav:not([role]),section:not([role]),[role=article],[role=complementary],[role=main],[role=navigation],[role=region]'
const named = (element: Element) => element.hasAttribute('aria-label') || element.hasAttribute('aria-labelledby')
const landmark = (role: string) => (element: Element) => (element.closest(landmarkBlocker) ? null : role)
const inputRoles: Record<string, string> = { button: 'button', checkbox: 'checkbox', image: 'button', number: 'spinbutton', radio: 'radio', range: 'slider', reset: 'button', submit: 'button', file: 'button' }
type Rule = string | ((element: any) => string | null)
const native: Record<string, Rule> = {
  A: (e) => (e.hasAttribute('href') ? 'link' : null), AREA: (e) => (e.hasAttribute('href') ? 'link' : null), ARTICLE: 'article', ASIDE: 'complementary', BLOCKQUOTE: 'blockquote', BUTTON: 'button',
  CAPTION: 'caption', CODE: 'code', DATALIST: 'listbox', DD: 'definition', DEL: 'deletion', DETAILS: 'group', DFN: 'term', DIALOG: 'dialog', DT: 'term', EM: 'emphasis', FIELDSET: 'group', FIGURE: 'figure',
  FOOTER: landmark('contentinfo'), HEADER: landmark('banner'), FORM: (e) => (named(e) ? 'form' : null), H1: 'heading', H2: 'heading', H3: 'heading', H4: 'heading', H5: 'heading', H6: 'heading', HR: 'separator', HTML: 'document',
  IMG: (e) => (e.getAttribute('alt') === '' && !e.getAttribute('title') && !globalAria(e) && !hasTabIndex(e) ? 'presentation' : 'img'),
  INPUT: (e: HTMLInputElement) => {
    const type = e.type.toLowerCase()
    const id = e.getAttribute('list')
    const list = id ? (e.getRootNode() as Document).getElementById?.(id) : null
    const combo = list?.nodeName === 'DATALIST'
    if (type === 'search') return combo ? 'combobox' : 'searchbox'
    if (['email', 'tel', 'text', 'url', ''].includes(type)) return combo ? 'combobox' : 'textbox'
    return type === 'hidden' ? null : inputRoles[type] ?? 'textbox'
  },
  INS: 'insertion', LI: 'listitem', MAIN: 'main', MARK: 'mark', MATH: 'math', MENU: 'list', METER: 'meter', NAV: 'navigation', OL: 'list', OPTGROUP: 'group', OPTION: 'option', OUTPUT: 'status', P: 'paragraph', PROGRESS: 'progressbar',
  SEARCH: 'search', SECTION: (e) => (named(e) ? 'region' : null), SELECT: (e: HTMLSelectElement) => (e.hasAttribute('multiple') || e.size > 1 ? 'listbox' : 'combobox'), STRONG: 'strong', SUB: 'subscript', SUP: 'superscript', SVG: 'img', TABLE: 'table', TBODY: 'rowgroup',
  TD: (e) => (inGrid(e) ? 'gridcell' : 'cell'), TEXTAREA: 'textbox', TFOOT: 'rowgroup',
  TH: (e) => {
    const scope = e.getAttribute('scope')
    if (scope === 'col' || scope === 'colgroup') return 'columnheader'
    if (scope === 'row' || scope === 'rowgroup') return 'rowheader'
    const next = e.nextElementSibling as Element | null
    const before = e.previousElementSibling as Element | null
    const isData = (cell: Element | null) => cell?.nodeName === 'TD' && Boolean(cell.textContent?.trim() || cell.children.length)
    if (!next && !before) return e.parentElement?.nodeName === 'TR' && (e.closest('table')?.rows.length ?? 2) <= 1 ? null : 'columnheader'
    if (next?.nodeName === 'TH' && before?.nodeName === 'TH') return 'columnheader'
    return isData(next) || isData(before) ? 'rowheader' : 'columnheader'
  },
  THEAD: 'rowgroup', TIME: 'time', TR: 'row', UL: 'list',
}
/** The roles that the rules above choose from. */
const varied: Record<string, string[]> = {
  A: ['link'], AREA: ['link'], FOOTER: ['contentinfo'], HEADER: ['banner'], FORM: ['form'], IMG: ['img'], INPUT: ['button', 'checkbox', 'spinbutton', 'radio', 'slider', 'combobox', 'searchbox', 'textbox'],
  SECTION: ['region'], SELECT: ['listbox', 'combobox'], TD: ['gridcell', 'cell'], TH: ['columnheader', 'rowheader'],
}
const inGrid = (cell: Element) => { const table = cell.closest('table'); const role = table ? explicitRole(table) : ''; return role === 'grid' || role === 'treegrid' }
const passesPresentation: Record<string, string[]> = {
  DD: ['DL', 'DIV'], DIV: ['DL'], DT: ['DL', 'DIV'], LI: ['OL', 'UL'], TBODY: ['TABLE'], TD: ['TR'], TFOOT: ['TABLE'], TH: ['TR'], THEAD: ['TABLE'], TR: ['THEAD', 'TBODY', 'TFOOT', 'TABLE'],
}
const globals = ['atomic', 'busy', 'controls', 'current', 'describedby', 'details', 'dropeffect', 'flowto', 'grabbed', 'hidden', 'keyshortcuts', 'live', 'owns', 'relevant', 'roledescription']
const globalAria = (element: Element) => globals.some((name) => element.hasAttribute(`aria-${name}`)) || element.hasAttribute('aria-label') || element.hasAttribute('aria-labelledby')
const hasTabIndex = (element: Element) => !Number.isNaN(Number(String(element.getAttribute('tabindex')))) && element.hasAttribute('tabindex')
export function isFocusable(element: Element) {
  if (isNativelyDisabled(element)) return false
  const name = tag(element)
  if (['BUTTON', 'DETAILS', 'SELECT', 'TEXTAREA'].includes(name)) return true
  if (name === 'A' || name === 'AREA') return element.hasAttribute('href') || hasTabIndex(element)
  if (name === 'INPUT') return !(element as HTMLInputElement).hidden && (element as HTMLInputElement).type !== 'hidden'
  return hasTabIndex(element)
}
const isPresentational = (role: string | null) => role === 'none' || role === 'presentation'
const conflicted = (element: Element) => globalAria(element) || isFocusable(element)
const explicitRole = (element: Element) => (element.getAttribute('role') ?? '').split(' ').map((role) => role.trim()).find((role) => validRoles.has(role)) ?? null
function implicitRole(element: Element): string | null {
  const rule = native[tag(element)]
  const role = typeof rule === 'function' ? rule(element) : rule ?? null
  if (!role) return null
  let current: Element = element
  for (;;) {
    const parent = parentOf(current)
    if (!parent || !passesPresentation[tag(current)]?.includes(tag(parent))) return role
    const explicit = explicitRole(parent)
    if (isPresentational(explicit) && !conflicted(parent)) return explicit
    current = parent
  }
}
/** Every element that can have this role, as a selector, or nothing when it could be any. */
export function carriers(role: string) {
  const tags = byTag[role]
  return tags && ['[role]', ...tags].join()
}
const byTag: Record<string, string[] | undefined> = {}
for (const [name, rule] of Object.entries(native)) {
  for (const role of typeof rule === 'string' ? [rule] : varied[name]!) (byTag[role] ??= []).push(name.toLowerCase())
}
byTag.presentation = byTag.none = undefined
export function roleOf(element: Element): string | null {
  if (depth && roles.has(element)) return roles.get(element)!
  const explicit = explicitRole(element)
  const role = !explicit || (isPresentational(explicit) && conflicted(element)) ? implicitRole(element) : explicit
  if (depth) roles.set(element, role)
  return role
}

// ---- names

const byIds = (element: Element, ids: string | null): Element[] => {
  if (!ids) return []
  const root = element.getRootNode() as Document
  const found: Element[] = []
  for (const id of ids.split(/\s+/)) {
    if (!id) continue
    const match = root.getElementById?.(id)
    if (match && !found.includes(match)) found.push(match)
  }
  return found
}
export function labelledBy(element: Element): Element[] | null {
  const ids = element.getAttribute('aria-labelledby')
  if (ids === null) return null
  const found = byIds(element, ids)
  return found.length ? found : null
}
const labelable = /^(?:BUTTON|INPUT|METER|OUTPUT|PROGRESS|SELECT|TEXTAREA)$/
/** The `<label>` elements of a control. The browser searches the whole page each time it is asked for one
 *  control's labels, so within one check the labels are asked for their controls instead. */
export function labelElements(element: Element): ArrayLike<HTMLLabelElement> & Iterable<HTMLLabelElement> | undefined {
  const own = () => (element as HTMLInputElement).labels ?? undefined
  if (!depth || !labelable.test(element.nodeName) || element.getRootNode() !== document) return own()
  if (!labelled) {
    labelled = new Map()
    for (const label of document.querySelectorAll('label')) {
      const { control } = label
      if (control) labelled.set(control, [...(labelled.get(control) ?? []), label])
    }
  }
  return labelled.get(element)
}
const flat = (text: string) => text.split('\u00a0').map((part) => part.replace(/[\u200b\u00ad]/g, '').replace(/\s+/g, ' ')).join('\u00a0').trim()

/** For each style sheet, the elements it writes text for, or null when that can't be told. */
const sheets = new WeakMap<CSSStyleSheet, { count: number; last?: CSSRule; selectors: string[] | null }>()
const writes = (style?: CSSStyleDeclaration) => Boolean(style?.content && style.content !== 'none' && style.content !== 'normal')
/** Collects the selectors of all rules that write text. False when one is there that this can't place. */
function collect(rules: CSSRuleList, into: string[], nested = false): boolean {
  for (const rule of rules as Iterable<CSSRule & { style?: CSSStyleDeclaration; selectorText?: string; cssRules?: CSSRuleList; styleSheet?: CSSStyleSheet | null }>) {
    if (rule.type === 7) continue
    if (rule.type === 3) { if (!rule.styleSheet || !collect(rule.styleSheet.cssRules, into)) return false; continue }
    if (writes(rule.style)) {
      const { selectorText = '&' } = rule
      if (nested || /&|:host|:scope|::slotted|::part/.test(selectorText)) return false
      into.push(selectorText.replace(/(^|[\s,>+~])::?(?:before|after)\b/g, '$1*').replace(/::?(?:before|after)\b/g, ''))
    }
    if (rule.cssRules?.length && !collect(rule.cssRules, into, nested || rule.type === 1)) return false
  }
  return true
}
/** The elements that a style sheet may write text before, after or into, or nothing when that can't be told.
 *  Asking the browser for the style of `::before` and `::after` of every element is most of what a name costs. */
export function writers(element: Element): Set<Element> | undefined {
  if (!depth || element.getRootNode() !== document) return
  if (!styled) {
    styled = {}
    try {
      const selectors = ['[style^="content:"]', '[style*=" content:"]', '[style*=";content:"]']
      for (const sheet of [...document.styleSheets, ...(document.adoptedStyleSheets ?? [])]) {
        const { cssRules } = sheet
        const last = cssRules[cssRules.length - 1]
        let known = sheets.get(sheet)
        if (!known || known.count !== cssRules.length || known.last !== last) { const found: string[] = []; sheets.set(sheet, (known = { count: cssRules.length, last, selectors: collect(cssRules, found) ? found : null })) }
        if (!known.selectors) return
        selectors.push(...known.selectors)
      }
      // An icon font has a rule for every icon it could draw, and trying them all is slower than asking.
      if (selectors.length < 300) styled.by = new Set(document.querySelectorAll(selectors.join()))
    } catch { /* A sheet from another site can't be read. */ }
  }
  return styled.by
}
const writesNothing = {}

function cssContent(element: Element, pseudo?: '::before' | '::after') {
  const style = pseudo ? getComputedStyle(element, pseudo) : styleOf(element)
  const { content } = style
  if (!content || content === 'none' || content === 'normal') return
  if (pseudo && (style.display === 'none' || style.visibility === 'hidden')) return
  // `"text" / "spoken text"`: the part after the slash is what gets announced.
  const parts: string[] = []
  const rest = content.replace(/^.*?\s\/\s(?=["'])/, '')
  for (const match of (rest || content).matchAll(/"((?:[^"\\]|\\.)*)"|attr\(([\w-]+)\)|counters?\([^)]*\)/g)) {
    if (match[1] !== undefined) parts.push(match[1].replace(/\\(["\\])/g, '$1'))
    else if (match[2]) parts.push(element.getAttribute(match[2]) ?? '')
  }
  if (!parts.length) return
  const text = parts.join('')
  if (!pseudo) return text
  return style.display !== 'inline' ? ` ${text} ` : text
}

type Trip = { visited: Set<Element>; includeHidden: boolean; place?: 'self' | 'inside'; via?: { hidden: boolean }; label?: boolean; labelledBy?: boolean; describedBy?: boolean }
const fromContent = new Set('button cell checkbox columnheader gridcell heading link menuitem menuitemcheckbox menuitemradio option radio row rowheader switch tab tooltip treeitem'.split(' '))
const insideContent = new Set(['', ...'caption code contentinfo definition deletion emphasis insertion list listitem mark none paragraph presentation region row rowgroup section strong subscript superscript table term time'.split(' ')])
const refer = (trip: Trip, target: Element, kind: 'label' | 'labelledBy' | 'describedBy' | 'native'): Trip => ({
  visited: trip.visited, includeHidden: trip.includeHidden, via: { hidden: isAriaHidden(target) }, label: kind === 'label', labelledBy: kind === 'labelledBy', describedBy: kind === 'describedBy',
})
const fromLabels = (labels: Iterable<Element>, trip: Trip) => [...labels].map((label) => nameStep(label, { ...refer(trip, label, 'label') })).filter(Boolean).join(' ')

function nameStep(element: Element, trip: Trip): string {
  const { visited } = trip
  if (visited.has(element)) return ''
  const inner: Trip = { ...trip, place: trip.place === 'self' ? 'inside' : trip.place }
  if (!trip.includeHidden && (ignored(element) || (!trip.via?.hidden && isAriaHidden(element)))) { visited.add(element); return '' }

  const references = labelledBy(element)
  if (!trip.labelledBy && references) {
    const name = references.map((target) => nameStep(target, refer(trip, target, 'labelledBy'))).join(' ')
    if (name) return name
  }

  const role = roleOf(element) ?? ''
  const name = tag(element)
  const labels = labelElements(element)
  // A control inside a label contributes its value, not its own name.
  if ((trip.label || trip.labelledBy || trip.place === 'inside') && !references?.includes(element)) {
    if (role === 'textbox') {
      visited.add(element)
      return name === 'INPUT' || name === 'TEXTAREA' ? (element as HTMLInputElement).value : element.textContent ?? ''
    }
    if (role === 'combobox' || role === 'listbox') {
      visited.add(element)
      let chosen: Element[]
      if (name === 'SELECT') {
        const select = element as HTMLSelectElement
        chosen = [...select.selectedOptions]
        if (!chosen.length && select.options.length) chosen.push(select.options[0]!)
      } else {
        const list = role === 'combobox' ? owned(element, '*').find((child) => roleOf(child) === 'listbox') : element
        chosen = list ? owned(list, '[aria-selected="true"]').filter((child) => roleOf(child) === 'option') : []
      }
      if (!chosen.length && name === 'INPUT') return (element as HTMLInputElement).value
      return chosen.map((option) => nameStep(option, inner)).join(' ')
    }
    if (['progressbar', 'scrollbar', 'slider', 'spinbutton', 'meter'].includes(role)) {
      visited.add(element)
      return element.getAttribute('aria-valuetext') ?? element.getAttribute('aria-valuenow') ?? element.getAttribute('value') ?? ''
    }
    if (role === 'menu') { visited.add(element); return '' }
  }

  const label = element.getAttribute('aria-label') ?? ''
  if (flat(label)) { visited.add(element); return label }

  if (!isPresentational(role)) {
    const title = element.getAttribute('title') ?? ''
    const alt = element.getAttribute('alt') ?? ''
    if (name === 'INPUT') {
      const { type, value } = element as HTMLInputElement
      if (['button', 'submit', 'reset'].includes(type)) {
        visited.add(element)
        if (flat(value)) return value
        return type === 'submit' ? 'Submit' : type === 'reset' ? 'Reset' : title
      }
      if (type === 'image') {
        visited.add(element)
        if (labels?.length && !references) return fromLabels(labels, trip)
        return flat(alt) ? alt : flat(title) ? title : 'Submit'
      }
      if (type === 'file' && !references) {
        visited.add(element)
        return labels?.length ? fromLabels(labels, trip) : 'Choose File'
      }
    }
    if (!references && name === 'BUTTON' && labels?.length) { visited.add(element); return fromLabels(labels, trip) }
    if (!references && name === 'OUTPUT') { visited.add(element); return labels?.length ? fromLabels(labels, trip) : title }
    if (!references && (name === 'INPUT' || name === 'TEXTAREA' || name === 'SELECT')) {
      visited.add(element)
      if (labels?.length) return fromLabels(labels, trip)
      const typed = name === 'TEXTAREA' || (name === 'INPUT' && ['text', 'password', 'search', 'tel', 'email', 'url'].includes((element as HTMLInputElement).type))
      return !typed || title ? title : element.getAttribute('placeholder') ?? ''
    }
    const captionTag = { FIELDSET: 'LEGEND', FIGURE: 'FIGCAPTION', TABLE: 'CAPTION' }[name]
    if (captionTag && !references) {
      visited.add(element)
      const caption = [...element.children].find((child) => tag(child) === captionTag)
      if (caption) return nameStep(caption, { ...inner, ...refer(trip, caption, 'native'), place: inner.place, via: { hidden: isAriaHidden(caption) }, label: true })
      return name === 'TABLE' ? element.getAttribute('summary') ?? '' : title
    }
    if (name === 'IMG' || name === 'AREA') { visited.add(element); return flat(alt) ? alt : title }
    if (name === 'SVG' || (element as SVGElement).ownerSVGElement) {
      visited.add(element)
      for (const child of element.children) if (tag(child) === 'TITLE' && (child as SVGElement).ownerSVGElement) return nameStep(child, { ...inner, labelledBy: true, via: { hidden: isAriaHidden(child) } })
    }
    if ((element as SVGElement).ownerSVGElement && name === 'A') {
      const link = element.getAttribute('xlink:title') ?? ''
      if (flat(link)) { visited.add(element); return link }
    }
  }

  const summary = name === 'SUMMARY' && !isPresentational(role)
  if (fromContent.has(role) || (trip.place === 'inside' && insideContent.has(role)) || summary || trip.label || trip.labelledBy || trip.describedBy) {
    visited.add(element)
    const text = contents(element, inner)
    if (trip.place === 'self' ? flat(text) : text) return text
  }
  if (!isPresentational(role) || name === 'IFRAME') {
    visited.add(element)
    const title = element.getAttribute('title') ?? ''
    if (flat(title)) return title
  }
  visited.add(element)
  return ''
}
const owned = (element: Element, selector: string) => {
  const found = [...element.querySelectorAll(selector)]
  for (const other of byIds(element, element.getAttribute('aria-owns'))) {
    if (other.matches(selector)) found.push(other)
    found.push(...other.querySelectorAll(selector))
  }
  return found
}
/** What a stylesheet writes before and after an element. A row, its cells and their buttons all have names, so
 *  the same one is asked for several times in a pass. */
export function written(element: Element): { '::before'?: string; '::after'?: string } {
  if (writers(element)?.has(element) === false) return writesNothing
  let known = depth ? around.get(element) : undefined
  if (!known) { known = { '::before': cssContent(element, '::before'), '::after': cssContent(element, '::after') }; if (depth) around.set(element, known) }
  return known
}
function contents(element: Element, trip: Trip) {
  const css = written(element)
  const parts: string[] = [css['::before'] ?? '']
  const visit = (node: Node, skipSlotted: boolean) => {
    if (skipSlotted && (node as Element).assignedSlot) return
    if (node.nodeType === 3) parts.push(node.textContent ?? '')
    else if (node.nodeType === 1) {
      const inline = styleOf(node as Element).display === 'inline' && node.nodeName !== 'BR'
      const text = nameStep(node as Element, trip)
      parts.push(inline ? text : ` ${text} `)
    }
  }
  const replaced = writers(element)?.has(element) === false ? undefined : cssContent(element)
  if (replaced !== undefined) parts.push(replaced)
  else {
    const slotted = element.nodeName === 'SLOT' ? (element as HTMLSlotElement).assignedNodes() : []
    if (slotted.length) for (const node of slotted) visit(node, false)
    else {
      for (const node of element.childNodes) visit(node, true)
      if (element.shadowRoot) for (const node of element.shadowRoot.childNodes) visit(node, true)
      for (const node of byIds(element, element.getAttribute('aria-owns'))) visit(node, true)
    }
  }
  parts.push(css['::after'] ?? '')
  return parts.join('')
}

const unnamed = new Set('caption code definition deletion emphasis generic insertion mark paragraph presentation strong subscript suggestion superscript term time'.split(' '))
export function nameOf(element: Element, includeHidden = false) {
  if (unnamed.has(roleOf(element) ?? '')) return ''
  return flat(nameStep(element, { visited: new Set(), includeHidden, place: 'self' }))
}
export function descriptionOf(element: Element, includeHidden = false) {
  if (element.hasAttribute('aria-describedby')) {
    return flat(byIds(element, element.getAttribute('aria-describedby')).map((target) => nameStep(target, refer({ visited: new Set(), includeHidden }, target, 'describedBy'))).join(' '))
  }
  if (element.hasAttribute('aria-description')) return flat(element.getAttribute('aria-description') ?? '')
  return flat(element.getAttribute('title') ?? '')
}
export function labelsOf(element: Element): Name[] {
  const references = labelledBy(element)
  if (references) return references.map(textOf)
  const label = element.getAttribute('aria-label')
  if (label?.trim()) return [{ full: label, normalized: squash(label), immediate: [label] }]
  const control = ['BUTTON', 'METER', 'OUTPUT', 'PROGRESS', 'SELECT', 'TEXTAREA'].includes(element.nodeName) || (element.nodeName === 'INPUT' && (element as HTMLInputElement).type !== 'hidden')
  return control ? [...(labelElements(element) ?? [])].map(textOf) : []
}

// ---- states

export function isNativelyDisabled(element: Element) {
  const name = tag(element)
  if (!['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'OPTION', 'OPTGROUP'].includes(name)) return false
  if (element.hasAttribute('disabled')) return true
  if (name === 'OPTION' && element.closest('optgroup[disabled]')) return true
  const fieldset = element.closest('fieldset[disabled]')
  return Boolean(fieldset && !fieldset.querySelector(':scope > legend')?.contains(element))
}
const canDisable = new Set('application button composite gridcell group input link menuitem scrollbar separator tab checkbox columnheader combobox grid listbox menu menubar menuitemcheckbox menuitemradio option radio radiogroup row rowheader searchbox select slider spinbutton switch tablist textbox toolbar tree treegrid treeitem'.split(' '))
export function isDisabled(element: Element): boolean {
  if (isNativelyDisabled(element)) return true
  const walk = (current: Element | undefined, own: boolean): boolean => {
    if (!current) return false
    if (own || canDisable.has(roleOf(current) ?? '')) {
      const value = (current.getAttribute('aria-disabled') ?? '').toLowerCase()
      if (value === 'true') return true
      if (value === 'false') return false
    }
    return walk(parentOf(current), false)
  }
  return canDisable.has(roleOf(element) ?? '') && walk(element, true)
}
export function isReadOnly(element: Element): boolean | undefined {
  const name = tag(element)
  if (name === 'SELECT') return false
  if (name === 'INPUT' || name === 'TEXTAREA') return element.hasAttribute('readonly')
  if (['checkbox', 'combobox', 'grid', 'gridcell', 'listbox', 'radiogroup', 'slider', 'spinbutton', 'textbox', 'columnheader', 'rowheader', 'searchbox', 'switch', 'treegrid'].includes(roleOf(element) ?? '')) return element.getAttribute('aria-readonly') === 'true'
  return (element as HTMLElement).isContentEditable ? false : undefined
}
export function checkedState(element: Element): boolean | 'mixed' | undefined {
  if (element instanceof HTMLInputElement && (element.type === 'checkbox' || element.type === 'radio')) return element.indeterminate && element.type === 'checkbox' ? 'mixed' : element.checked
  if (['checkbox', 'menuitemcheckbox', 'option', 'radio', 'switch', 'menuitemradio', 'treeitem'].includes(roleOf(element) ?? '')) {
    const value = element.getAttribute('aria-checked')
    return value === 'mixed' ? 'mixed' : value === 'true'
  }
}
export const pressedState = (element: Element): boolean | 'mixed' => (roleOf(element) === 'button' ? (element.getAttribute('aria-pressed') === 'mixed' ? 'mixed' : element.getAttribute('aria-pressed') === 'true') : false)
export const expandedState = (element: Element): boolean | undefined => {
  if (tag(element) === 'DETAILS') return (element as HTMLDetailsElement).open
  const value = element.getAttribute('aria-expanded')
  return value === null ? undefined : value === 'true'
}
export const selectedState = (element: Element): boolean => (tag(element) === 'OPTION' ? (element as HTMLOptionElement).selected : ['gridcell', 'option', 'row', 'tab', 'rowheader', 'columnheader', 'treeitem'].includes(roleOf(element) ?? '') && element.getAttribute('aria-selected') === 'true')
export const levelOf = (element: Element): number => {
  const heading = /^H([1-6])$/.exec(tag(element))
  if (heading) return Number(heading[1])
  const value = Number(element.getAttribute('aria-level'))
  return ['heading', 'listitem', 'row', 'treeitem'].includes(roleOf(element) ?? '') && Number.isInteger(value) && value >= 1 ? value : 0
}
