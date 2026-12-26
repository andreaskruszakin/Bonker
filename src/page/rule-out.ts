// Says which elements can't have a name before the name is worked out. On a page of 8,500 elements, a row
// asked for by name is one of 400, and each name goes through every cell. What a name is made of can be
// read off much quicker: the text and a few attributes inside. An element is ruled out only when no part
// of it can hold what is asked for, and whatever can't be told that way counts as possible.
import { labelElements, written, writers } from './dom.ts'

/** Text a name has to contain, without its spaces, which a name can gain anywhere. */
export type Needle = { text: string; blind: boolean }
const bare = (text: string, blind: boolean) => { const plain = text.replace(/[\s\u200b\u00ad]+/g, ''); return blind ? plain.toLowerCase().replaceAll('ς', 'σ') : plain }
export const needleOf = (text: string, blind: boolean): Needle | undefined => { const plain = bare(text, blind); return plain ? { text: plain, blind } : undefined }

/** The longest text that whatever matches the pattern has to contain, when that can be read off easily. */
export function literalOf({ source, flags }: { source: string; flags: string }): Needle | undefined {
  if (/[uv]/.test(flags) || source.includes('|')) return
  const runs: string[] = []
  let run = ''
  const end = () => { runs.push(run); run = '' }
  for (let i = 0; i < source.length; i++) {
    const char = source[i]!
    if (char === '\\') {
      const next = source[++i] ?? ''
      if (/[\w]/.test(next)) return /[bBdDwWsStnrvf]/.test(next) ? literalRest(source.slice(i + 1), flags, [...runs, run]) : undefined
      run += next
    } else if (char === '(' || char === '[') return literalRest(undefined, flags, [...runs, run])
    else if (char === '?' || char === '*' || char === '{') { run = run.slice(0, -1); end(); if (char === '{') return literalRest(undefined, flags, runs) }
    else if (char === '+' || char === '.' || char === '^' || char === '$') end()
    else run += char
  }
  return longest([...runs, run], flags)
}
const longest = (runs: string[], flags: string) => {
  const needle = needleOf(runs.map((run) => run.trim()).sort((a, b) => b.length - a.length)[0] ?? '', flags.includes('i'))
  // A pattern that ignores case has rules of its own past the plain letters.
  return needle && !(needle.blind && /[^\0-\x7f]/.test(needle.text)) ? needle : undefined
}
/** After a class such as `\d` the reading goes on. After a group or a set it stops, with what came before. */
function literalRest(rest: string | undefined, flags: string, before: string[]): Needle | undefined {
  // A `?` behind it makes the class optional and nothing before it, so what came before still has to be there.
  const after = rest ? literalOf({ source: rest.replace(/^[?*+]\??/, ''), flags }) : undefined
  const first = longest(before, flags)
  return !after || (first && first.text.length >= after.text.length) ? first : after
}

const spoken = ['aria-label', 'title', 'alt', 'placeholder', 'summary', 'aria-valuetext', 'aria-valuenow', 'value', 'xlink:title']
const speaks = '[aria-label],[*|title],[alt],[placeholder],[summary],[aria-valuetext],[aria-valuenow],[value],[aria-labelledby],[aria-owns]'
/** Names that browsers give a control nobody has named. */
const builtIn = { submit: 'Submit', reset: 'Reset', image: 'Submit', file: 'Choose File' } as Record<string, string>
/** Whether the element's name may contain the needle. */
export function mayBeNamed(root: Element, { text, blind }: Needle): boolean {
  const styled = writers(root)
  if (!styled) return true
  // How much of the needle earlier pieces have matched, up to their end. A hidden piece in between is left
  // out of a name, so a match can go on after any number of pieces.
  const begun = new Set<number>()
  const piece = (given: string | null | undefined) => {
    if (!given) return false
    const own = bare(given, blind)
    if (!own) return false
    if (own.includes(text)) return true
    for (const at of [...begun]) {
      if (own.length < text.length - at) { if (text.startsWith(own, at)) begun.add(at + own.length) } else if (own.startsWith(text.slice(at))) return true
    }
    for (let size = Math.min(own.length, text.length - 1); size > 0; size--) if (own.endsWith(text.slice(0, size))) begun.add(size)
    return false
  }
  const visit = (element: Element): boolean => {
    // Names from elsewhere on the page, and trees of their own.
    if (element.shadowRoot || element.nodeName === 'SLOT' || labelElements(element)?.length) return true
    if (element.matches(speaks)) {
      if (element.hasAttribute('aria-labelledby') || element.hasAttribute('aria-owns')) return true
      for (const name of spoken) if (piece(element.getAttribute(name))) return true
    }
    const { nodeName } = element
    if (nodeName === 'INPUT' || nodeName === 'TEXTAREA') { const { type, value } = element as HTMLInputElement; if (piece(value) || piece(builtIn[type])) return true }
    const css = styled.has(element) ? written(element) : undefined
    if (piece(css?.['::before'])) return true
    for (let child = element.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3 ? piece(child.nodeValue) : child.nodeType === 1 && visit(child as Element)) return true
    }
    return piece(css?.['::after'])
  }
  return visit(root)
}
