// A locator that finds nothing is most of what goes wrong in a test. This says which part of it
// fails and what on the page comes closest, as code that can be pasted in.
import { cached, isAriaHidden, isVisible, labelsOf, nameOf, roleOf, squash, textOf } from './dom.ts'
import { query, type Step, type TextMatch } from './select.ts'
import { naming } from './naming.ts'

const words = (match: TextMatch) => ('source' in match ? match.source.replace(/\\[bdswBDSW]|[\\^$.*+?()[\]{}|]/g, ' ') : match.text)
const pairs = (text: string) => { const flat = squash(text).toLowerCase(); const out = new Map<string, number>(); for (let i = 0; i < flat.length - 1; i++) { const pair = flat.slice(i, i + 2); out.set(pair, (out.get(pair) ?? 0) + 1) } return out }
/** 0 for nothing in common, 1 for the same letters in the same order. */
function likeness(a: string, b: string): number {
  const left = pairs(a)
  const right = pairs(b)
  const size = (map: Map<string, number>) => [...map.values()].reduce((sum, count) => sum + count, 0)
  const total = size(left) + size(right)
  if (!total) return squash(a).toLowerCase() === squash(b).toLowerCase() ? 1 : 0
  let shared = 0
  for (const [pair, count] of left) shared += Math.min(count, right.get(pair) ?? 0)
  const [short, long] = [squash(a).toLowerCase(), squash(b).toLowerCase()].sort((x, y) => x.length - y.length)
  return Math.max((2 * shared) / total, short!.length > 2 && long!.includes(short!) ? 0.6 : 0)
}

type Near = { element: Element; score: number; note?: string }
const seen = (element: Element) => isVisible(element) && !isAriaHidden(element)
/** Why nobody can click this now, however visible it is. */
const offLimits = (element: Element) => {
  if (element.closest('[inert]')) return 'inert'
  const open = [...document.querySelectorAll('dialog:modal')].at(-1)
  return open && !open.contains(element) ? 'behind the open dialog' : undefined
}
const everything = (roots: (Document | Element)[]) => [...new Set(roots.flatMap((root) => query([{ css: '*' }], root as Document)))]

export function nearest(steps: Step[], handles: Element[], most = 4): { why: string; near: string[] } {
  return cached(() => {
    const find = (part: Step[]) => query(part, document, handles)
    const at = steps.findIndex((_, index) => !find(steps.slice(0, index + 1)).length)
    if (at < 0) return { why: '', near: [] }
    const step = steps[at]!
    const before = at ? find(steps.slice(0, at)) : []
    const roots: (Document | Element)[] = at ? before : [document]
    const inside = at ? ` inside the ${before.length === 1 ? 'element' : `${before.length} elements`} the part before it finds` : ''
    let list: Near[] = []
    let why = ''
    if ('nth' in step) return { why: `Only ${before.length} ${before.length === 1 ? 'element matches' : 'elements match'} before the position is counted.`, near: before.slice(0, most).map((element) => naming(element)) }
    if ('role' in step) {
      const wanted = step.query.name && words(step.query.name)
      const { name: _name, description: _description, ...states } = step.query
      const all = everything(roots)
      const hidden = query([{ role: step.role, query: { ...step.query, includeHidden: true } }], roots[0] as Document).filter((element) => !seen(element))
      const same = all.filter((element) => roleOf(element) === step.role && seen(element))
      const other = step.query.name ? all.filter((element) => { const role = roleOf(element); return role && role !== step.role && !['generic', 'none', 'presentation'].includes(role) && seen(element) && likeness(nameOf(element), wanted!) > 0.8 }) : []
      const stated = Object.keys(states).length && step.query.name ? query([{ role: step.role, query: { name: step.query.name } }], roots[0] as Document) : []
      list = [
        ...stated.map((element) => ({ element, score: 3, note: `matches by name, but not ${Object.entries(states).map(([key, value]) => `${key}: ${value}`).join(', ')}` })),
        ...hidden.map((element) => ({ element, score: 2, note: 'hidden' })),
        ...same.map((element) => ({ element, score: wanted ? likeness(nameOf(element), wanted) : 0 })),
        ...other.map((element) => ({ element, score: likeness(nameOf(element), wanted!) + 0.1 })),
      ]
      why = same.length ? `${same.length} ${same.length === 1 ? 'element has' : 'elements have'} the role ${step.role}${inside}, none with that name.` : `No element has the role ${step.role}${inside}.`
    } else if ('text' in step || 'label' in step) {
      const wanted = words('text' in step ? step.text : step.label)
      const saying = (element: Element) => ('text' in step ? textOf(element).immediate.join(' ') : labelsOf(element).map((label) => label.full).join(' '))
      list = everything(roots).map((element) => ({ element, score: likeness(saying(element), wanted), ...(!isVisible(element) && { note: 'hidden' }) }))
      // A field without a label shows its placeholder, and that is easily taken for one.
      if ('label' in step) for (const element of query([{ css: '[placeholder]' }], roots[0] as Document)) list.push({ element, score: likeness(element.getAttribute('placeholder')!, wanted), note: 'that is its placeholder, not a label' })
    } else if ('attribute' in step) {
      const wanted = words(step.value)
      list = query([{ css: `[${step.attribute}]` }], roots[0] as Document).map((element) => ({ element, score: likeness(element.getAttribute(step.attribute)!, wanted), note: `${step.attribute}="${element.getAttribute(step.attribute)}"` }))
      why = list.length ? `${list.length} ${list.length === 1 ? 'element has' : 'elements have'} ${step.attribute}${inside}.` : `No element has ${step.attribute}${inside}.`
      if (step.attribute === 'placeholder') for (const element of query([{ css: 'input,textarea,select' }], roots[0] as Document)) if (!element.hasAttribute('placeholder')) list.push({ element, score: likeness(nameOf(element), wanted), note: 'that is its label, not a placeholder' })
    } else if ('css' in step) {
      // Which part of the selector is the one that isn't there?
      const parts = [...new Set(step.css.match(/#[\w-]+|\.[a-zA-Z_][\w-]*|\[[\w-]+[^\]]*\]/g) ?? [])]
      const count = (css: string) => { try { return document.querySelectorAll(css).length } catch { return 1 } }
      const absent = parts.filter((css) => !count(css))
      why = absent.length ? `Nothing on the page matches ${absent.join(' or ')}.` : parts.length > 1 ? 'Each part of the selector matches something, but never all on one element.' : ''
      const known = new Map<string, Element>()
      for (const element of document.querySelectorAll('[id],[class]')) { if (element.id) known.set(`#${CSS.escape(element.id)}`, element); for (const name of element.classList) if (!known.has(`.${CSS.escape(name)}`)) known.set(`.${CSS.escape(name)}`, element) }
      const close = absent.filter((css) => !css.startsWith('[')).flatMap((css) => [...known.keys()].filter((name) => name[0] === css[0]).map((name) => ({ name, score: likeness(name, css) }))).filter(({ score }) => score > 0.55).sort((a, b) => b.score - a.score)
      return { why, near: [...new Set(close.map(({ name }) => `locator('${name}')`))].slice(0, most) }
    } else if (before.length) {
      why = `${before.length} ${before.length === 1 ? 'element matches' : 'elements match'} before the filter, none after it.`
      return { why, near: before.slice(0, most).map((element) => naming(element)) }
    }
    list.sort((a, b) => b.score - a.score)
    const good = list.filter(({ score }) => score > 0.4)
    // No name comes close, so the right one can have any name. Those a person can reach now come first, and
    // the list is longer: a renamed button that is left off it is the one somebody has to go and find.
    const fallback = 'role' in step ? list.filter(({ element }) => seen(element)).map((entry) => ({ ...entry, note: entry.note ?? offLimits(entry.element) })).sort((a, b) => Number(Boolean(a.note)) - Number(Boolean(b.note))) : []
    const all = [...new Map((good.length ? good : fallback).map((entry) => [entry.element, entry])).values()]
    const room = good.length ? most : most * 2
    const near = [...new Set(all.slice(0, room).map(({ element, note }) => `${naming(element)}${note ? ` (${note})` : ''}`))]
    return { why, near: !good.length && all.length > room ? [...near, `and ${all.length - room} more`] : near }
  })
}
