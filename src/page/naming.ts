import { cached, nameOf, roleOf, squash, textOf } from './dom.ts'
import { query, type Step } from './select.ts'

const js = (value: string) => `'${value.replace(/[\\']/g, '\\$&').replace(/\n/g, '\\n')}'`
const steady = (id: string) => !/\d{3,}|^:|«/.test(id)
/** The code that finds this element and no other, the way a person would write it. */
export const naming = (element: Element) => named(element)[0]
/** The same with the steps behind the code, for asking again in another document. */
export function named(element: Element): [string, Step[]] {
  const only = (found: Step[]) => { const matches = cached(() => query(found, document, [])); return matches.length === 1 && matches[0] === element }
  const code: [string, Step[]][] = []
  const role = roleOf(element)
  const name = nameOf(element)
  if (role && name && name.length < 80 && !['generic', 'none', 'presentation'].includes(role)) code.push([`getByRole(${js(role)}, { name: ${js(name)}, exact: true })`, [{ role, query: { name: { text: name, exact: true } } }]])
  const test = element.getAttribute('data-testid')
  if (test) code.push([`getByTestId(${js(test)})`, [{ attribute: 'data-testid', value: { text: test, exact: true } }]])
  const placeholder = element.getAttribute('placeholder')
  if (placeholder) code.push([`getByPlaceholder(${js(placeholder)}, { exact: true })`, [{ attribute: 'placeholder', value: { text: placeholder, exact: true } }]])
  if (element.id && steady(element.id)) { const css = `#${CSS.escape(element.id)}`; code.push([`locator(${js(css)})`, [{ css }]]) }
  const text = squash(textOf(element).full)
  if (text && text.length < 80) code.push([`getByText(${js(text)}, { exact: true })`, [{ text: { text, exact: true } }]])
  for (const entry of code) { try { if (only(entry[1])) return entry } catch { /* a selector this page can't run */ } }
  let css = ''
  for (let node: Element | null = element; node && node !== document.documentElement; node = node.parentElement) {
    const part = node.id && steady(node.id) ? `#${CSS.escape(node.id)}` : `${node.localName}:nth-of-type(${[...(node.parentElement?.children ?? [])].filter((other) => other.localName === node!.localName).indexOf(node) + 1})`
    css = css ? `${part} > ${css}` : part
    if (only([{ css }])) break
  }
  return [`locator(${js(css)})`, [{ css }]]
}
