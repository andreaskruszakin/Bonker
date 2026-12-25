// Turns the document into the snapshot a Playwright trace holds, so its viewer can draw the page
// again. Only a traced page ever gets this script. It adds no globals and patches nothing: what it
// remembers about a node lives in weak maps, and a node that has not changed since the last
// snapshot is written as a pointer to that one.

type Snapshot = string | [[number, number]] | [string] | [string, Record<string, string>, ...Snapshot[]]
/** What a node looked like when it was last written out, and where that is. */
type Facts = { own: string; kids: unknown[]; at: [number, number] }
type Sheet = { seen: string; first: string; text?: string; at?: number }
export type Capture = { doctype?: string; url: string; viewport: { width: number; height: number }; took: number; overrides: { url: string; content?: string; ref?: number }[] }

// Pages replace these, and a form field can be called `attributes`.
const getter = <T>(proto: object, name: string) => { const { get } = Object.getOwnPropertyDescriptor(proto, name)!; return (of: Node) => get!.call(of) as T }
const firstOf = getter<Node | null>(Node.prototype, 'firstChild')
const nextOf = getter<Node | null>(Node.prototype, 'nextSibling')
const nameOf = getter<string>(Node.prototype, 'nodeName')
const attributesOf = getter<NamedNodeMap>(Element.prototype, 'attributes')
const shadowOf = getter<ShadowRoot | null>(Element.prototype, 'shadowRoot')

const hints = new Set(['preload', 'modulepreload', 'prefetch', 'prerender', 'preconnect', 'dns-prefetch'])
const runs = (url: string) => /^\s*(javascript|vbscript):/i.test(url)
const safe = (url: string) => (runs(url) ? '' : url)
/** Reading every rule of a big style sheet at every step would slow the page, so past this many the first and last speak for the rest. */
const MANY_RULES = 500

class Recorder {
  private facts = new WeakMap<object, Facts>()
  private sheets = new WeakMap<CSSStyleSheet, Sheet>()
  private readonly frameIds = new WeakMap<Element, string>()
  private taken = 0

  /** Tells an iframe apart in the snapshot, so the viewer can put that frame's own snapshot in it. */
  mark(element: Element, id: string) { this.frameIds.set(element, id) }

  private rulesOf(sheet: CSSStyleSheet) { try { return sheet.cssRules } catch { return undefined } }
  private rulesText(sheet: CSSStyleSheet) { return sheet.disabled ? '' : Array.from(this.rulesOf(sheet) ?? [], (rule) => rule.cssText).join('\n') }
  private signature(sheet: CSSStyleSheet) {
    if (sheet.disabled) return 'off'
    const rules = this.rulesOf(sheet)
    if (!rules) return ''
    return rules.length <= MANY_RULES ? this.rulesText(sheet) : `${rules.length} ${rules[0]!.cssText} ${rules[rules.length - 1]!.cssText}`
  }
  /** What a style element says, or what its rules say once a script has changed them. */
  private styleText(element: HTMLStyleElement): string {
    const text = element.textContent ?? ''
    const { sheet } = element
    if (!sheet) return text
    const seen = this.signature(sheet)
    const known = this.sheets.get(sheet)
    if (known?.seen === seen) return known.text!
    const entry: Sheet = { seen, first: known?.first ?? seen, text }
    if (known || !this.same(text, sheet)) entry.text = this.rulesText(sheet)
    this.sheets.set(sheet, entry)
    return entry.text!
  }
  private same(text: string, sheet: CSSStyleSheet) {
    if (sheet.disabled) return false
    const count = this.rulesOf(sheet)?.length ?? 0
    if (!text.trim()) return !count
    // A sheet built from the text again leaves imports out, so those are not counted against it.
    try { const probe = new CSSStyleSheet(); probe.replaceSync(text); return probe.cssRules.length === count || /@import/.test(text) } catch { return true }
  }
  /** Sheets from a file that a script has changed since the page was first recorded. */
  private changedLinks(): Capture['overrides'] {
    const out: Capture['overrides'] = []
    for (const sheet of document.styleSheets) {
      if (!sheet.href || !this.rulesOf(sheet)) continue
      const seen = this.signature(sheet)
      const known = this.sheets.get(sheet)
      if (!known) { this.sheets.set(sheet, { seen, first: seen }); continue }
      if (known.seen !== seen) { known.seen = seen; known.at = this.taken; out.push({ url: sheet.href, content: this.rulesText(sheet) }) } else if (known.at !== undefined) out.push({ url: sheet.href, ref: this.taken - known.at })
    }
    return out
  }

  private skipped(node: Node, name: string, inHead: boolean): boolean {
    if (name === 'SCRIPT' || name === 'NOSCRIPT') return true
    if (name === 'LINK') return ((node as Element).getAttribute('rel') ?? '').toLowerCase().split(/\s+/).some((rel) => hints.has(rel))
    if (name === 'META') return ['content-security-policy', 'refresh', 'set-cookie'].includes(((node as Element).getAttribute('http-equiv') ?? '').toLowerCase())
    return inHead && (name === 'IFRAME' || name === 'FRAME')
  }
  private attributes(element: Element, name: string): Record<string, string> {
    const out: Record<string, string> = {}
    for (const { name: key, value } of Array.from(attributesOf(element))) {
      if (name === 'LINK' && key === 'integrity') continue
      if ((name === 'IFRAME' || name === 'FRAME') && (key === 'src' || key === 'srcdoc' || key === 'sandbox')) continue
      if (name === 'DIALOG' && key === 'open') continue
      if (key.startsWith('on')) out[key] = ''
      else if (key === 'charset' && name === 'META') out[key] = 'utf-8'
      else if (key === 'content' && name === 'META') out[key] = value.replace(/charset=[^;]*/i, 'charset=utf-8')
      else if (key === 'srcset') out[key] = value.split(',').some((part) => runs(part)) ? '' : value
      else out[key] = key === 'src' || key === 'href' ? safe(value) : value
    }
    return out
  }
  /** State a page holds outside its markup: what was typed, what is ticked, how far it is scrolled. */
  private state(element: any, name: string, out: Record<string, string>) {
    if (name === 'INPUT' || name === 'TEXTAREA') out.__playwright_value_ = String(element.value)
    if (name === 'INPUT' && (element.type === 'checkbox' || element.type === 'radio')) out.__playwright_checked_ = String(element.checked)
    if (name === 'OPTION') out.__playwright_selected_ = String(element.selected)
    if (name === 'CANVAS' || name === 'IFRAME' || name === 'FRAME') { const { left, top, right, bottom } = element.getBoundingClientRect(); out.__playwright_bounding_rect__ = JSON.stringify({ left, top, right, bottom }) }
    if (name === 'IFRAME' || name === 'FRAME') { const id = this.frameIds.get(element); out.src = id ? `/snapshot/${id}` : '' }
    if (name === 'IMG') out.__playwright_current_src__ = safe(element.currentSrc ?? '')
    if (name === 'PICTURE') out.__playwright_current_src__ = ''
    if (name === 'DIALOG' && element.open) out.__playwright_dialog_open_ = element.matches(':modal') ? 'modal' : 'true'
    if (element.popover && element.matches(':popover-open')) out.__playwright_popover_open_ = 'true'
    if (element.scrollTop) out.__playwright_scroll_top_ = String(element.scrollTop)
    if (element.scrollLeft) out.__playwright_scroll_left_ = String(element.scrollLeft)
  }

  /** `id` is the call the targets belong to, which is how every viewer since 1.53 finds what to highlight.
   * @returns two JSON texts, the document and the facts about it. Text, because an engine gives up on returning objects nested as deep as a page is. */
  capture(targets: Element[], fresh: boolean, id: string): [string, string] {
    const began = performance.now()
    if (fresh) { this.facts = new WeakMap(); this.sheets = new WeakMap() }
    const turn = ++this.taken
    const aimed = new Set(targets)
    const custom = new Set<string>()
    let count = 0
    // Nodes are numbered in the order they are finished, children before their parent.
    const finish = (key: object, own: string, kids: unknown[], changed: boolean, extra: number, write: () => Snapshot): { out: Snapshot; changed: boolean } => {
      const known = this.facts.get(key)
      if (!changed && known && known.own === own && known.kids.length === kids.length && known.kids.every((kid, index) => kid === kids[index])) return { out: [[turn - known.at[0], known.at[1]]], changed: false }
      count += extra
      this.facts.set(key, { own, kids, at: [turn, count++] })
      return { out: write(), changed: true }
    }
    const adopt = (root: Document | ShadowRoot, add: (key: object, made: { out: Snapshot; changed: boolean }) => void) => {
      for (const sheet of root.adoptedStyleSheets ?? []) { const text = this.rulesText(sheet); add(sheet, finish(sheet, text, [], false, 0, () => ['template', { __playwright_style_sheet_: text }])) }
    }
    const visit = (node: Node, inHead: boolean): { out: Snapshot; changed: boolean } | undefined => {
      const { nodeType } = node
      if (nodeType === 3) { const text = node.nodeValue ?? ''; return finish(node, text, [], false, 0, () => text) }
      const shadow = nodeType === 11
      if (nodeType !== 1 && !shadow) return
      const name = shadow ? 'template' : nameOf(node)
      if (this.skipped(node, name, inHead)) return
      if (name === 'STYLE') { const text = this.styleText(node as HTMLStyleElement); return finish(node, text, [], false, 1, () => ['STYLE', {}, text]) }
      const element = node as Element
      const attributes: Record<string, string> = shadow ? { __playwright_shadow_root_: 'open' } : this.attributes(element, name)
      if (!shadow) this.state(element, name, attributes)
      if (aimed.has(element)) attributes.__playwright_target__ = id
      const children: Snapshot[] = []
      const kids: unknown[] = []
      let changed = false
      const add = (key: object, made: { out: Snapshot; changed: boolean } | undefined) => { if (!made) return; children.push(made.out); kids.push(key); changed ||= made.changed }
      if (!shadow) {
        if (element.localName.includes('-') && customElements?.get(element.localName)) custom.add(element.localName)
        const root = shadowOf(element)
        if (root instanceof ShadowRoot) add(root, visit(root, false))
      }
      // Links in the snapshot resolve against the address the page had.
      if (name === 'HEAD') { const { baseURI } = document; add(this, finish(this, baseURI, [], false, 0, () => ['BASE', { href: baseURI }])) }
      for (let child = firstOf(node); child; child = nextOf(child)) add(child, visit(child, inHead || name === 'HEAD'))
      if (node === document.documentElement) adopt(document, add)
      if (shadow) adopt(node as ShadowRoot, add)
      if (name === 'BODY' && custom.size) attributes.__playwright_custom_elements__ = [...custom].join(',')
      return finish(node, JSON.stringify(attributes), kids, changed, 0, () => (children.length || Object.keys(attributes).length ? [name, attributes, ...children] : [name]))
    }
    const html = visit(document.documentElement, false)?.out ?? ['HTML']
    const rest: Capture = { doctype: document.doctype?.name, url: location.href, viewport: { width: innerWidth, height: innerHeight }, overrides: this.changedLinks(), took: performance.now() - began }
    return [JSON.stringify(html), JSON.stringify(rest)]
  }
}
export const recorder = new Recorder()
