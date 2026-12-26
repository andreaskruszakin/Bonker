import { expect, test, type Page } from 'bonker-browser'

// The outline an agent reads, which `page.ariaSnapshot()` doesn't share: that one follows Playwright's form to the letter.
const outline = async (page: Page, html: string) => {
  await page.setContent(`<!doctype html><body>${html}`)
  const { value } = await (page as any).main._call('function(o) { return this.snapshot(o) }', [{ value: { refs: 'usable' } }], true, performance.now() + 5000)
  return String(value).replace(/ \[ref=\w+\]/g, '').split('\n')
}

test('says a story in a layout table once, without the marks between its links', async ({ page }) => {
  expect(await outline(page, `<table><tr><td>1.</td><td></td><td><a href="#a">A title</a></td></tr><tr><td></td><td>32 points by <a href="#b">ksec</a> | <a href="#c">3 comments</a></td></tr></table>`)).toEqual([
    '- table:', '  - row:', '    - cell "1."', '    - link "A title"', '  - cell:', '    - text: 32 points by', '    - link "ksec"', '    - link "3 comments"',
  ])
})

test('keeps an empty cell under column headings, so the next one stays in its column', async ({ page }) => {
  expect(await outline(page, `<table><tr><th>Name</th><th>Phone</th><th>Email</th></tr><tr><td>Ada</td><td></td><td><a href="#a">ada@site.test</a></td></tr></table>`)).toEqual([
    '- table:', '  - row:', '    - columnheader "Name"', '    - columnheader "Phone"', '    - columnheader "Email"', '  - row:', '    - cell "Ada"', '    - cell', '    - link "ada@site.test"',
  ])
})

test('unpacks a list of single links, and leaves out one with nothing in it', async ({ page }) => {
  expect(await outline(page, `<ul><li><a href="#a">One</a></li><li><a href="#b">Two</a><ul style="visibility:hidden"></ul></li></ul>`)).toEqual(['- list:', '  - link "One"', '  - link "Two"'])
})

test('keeps what says something: a price, a rating, a state and a name of its own', async ({ page }) => {
  expect(await outline(page, `<ul aria-label="Plans"><li>Pro <button aria-pressed="true">Pick</button> -</li><li><b>★★★★☆</b> <a href="#a">9 reviews</a></li></ul><h2><a href="#b">Prices</a></h2>`)).toEqual([
    '- list "Plans":', '  - listitem:', '    - text: Pro', '    - button "Pick" [pressed]', '    - text: "-"', '  - listitem:', '    - text: "★★★★☆"', '    - link "9 reviews"', '- heading [level=2]:', '  - link "Prices"',
  ])
})
