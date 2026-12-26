// Lookups by name and by text take short cuts on a large page: elements are ruled out by what is in them,
// before their name is worked out. These tests build pages that nobody would write, ask for pieces of the
// names on them, and compare with the long way round, which has no short cuts.
import { expect, test } from 'bonker-browser/test'
import type { Page } from 'bonker-browser'

/** The same page for the same number, so a failure can be looked at. */
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
function strangePage(seed: number) {
  const next = random(seed)
  const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!
  const words = ['Save', 'save', 'Sa', 've', 'Edit row', 'row', '42', 'SKU-0042', 'SKU-', '0042', 'a.b', 'Żółw', 'ΟΔΟΣ', 'x', 'so\u00adft', 'no\u00a0break', ' two  spaces ', '\n']
  let ids = 0
  const attributes = () => {
    const out = [`id="i${ids++}"`]
    if (next() < 0.12) out.push(`aria-label="${pick(words)} ${pick(words)}"`)
    if (next() < 0.08) out.push(`title="${pick(words)}"`)
    if (next() < 0.06) out.push(`aria-labelledby="i${Math.floor(next() * 60)}"`)
    if (next() < 0.03) out.push(`aria-owns="i${Math.floor(next() * 60)}"`)
    if (next() < 0.06) out.push('aria-hidden="true"')
    if (next() < 0.06) out.push(`style="${pick(['display:none', 'visibility:hidden', 'display:contents', 'display:inline-block', 'justify-content:center'])}"`)
    if (next() < 0.15) out.push(`class="${pick(['before', 'after', 'wide', 'none', 'attr'])}"`)
    if (next() < 0.08) out.push(`role="${pick(['button', 'row', 'cell', 'link', 'listitem', 'presentation', 'tab', 'heading', 'group'])}"`)
    return out.join(' ')
  }
  const node = (depth: number): string => {
    if (depth === 0 || next() < 0.35) return pick(words)
    const inside = () => Array.from({ length: 1 + Math.floor(next() * 3) }, () => node(depth - 1)).join(pick(['', ' ']))
    const name = pick(['span', 'div', 'b', 'button', 'a', 'li', 'h2', 'label', 'input', 'select', 'textarea', 'img', 'svg', 'table', 'details', 'fieldset', 'script', 'host', 'output', 'section'])
    const own = attributes()
    switch (name) {
      case 'a': return `<a href="#" ${own}>${inside()}</a>`
      case 'input': return `<input type="${pick(['text', 'checkbox', 'submit', 'button', 'reset', 'image', 'radio', 'number', 'file'])}" ${pick(['', `value="${pick(words)}"`])} ${pick(['', `placeholder="${pick(words)}"`, `alt="${pick(words)}"`])} ${own}>`
      case 'select': return `<select ${own}><option>${pick(words)}</option><option selected>${pick(words)}</option></select>`
      case 'textarea': return `<textarea ${own}>${pick(words)}</textarea>`
      case 'img': return `<img alt="${pick(words)}" ${own}>`
      case 'svg': return `<svg width="10" height="10" ${own}><title>${pick(words)}</title><circle r="4"></circle></svg>`
      case 'table': return `<table ${own}><tr><td>${inside()}</td><td>${inside()}</td></tr></table>`
      case 'details': return `<details ${pick(['', 'open'])} ${own}><summary>${inside()}</summary>${inside()}</details>`
      case 'fieldset': return `<fieldset ${own}><legend>${inside()}</legend>${inside()}</fieldset>`
      case 'script': return `<script type="text/plain">${pick(words)}</script>`
      case 'host': return seed % 3 ? inside() : `<div ${own}><template shadowrootmode="open"><b>${pick(words)}</b><slot></slot></template>${inside()}</div>`
      default: return `<${name} ${own}>${inside()}</${name}>`
    }
  }
  const nested = seed % 2 ? '.wide { @media (min-width: 1px) { &::before { content: "Wide " } } }' : '@media (min-width: 1px) { .wide::before { content: "Wide " } }'
  return `<!doctype html><style>.before::before { content: "Sa" } li.after::after, .after:after { content: "ve" } ${nested} .none::before { content: none } .attr::after { content: attr(title) }</style>${Array.from({ length: 14 }, () => `<div>${node(4)}</div>`).join('')}`
}
type Seen = [role: string | null, name: string, hidden: boolean]
/** Role and name of every element, each worked out in full. A lookup takes a space that can't break for any other. */
const everything = async (page: Page) => ((await (page.mainFrame() as any)._ask('audit', [{ css: '*' }], () => [])) as Seen[]).map(([role, name, hidden]): Seen => [role, name.replace(/\s+/g, ' ').trim(), hidden])

test('an element that has the name is found, on any page', async ({ page }) => {
  let asked = 0
  for (let seed = 1; seed <= 12; seed++) {
    await page.setContent(strangePage(seed))
    const next = random(seed * 1000)
    const all = await everything(page)
    const visible = all.filter(([role, name, hidden]) => role && name && !hidden)
    for (let round = 0; round < 30 && visible.length; round++) {
      const [role, whole] = visible[Math.floor(next() * visible.length)]!
      const from = Math.floor(next() * whole.length)
      const piece = whole.slice(from, from + 1 + Math.floor(next() * 9)).trim()
      if (!piece) continue
      const same = all.filter((entry) => entry[0] === role && !entry[2])
      const pattern = piece.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const about = `page ${seed}, ${role}, ${JSON.stringify(piece)}`
      const count = (name: string | RegExp, exact = false) => page.getByRole(role as 'button', { name, exact }).count()
      expect(await count(piece.toUpperCase()), about).toBe(same.filter(([, name]) => name.toLowerCase().includes(piece.toUpperCase().toLowerCase())).length)
      expect(await count(new RegExp(pattern)), `${about} as a pattern`).toBe(same.filter(([, name]) => name.includes(piece)).length)
      expect(await count(new RegExp(`${pattern}\\w*`, 'i')), `${about} as a pattern in any case`).toBe(same.filter(([, name]) => new RegExp(pattern, 'i').test(name)).length)
      expect(await count(whole, true), `${about}, exactly`).toBe(same.filter(([, name]) => name === whole).length)
      asked += 4
    }
  }
  expect(asked).toBeGreaterThan(500)
})

test('text is found in the same places the long way round', async ({ page }) => {
  for (let seed = 1; seed <= 12; seed++) {
    await page.setContent(strangePage(seed))
    for (const text of ['save', 'Edit row', 'row', '42', 'SKU-0042', 'w4', 'soft', 'no break', 'two spaces', 'żółw', 'es', 'x']) {
      const long = await page.locator(`:text(${JSON.stringify(text)})`).evaluateAll((found) => found.map((element) => element.id || element.tagName))
      expect(await page.getByText(text).evaluateAll((found) => found.map((element) => element.id || element.tagName)), `page ${seed}, ${text}`).toEqual(long)
    }
  }
})

test('a pattern rules out nothing that it would match', async ({ page }) => {
  await page.setContent(['Item 7', 'Item 77', 'Order #12 sent', 'a+b', 'path/to', 'colour', 'color', 'Tel: 5', 'one two'].map((name) => `<button>${name}</button>`).join(''))
  for (const [pattern, names] of [
    [/Items? 7/, ['Item 7', 'Item 77']], [/Item 7{2}/, ['Item 77']], [/Order #\d+ sent/, ['Order #12 sent']], [/^Item \d$/, ['Item 7']], [/colou?r/, ['colour', 'color']], [/a\+b/, ['a+b']], [/path\/to/, ['path/to']],
    [/(x|Tel): 5/, ['Tel: 5']], [/[ab]\+b/, ['a+b']], [/x|color/, ['color']], [/one\s+two/, ['one two']], [/ORDER/i, ['Order #12 sent']], [/\x61\+b/, ['a+b']], [/T(?=el)/, ['Tel: 5']], [/zz*Item|Order/, ['Order #12 sent']], [/It(?:em)? 7$/, ['Item 7']], [/e{0}Item 7$/, ['Item 7']],
  ] as const) expect(await page.getByRole('button', { name: pattern }).allTextContents(), String(pattern)).toEqual(names)
})

test('a space that can\'t break counts as a space in a name', async ({ page }) => {
  await page.setContent('<button title="more&nbsp;here">no&nbsp;break</button>')
  for (const name of ['no break', 'no\u00a0break', /no break/]) await expect(page.getByRole('button', { name })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'no break', exact: true })).toHaveCount(1)
  await expect(page.getByRole('button')).toHaveAccessibleName('no break')
  await expect(page.getByRole('button')).toHaveAccessibleDescription('more here')
})

test('text that a style sheet writes later is in the name', async ({ page }) => {
  await page.setContent('<style>b { color: red }</style><button>Save</button>')
  const named = (name: string) => page.getByRole('button', { name, exact: true }).count()
  expect(await named('Save')).toBe(1)
  await page.evaluate(() => { document.styleSheets[0]!.insertRule('button::after { content: " now" }') })
  expect(await named('Save now')).toBe(1)
  await page.evaluate(() => { document.querySelector('style')!.textContent = 'button::before { content: "Do " }' })
  expect(await named('Do Save')).toBe(1)
  await page.evaluate(() => { document.querySelector('style')!.textContent = 'button { &::before { content: "Yes " } }' })
  expect(await named('Yes Save')).toBe(1)
})

test('a control has the labels that the browser says it has', async ({ page }) => {
  await page.setContent(`
    <label for="a">First</label><label for="a">Second</label><label>Around <input id="a"></label>
    <label>Two <input id="b"><input id="c"></label>
    <label for="d">Points away <input id="e"></label><select id="d"><option>1</option></select>
    <label for="gone">Nothing <input id="f"></label>
    <label for="twice">Twice</label><input id="twice" class="one"><input id="twice" class="two">
    <label for="g">Hidden</label><input type="hidden" id="g">
    <label for="h">Not a control</label><div id="h" contenteditable>text</div>
    <label for="i">Button</label><button id="i">Go</button><label for="j">Sum</label><output id="j">3</output>
    <div><template shadowrootmode="open"><label for="a">Inside</label><input id="a" class="inner"></template></div>`)
  const texts = ['First', 'Second', 'Around', 'Two', 'Points away', 'Nothing', 'Twice', 'Hidden', 'Not a control', 'Button', 'Sum', 'Inside']
  const compare = async () => {
    for (const text of texts) {
      const told = await page.evaluate((text) => {
        const found: string[] = []
        const look = (root: Document | ShadowRoot) => { for (const element of root.querySelectorAll('*')) { if ([...((element as HTMLInputElement).labels ?? [])].some((label) => label.textContent!.includes(text))) found.push(`${element.id}.${element.className}`); if (element.shadowRoot) look(element.shadowRoot) } }
        look(document)
        return found
      }, text)
      expect(await page.getByLabel(text).evaluateAll((found) => found.map((element) => `${element.id}.${element.className}`)), text).toEqual(told)
    }
  }
  await compare()
  await expect(page.locator('#a').first()).toHaveAccessibleName('First Second Around')
  // Asked again after the page has changed, never from memory.
  await page.evaluate(() => { document.querySelector('label')!.htmlFor = 'b'; document.querySelector('#d')!.remove() })
  await compare()
  await expect(page.locator('#a').first()).toHaveAccessibleName('Second Around')
})
