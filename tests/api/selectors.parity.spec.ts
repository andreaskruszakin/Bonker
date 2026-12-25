// Ways to find things by where they stand, and by rules a test brings along. Both tools run this file.
import { writeFile } from 'node:fs/promises'
import { expect, selectors, test } from '@playwright/test'

// Engines belong to the process, so a repeated run in one worker must not register them again.
const once = globalThis as { __tagEngines?: Promise<void> }
test.beforeAll(async ({}, info) => {
  once.__tagEngines ??= (async () => {
    await selectors.register('tag', () => ({ query: (root: any, name: string) => root.querySelector(name), queryAll: (root: any, name: string) => Array.from(root.querySelectorAll(name)) }))
    await selectors.register('long', { content: '({ query(root, size) { return this.queryAll(root, size)[0] }, queryAll(root, size) { return [...root.querySelectorAll("*")].filter((e) => !e.children.length && e.textContent.length >= Number(size)) } })' })
    const path = info.outputPath('starts.js')
    await writeFile(path, '({ query(root, text) { return this.queryAll(root, text)[0] }, queryAll(root, text) { return [...root.querySelectorAll("li")].filter((e) => e.textContent.startsWith(text)) } })')
    await selectors.register('starts', { path })
  })()
  await once.__tagEngines
})

test('an engine a test registered works like a built-in one', async ({ page }) => {
  await page.setContent('<ul><li>One</li><li>Two and more</li><li>Three</li></ul><button onclick="this.textContent = \'Pressed\'">Go</button>')
  await expect(page.locator('tag=li')).toHaveCount(3)
  await expect(page.locator('ul >> tag=li >> nth=1')).toHaveText('Two and more')
  await expect(page.locator('long=6')).toHaveText('Two and more')
  await expect(page.locator('starts=T')).toHaveText(['Two and more', 'Three'])
  await page.locator('tag=button').click()
  await expect(page.locator('tag=button')).toHaveText('Pressed')
  await expect(page.locator('ul').filter({ has: page.locator('tag=li') })).toHaveCount(1)
  expect(await page.$eval('tag=li', (item) => item.textContent)).toBe('One')
})

test('a name can be taken only once, and an unknown one is named', async ({ page }) => {
  await expect(selectors.register('tag', () => ({}))).rejects.toThrow('"tag" selector engine has been already registered')
  await expect(selectors.register('css', () => ({}))).rejects.toThrow('"css" is a predefined selector engine')
  await expect(selectors.register('$', () => ({}))).rejects.toThrow('Selector engine name may only contain [a-zA-Z0-9_] characters')
  await expect((async () => page.locator('nothing=here').count())()).rejects.toThrow('Unknown engine "nothing" while parsing selector nothing=here')
})

// Boxes with room between them, so every distance below can be counted by hand:
//   a (0,0)    b (100,0)   c (300,0)
//   d (0,100)  e (100,100)
const board = ['a 0 0', 'b 100 0', 'c 300 0', 'd 0 100', 'e 100 100'].map((spot) => { const [id, x, y] = spot.split(' '); return `<div id="${id}" class="box" style="position:absolute;left:${x}px;top:${y}px;width:50px;height:50px">${id.toUpperCase()}</div>` }).reverse().join('')
const ids = (elements: Element[]) => elements.map((element) => element.id).join('')

test('layout selectors find what stands beside, over, under and near', async ({ page }) => {
  await page.setContent(`<body style="margin:0">${board}</body>`)
  const at = (selector: string) => page.locator(selector).evaluateAll(ids)
  expect(await at('.box:right-of(#a)')).toBe('bec')
  expect(await at('.box:left-of(#c)')).toBe('bead')
  expect(await at('.box:below(#b)')).toBe('ed')
  expect(await at('.box:above(#e)')).toBe('bac')
  expect(await at('.box:near(#a)')).toBe('db')
  expect(await at('.box:near(#a, 160)')).toBe('dbe')
  expect(await at('.box:right-of(#a, 100)')).toBe('be')
  expect(await at('.box:right-of(:text("A")):above(#e)')).toBe('bc')
  expect(await at('.box:near(#c)')).toBe('')
  await expect(page.locator('.box:right-of(#a)').first()).toHaveText('B')
  await expect(page.locator('div:not(:right-of(#a))')).toHaveCount(2)
})

test('a star keeps the part of a chain it stands on', async ({ page }) => {
  await page.setContent('<article><h2>First</h2><p>Hello</p></article><article><h2>Second</h2><p>Bye</p></article>')
  await expect(page.locator('*css=article >> text=Bye')).toHaveText('SecondBye')
  await expect(page.locator('*css=article >> css=p')).toHaveCount(2)
  await expect(page.locator('css=article >> *css=p >> text=Hello')).toHaveText('Hello')
})

test('light keeps out of shadow roots, and the other names still work', async ({ page }) => {
  await page.setContent('<div id="host"></div><p id="out" data-test="one">Out</p>')
  await page.evaluate(() => { document.querySelector('#host')!.attachShadow({ mode: 'open' }).innerHTML = '<p data-test="two">In</p>' })
  await expect(page.locator('p')).toHaveCount(2)
  await expect(page.locator('css:light=p')).toHaveText('Out')
  await expect(page.locator('data-test=two')).toHaveText('In')
  await expect(page.locator('id=out')).toHaveText('Out')
})

test('the test id attribute can change for the process', async ({ page }) => {
  await page.setContent('<b data-qa="x">QA</b><b data-testid="x">Default</b>')
  await expect(page.getByTestId('x')).toHaveText('Default')
  selectors.setTestIdAttribute('data-qa')
  try { await expect(page.getByTestId('x')).toHaveText('QA') } finally { selectors.setTestIdAttribute('data-testid') }
})
