// What Playwright added last. Agents write tests from its current docs, so these have to be here.
import { expect, test } from '@playwright/test'

const table = `<table>${['Apple', 'Banana', 'Cherry'].map((name, row) => `<tr><td>${row}</td><td>${name}</td><td>${name.length}</td></tr>`).join('')}</table>`

test('within looks inside each parent apart', async ({ page }) => {
  await page.setContent(table)
  const row = page.getByRole('row')
  await expect(page.getByRole('cell').nth(1).within(row)).toHaveText(['Apple', 'Banana', 'Cherry'])
  await expect(page.getByRole('cell').last().within(row)).toHaveText(['5', '6', '6'])
  await expect(row.locator(page.getByRole('cell').first())).toHaveText(['0', '1', '2'])
  await expect(row.locator(page.getByText('Apple').or(page.getByText('Cherry')))).toHaveCount(2)
  await expect(row.getByRole('cell').nth(1)).toHaveText('Apple')
  await expect(page.getByRole('cell').nth(1).within(row.nth(2))).toHaveText('Cherry')
})

test('an outline names elements that getByRef finds again', async ({ page }) => {
  await page.setContent('<button onclick="this.textContent = \'Saved\'">Save</button><button>Cancel</button>')
  const outline = await page.ariaSnapshot({ mode: 'ai' })
  const ref = /button "Save".*?\[ref=(e\d+)\]/.exec(outline)![1]!
  await page.getByRef(ref).click()
  await expect(page.getByRole('button').first()).toHaveText('Saved')
  await expect(page.getByRef(ref)).toHaveText('Saved')
})

test.describe('only visible elements', () => {
  test.use({ locateOnlyVisible: true })
  test('are found and counted', async ({ page }) => {
    await page.setContent('<div hidden>One</div><div>Two</div><div>Three</div><section style="height:0"><button>Go</button></section><p hidden>Gone</p>')
    await expect(page.locator('div')).toHaveCount(2)
    await expect(page.locator('div').first()).toHaveText('Two')
    await expect(page.locator('div').nth(1)).toHaveText('Three')
    await expect(page.locator('div').filter({ visible: false }).first()).toHaveText('One')
    await expect(page.locator('section').getByRole('button')).toHaveText('Go')
    await expect(page.locator('p')).toHaveCount(0)
    expect(await page.locator('div').allTextContents()).toEqual(['Two', 'Three'])
    // A method that takes a selector finds everything, as before.
    expect(await (await page.$('div'))!.textContent()).toBe('One')
    expect(await page.$$eval('div', (all) => all.length)).toBe(3)
  })
  test('count inside frames too', async ({ page }) => {
    await page.setContent('<iframe srcdoc="<b hidden>No</b><b>Yes</b>"></iframe>')
    await expect(page.frameLocator('iframe').locator('b')).toHaveText('Yes')
  })
})

test('a click told not to scroll fails when the button is out of view', async ({ page }) => {
  await page.setContent('<button id="top">Top</button><div style="height:3000px"></div><button id="low">Low</button>')
  await page.locator('#top').click({ scroll: 'none' })
  await expect(page.locator('#low').click({ scroll: 'none', timeout: 400 })).rejects.toThrow(/outside of the viewport/)
  expect(await page.evaluate(() => scrollY)).toBe(0)
  await page.locator('#low').click({ scroll: 'auto' })
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(1000)
})

test('content can bring the shadow roots along', async ({ page }) => {
  await page.setContent('<!doctype html><html lang="en"><body><div id="host"></div></body></html>')
  await page.evaluate(() => {
    const outer = document.querySelector('#host')!.attachShadow({ mode: 'open' })
    outer.innerHTML = '<p>Inside</p><section></section>'
    outer.querySelector('section')!.attachShadow({ mode: 'open' }).innerHTML = '<b>Deeper</b>'
  })
  expect(await page.content()).not.toContain('Inside')
  const whole = await page.content({ includeShadow: true })
  expect(whole).toContain('<html lang="en">')
  expect(whole).toContain('<p>Inside</p>')
  expect(whole).toContain('<b>Deeper</b>')
  expect(whole.match(/<template shadowrootmode="open"/g)).toHaveLength(2)
  await page.setContent(await page.content())
  await expect(page.locator('#host')).toHaveText('')
})

test('a step can stop itself, and knows where it stands', async ({}, info) => {
  let reached = 0
  await test.step('outer', async (step) => {
    expect(step.titlePath.slice(-2)).toEqual([info.title, 'outer'])
    await test.step('inner', async (inner) => {
      expect(inner.titlePath.slice(-3)).toEqual([info.title, 'outer', 'inner'])
      inner.skip(false)
      reached++
      inner.skip(true, 'not today')
      reached += 10
    })
  })
  expect(reached).toBe(1)
})

test('a test knows its locks', { lock: ['settings', 'mail'] }, ({}, info) => { expect(info.locks).toEqual(['settings', 'mail']) })

test('a page without JavaScript can be read, waited for and pressed', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  await page.goto('data:text/html,<noscript>No script</noscript><label><input type="checkbox">Agree</label><iframe srcdoc="<label><input type=checkbox>Inside</label>"></iframe><script>document.body.append("ran")</script>')
  expect(await page.locator('body').innerText()).toContain('No script')
  await page.getByLabel('Agree').click()
  await expect(page.getByLabel('Agree')).toBeChecked()
  await page.frameLocator('iframe').getByLabel('Inside').click()
  await expect(page.frameLocator('iframe').getByLabel('Inside')).toBeChecked()
  await expect(page.locator('body')).not.toContainText('ran')
  expect((await page.screenshot()).length).toBeGreaterThan(500)
  await context.close()
})
