// The list of what Bonker has and lacks is counted from both sets of types. These tests fail when it
// stops being true, and when something on the wrong side of it stays quiet.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import * as bonker from 'bonker-browser'
import { expect, test } from 'bonker-browser'

const run = promisify(execFile)
const compare = (flag: string) => run(process.execPath, ['scripts/compare-playwright.mjs', flag], { maxBuffer: 1e7 })
test.skip(({ browserName }) => browserName !== 'chromium', 'The list is the same in every browser')

test('the list of what is missing matches the code', async () => {
  const { stdout } = await compare('--check')
  expect(stdout).toMatch(/\d+\/\d+ methods/)
})

test('every method Bonker says it has is there', async () => {
  const claims: Record<string, string[]> = JSON.parse((await compare('--claims')).stdout)
  const lost: string[] = []
  for (const [name, methods] of Object.entries(claims)) {
    const type = (bonker as Record<string, any>)[name]
    if (typeof type !== 'function' || !type.prototype) continue
    for (const method of methods) if (typeof type.prototype[method] !== 'function') lost.push(`${name}.${method}`)
  }
  expect(lost).toEqual([])
  expect(Object.keys(claims).length).toBeGreaterThan(20)
})

test('what is missing says so', async ({ page, browser }) => {
  await expect(page.goto('about:blank', { signal: new AbortController().signal } as object)).rejects.toThrow('page.goto: Bonker does not have the option "signal" yet')
  expect(() => (page as any).screencast).toThrow('page.screencast is part of Playwright that Bonker does not have yet')
  await expect(browser.newContext({ clientCertificates: [{ origin: 'https://example.com' }] } as object)).rejects.toThrow('"clientCertificates"')
  await expect((async () => expect(page.locator('body')).toBeVisible({ signal: new AbortController().signal } as object))()).rejects.toThrow('expect.toBeVisible: Bonker does not have the option "signal" yet')
  // Asking for nothing is fine.
  await page.goto('about:blank', { signal: undefined } as object)
})

// Playwright takes the option here and does nothing with it.
test('strict mode holds for a query inside an element', async ({ page }) => {
  await page.setContent('<ul><li>One</li><li>Two</li></ul>')
  const list = (await page.$('ul'))!
  expect(await (await list.$('li'))!.textContent()).toBe('One')
  await expect(list.$('li', { strict: true })).rejects.toThrow(/strict mode violation/)
})
