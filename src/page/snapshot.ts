// The page as an outline of roles, names and states: what a person can read and use, without the
// markup around it. Agents read this instead of HTML, and point back with the [ref=…] marks.
import { checkedState, expandedState, isAriaHidden, isDisabled, isVisible, levelOf, nameOf, pressedState, roleOf, selectedState, squash, styleOf, tag, isFocusable } from './dom.ts'
import { refOf } from './select.ts'

/** Roles a person acts on. In an agent's outline only these carry a ref, which keeps it short. */
const usable = new Set(['button', 'link', 'textbox', 'searchbox', 'checkbox', 'radio', 'switch', 'combobox', 'listbox', 'option', 'slider', 'spinbutton', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'treeitem', 'gridcell', 'generic', 'dialog', 'alertdialog', 'img', 'iframe', 'separator', 'scrollbar'])
export type SnapshotOptions = { /** `usable` marks only what can be acted on. */ refs?: boolean | 'usable'; boxes?: boolean; onlyUsable?: boolean; depth?: number }
const quiet = new Set(['generic', 'none', 'presentation', 'paragraph', 'strong', 'emphasis', 'code', 'subscript', 'superscript', 'mark', 'time', 'insertion', 'deletion', 'rowgroup'])

type Item = { role: string; name: string; states: string[]; element: Element; children: (Item | string)[]; value?: string }

export function snapshot(root: Element, options: SnapshotOptions = {}): string {
  const build = (element: Element, into: (Item | string)[], level: number) => {
    if (isAriaHidden(element)) return
    if (options.depth !== undefined && level > options.depth) return
    const role = roleOf(element) ?? (isFocusable(element) || element.hasAttribute('onclick') || (styleOf(element).cursor === 'pointer' && element.parentElement && styleOf(element.parentElement).cursor !== 'pointer') ? 'generic' : '')
    const clickable = role === 'generic'
    const text = (node: Node) => { const value = squash(node.nodeValue ?? ''); if (value) into2.push(value) }
    let into2 = into
    if (role && (clickable || !quiet.has(role))) {
      const name = nameOf(element)
      const item: Item = { role, name, states: states(element, role), element, children: [] }
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) {
        const secret = (element as HTMLInputElement).type === 'password'
        if (['textbox', 'searchbox', 'combobox', 'spinbutton', 'slider'].includes(role)) item.value = secret ? '•'.repeat(element.value.length) : element instanceof HTMLSelectElement ? squash(element.selectedOptions[0]?.textContent ?? '') : element.value
        into.push(item)
        return
      }
      into.push(item)
      into2 = item.children
    }
    for (const node of element.shadowRoot ? [...element.shadowRoot.childNodes, ...element.childNodes] : element.childNodes) {
      if (node.nodeType === 3) text(node)
      else if (node.nodeType === 1) build(node as Element, into2, level + 1)
    }
  }
  const top: (Item | string)[] = []
  build(root, top, 0)
  // A clickable wrapper around a real control says nothing the control doesn't.
  if (options.refs === 'usable') {
    const holds = (item: Item): boolean => item.children.some((child) => typeof child !== 'string' && ((child.role !== 'generic' && usable.has(child.role)) || holds(child)))
    const flatten = (items: (Item | string)[]): (Item | string)[] => items.flatMap((item) => { if (typeof item === 'string') return [item]; const wraps = holds(item); item.children = flatten(item.children); return item.role === 'generic' && !item.name && (wraps || !item.children.length) ? item.children : [item] })
    top.splice(0, top.length, ...flatten(top))
  }
  const lines: string[] = []
  const quote = (value: string) => (/^[\w][^:#"'{}[\]\n]*$/.test(value) ? value : JSON.stringify(value))
  const print = (items: (Item | string)[], indent: string) => {
    let run: string[] = []
    const flush = () => { if (run.length) lines.push(`${indent}- text: ${quote(run.join(' '))}`); run = [] }
    for (const item of items) {
      if (typeof item === 'string') { run.push(item); continue }
      flush()
      const { role, name, children, value, element } = item
      // A name that only repeats the text inside is enough on its own.
      const inner = children.every((child) => typeof child === 'string') ? children.join(' ') : undefined
      const marks = [...item.states, ...(options.refs === true || (options.refs && usable.has(role)) ? [`[ref=${refOf(element)}]`] : []), ...(options.boxes ? [box(element)] : [])]
      const head = [`${indent}- ${role}`, name && JSON.stringify(name), ...marks].filter(Boolean).join(' ')
      if (value !== undefined) lines.push(value ? `${head}: ${quote(value)}` : head)
      else if (!children.length || (inner !== undefined && squash(inner) === name)) lines.push(head)
      else if (inner !== undefined) lines.push(`${head}: ${quote(inner)}`)
      else { lines.push(`${head}:`); print(children, `${indent}  `) }
    }
    flush()
  }
  print(top, '')
  return lines.join('\n')
}
const box = (element: Element) => { const { x, y, width, height } = element.getBoundingClientRect(); return `[box=${[x, y, width, height].map(Math.round).join(',')}]` }
function states(element: Element, role: string) {
  const out: string[] = []
  const checked = ['checkbox', 'radio', 'switch', 'menuitemcheckbox', 'menuitemradio'].includes(role) ? checkedState(element) : undefined
  if (checked) out.push(checked === 'mixed' ? '[checked=mixed]' : '[checked]')
  if (isDisabled(element)) out.push('[disabled]')
  const expanded = expandedState(element)
  if (expanded !== undefined && tag(element) !== 'DETAILS') out.push(expanded ? '[expanded]' : '[expanded=false]')
  const level = levelOf(element)
  if (level) out.push(`[level=${level}]`)
  const pressed = pressedState(element)
  if (pressed) out.push(pressed === 'mixed' ? '[pressed=mixed]' : '[pressed]')
  if (selectedState(element) && role !== 'option') out.push('[selected]')
  if (element === element.ownerDocument.activeElement && element !== element.ownerDocument.body) out.push('[focused]')
  // A live region with nothing in it takes no room, and is waiting where it should be.
  if (!isVisible(element) && !(['status', 'alert', 'log'].includes(role) && !element.textContent?.trim())) out.push('[offscreen]')
  return out
}
