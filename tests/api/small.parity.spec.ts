// The small things a suite leans on once in a while, on Playwright and on Bonker.
import { createServer, type Server } from 'node:http'
import { readFile, writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

let server: Server
let base = ''
let asked: { path: string; auth?: string }[] = []
test.beforeAll(async () => {
  server = createServer((request, response) => {
    const { pathname } = new URL(request.url!, 'http://x')
    asked.push({ path: pathname, auth: request.headers.authorization })
    if (pathname === '/locked') {
      const [user] = Buffer.from(request.headers.authorization?.split(' ')[1] ?? '', 'base64').toString().split(':')
      if (user !== 'ada') { response.writeHead(401, { 'www-authenticate': 'Basic realm="x"', 'content-type': 'text/html' }); return void response.end('<h1>Locked</h1>') }
    }
    if (pathname === '/slow') return void setTimeout(() => response.end('slow'), 300)
    if (pathname === '/endless') { response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename=big.bin' }); return void response.write('x'.repeat(5000)) }
    response.writeHead(200, { 'content-type': 'text/html' })
    response.end(`<!doctype html><title>${pathname}</title><h1>Hello</h1>`)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.beforeEach(() => { asked = [] })
test.afterAll(() => { server.closeAllConnections(); server.close() })

test('a login goes to its own origin, once the server asks', async ({ browser }) => {
  const context = await browser.newContext({ httpCredentials: { username: 'ada', password: 'x', origin: base } })
  const page = await context.newPage()
  await page.goto(`${base}/locked`)
  await expect(page.locator('h1')).toHaveText('Hello')
  expect((await context.request.get(`${base}/locked`)).status()).toBe(200)
  await context.close()
  const other = await browser.newContext({ httpCredentials: { username: 'ada', password: 'x', origin: 'http://other.example' } })
  const page2 = await other.newPage()
  await page2.goto(`${base}/locked`)
  await expect(page2.locator('h1')).toHaveText('Locked')
  expect((await other.request.get(`${base}/locked`)).status()).toBe(401)
  await other.close()
})

test('a locked page answers at once when nobody gave a login', async ({ page, context }) => {
  expect((await page.goto(`${base}/locked`))!.status()).toBe(401)
  await expect(page.locator('h1')).toHaveText('Locked')
  await context.setHTTPCredentials({ username: 'ada', password: 'x' })
  await page.goto(`${base}/locked`)
  await expect(page.locator('h1')).toHaveText('Hello')
})

test('a login can be sent before anyone asks', async ({ playwright }) => {
  const request = await playwright.request.newContext({ httpCredentials: { username: 'ada', password: 'x', send: 'always' } })
  expect((await request.get(`${base}/open`)).status()).toBe(200)
  expect(asked.at(-1)?.auth).toBe(`Basic ${Buffer.from('ada:x').toString('base64')}`)
  await request.dispose()
})

test('a closed page gives the reason it was closed with', async ({ page }) => {
  await page.goto(base)
  const waiting = page.waitForEvent('popup').catch((error: Error) => error.message)
  const reading = page.evaluate(() => new Promise(() => {})).catch((error: Error) => error.message)
  await page.close({ reason: 'the shop shut' })
  expect(await waiting).toContain('the shop shut')
  expect(await reading).toContain('the shop shut')
})

test('what a page said can be read back', async ({ page }) => {
  await page.goto(base)
  await page.evaluate(() => { console.log('one'); console.warn('two'); setTimeout(() => { throw new Error('three') }) })
  await expect.poll(async () => (await page.consoleMessages()).map((message) => message.text())).toEqual(['one', 'two'])
  await expect.poll(async () => (await page.pageErrors()).map((error) => error.message)).toEqual(['three'])
  expect((await page.requests()).map((request) => new URL(request.url()).pathname)).toContain('/')
})

test('storage can be read and written from the test', async ({ page }) => {
  await page.goto(base)
  await page.localStorage.setItem('plan', 'free')
  expect(await page.evaluate(() => localStorage.getItem('plan'))).toBe('free')
  expect(await page.localStorage.getItem('plan')).toBe('free')
  expect(await page.localStorage.items()).toEqual([{ name: 'plan', value: 'free' }])
  await page.localStorage.removeItem('plan')
  await page.sessionStorage.setItem('step', '2')
  await page.sessionStorage.clear()
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0])
})

test('dropping the routes can wait for the ones at work', async ({ page }) => {
  await page.goto(base)
  let ended = false
  let begin = () => {}
  const begun = new Promise<void>((done) => { begin = done })
  await page.route('**/late', async (route) => { begin(); await new Promise((done) => setTimeout(done, 300)); ended = true; await route.fulfill({ body: 'late' }) })
  const call = page.evaluate(() => fetch('/late').then((answer) => answer.text()))
  await begun
  await page.unrouteAll({ behavior: 'wait' })
  expect(ended).toBe(true)
  expect(await call).toBe('late')
})

test('a function given to a context is there in its first page and in a popup', async ({ browser }) => {
  const context = await browser.newContext()
  const heard: string[] = []
  await context.exposeFunction('tell', (text: string) => { heard.push(text); return text.length })
  const page = await context.newPage()
  await page.goto(base)
  expect(await page.evaluate(() => (window as any).tell('page'))).toBe(4)
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.evaluate(() => { window.open('/popup') })])
  await popup.waitForLoadState()
  expect(await popup.evaluate(() => (window as any).tell('popup'))).toBe(5)
  expect(heard).toEqual(['page', 'popup'])
  await context.close()
})

test('files and data can be dropped on an element', async ({ page }, info) => {
  await page.setContent('<div id="zone" style="width:200px;height:100px">Drop here</div><script>zone.ondragover = (e) => e.preventDefault(); zone.ondrop = async (e) => { e.preventDefault(); const [f] = e.dataTransfer.files; zone.textContent = f.name + ": " + await f.text() + ", " + e.dataTransfer.getData("text/plain") }</script>')
  const path = info.outputPath('note.txt')
  await writeFile(path, 'inside')
  await page.locator('#zone').drop({ files: path, data: { 'text/plain': 'and words' } })
  await expect(page.locator('#zone')).toHaveText('note.txt: inside, and words')
})

test('a download can be stopped', async ({ page }) => {
  await page.goto(base)
  const [download] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => { location.href = '/endless' })])
  await download.cancel()
  expect(await download.failure()).toBe('canceled')
})

test('signed-in state goes to a file and comes back', async ({ browser }, info) => {
  const path = info.outputPath('state.json')
  const first = await browser.newContext()
  await (await first.newPage()).goto(base)
  await first.addCookies([{ name: 'who', value: 'ada', url: base }])
  await first.storageState({ path })
  await first.close()
  expect(JSON.parse(await readFile(path, 'utf8')).cookies[0]).toMatchObject({ name: 'who', value: 'ada' })
  const second = await browser.newContext({ storageState: path })
  expect((await second.cookies(base)).map(({ value }) => value)).toEqual(['ada'])
  await second.close()
})

test('Chromium answers a protocol session, for a page and for the browser', async ({ page, browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium has one')
  const session = await page.context().newCDPSession(page)
  await session.send('Runtime.enable')
  const said = new Promise((resolve) => session.once('Runtime.consoleAPICalled', (event) => resolve(event.args[0].value)))
  await page.evaluate(() => { console.log('hi') })
  expect(await said).toBe('hi')
  expect(page.context().pages()).toHaveLength(1)
  await session.detach()
  await expect(session.send('Runtime.enable')).rejects.toThrow()
  const whole = await browser.newBrowserCDPSession()
  expect((await whole.send('Browser.getVersion')).product).toContain(browser.version())
  await whole.detach()
})

test('a locator can wait for its element to say something', async ({ page }) => {
  await page.setContent('<button aria-expanded="false">Menu</button><button style="display:none">Hidden</button>')
  await expect(page.locator('button').visible()).toHaveCount(1)
  const menu = page.locator('button').visible()
  await page.evaluate(() => { setTimeout(() => { document.querySelector('button')!.outerHTML = '<button aria-expanded="true">Menu</button>' }, 100) })
  await menu.waitForFunction((element, wanted) => element.getAttribute('aria-expanded') === wanted, 'true')
  await expect(menu.waitForFunction(() => false, undefined, { timeout: 200 })).rejects.toThrow(/Timeout 200ms exceeded/)
  await expect(menu.waitForFunction(() => { throw new Error('broken check') })).rejects.toThrow(/broken check/)
  const named = await page.locator('body > button:nth-of-type(1)').normalize()
  expect(String(named)).toMatch(/getByRole\('button', \{ name: 'Menu'/)
  await expect(named).toHaveAttribute('aria-expanded', 'true')
})

test('Chromium counts the code and the styles a page used', async ({ page, browserName }) => {
  if (browserName !== 'chromium') { await expect(page.coverage.startJSCoverage()).rejects.toThrow(); return }
  await page.route('**/*', (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/a.js') return route.fulfill({ contentType: 'text/javascript', body: 'function used() { return 1 }\nfunction never() { return 2 }\nused()' })
    if (pathname === '/a.css') return route.fulfill({ contentType: 'text/css', body: 'h1 { color: red }\nh5 { color: blue }\nh1 { margin: 0 }' })
    return route.fulfill({ contentType: 'text/html', body: '<link rel="stylesheet" href="/a.css"><h1>Hi</h1><script src="/a.js"></script><script>window.inline = 1</script>' })
  })
  await Promise.all([page.coverage.startJSCoverage(), page.coverage.startCSSCoverage()])
  await page.goto('http://covered.test/')
  const [scripts, styles] = await Promise.all([page.coverage.stopJSCoverage(), page.coverage.stopCSSCoverage()])
  const script = scripts.find(({ url }) => url.endsWith('/a.js'))!
  expect(script.source).toContain('function used()')
  expect(Object.fromEntries(script.functions.filter(({ functionName }) => functionName).map(({ functionName, ranges }) => [functionName, ranges[0]!.count]))).toEqual({ used: 1, never: 0 })
  expect(styles).toHaveLength(1)
  expect(styles[0]!.ranges.map(({ start, end }) => styles[0]!.text!.slice(start, end))).toEqual(['h1 { color: red }', 'h1 { margin: 0 }'])
  await page.coverage.startJSCoverage({ resetOnNavigation: false })
  await page.goto('http://covered.test/again')
  expect((await page.coverage.stopJSCoverage()).some(({ url }) => url.endsWith('/a.js'))).toBe(true)
})

test('a message into a frame comes from the page around it', async ({ page }) => {
  await page.setContent(`<iframe srcdoc="<script>addEventListener('message', ({ source, origin, data }) => { document.title = [data, source === parent, source === window, origin === String(parent.origin)].join() })</script>"></iframe>
    <button onclick="document.querySelector('iframe').contentWindow.postMessage('page', '*')">Send</button>`)
  const title = () => page.frames()[1]!.title()
  await page.evaluate(() => { document.querySelector('iframe')!.contentWindow!.postMessage('test', '*') })
  await expect.poll(title).toBe('test,true,false,true')
  await page.getByRole('button').click()
  await expect.poll(title).toBe('page,true,false,true')
  // A page may put its own function there.
  expect(await page.evaluate(() => { const own = () => 'own'; window.postMessage = own; return window.postMessage === own })).toBe(true)
})

// A page can draw a frame larger, smaller, turned or flipped, as a design tool does with what it shows.
const drawn: Record<string, [around: string, own: string]> = {
  'as it is': ['', ''],
  'twice as large': ['transform: scale(2); transform-origin: 0 0', ''],
  'twice as large by itself': ['', 'transform: scale(2); transform-origin: 0 0'],
  'at another width than height': ['', 'transform: scale(1.5, 0.8)'],
  'moved and half as large': ['transform: translate(120px, 40px) scale(0.5)', 'margin: 7px'],
  'turned': ['transform: rotate(20deg)', 'scale: 1.2'],
  'flipped': ['', 'transform: scaleX(-1)'],
}
for (const [name, [around, own]] of Object.entries(drawn)) test(`a click and a box in a frame that is drawn ${name}`, async ({ page }) => {
  await page.setContent(`<div style="width: 300px; height: 200px; margin: 60px; ${around}"><iframe style="border: 4px solid; padding: 3px; width: 200px; height: 100px; ${own}" srcdoc="<body style='margin: 0'><button style='position: absolute; left: 20px; top: 30px; width: 50px; height: 20px; padding: 0; border: 0'>Buy</button><script>addEventListener('mousedown', (event) => { document.title = event.target.tagName + ' ' + Math.round(event.clientX) + ' ' + Math.round(event.clientY) })</script>"></iframe></div>`)
  const button = page.frameLocator('iframe').getByRole('button')
  await button.click()
  expect(await page.frames()[1]!.title()).toMatch(/^BUTTON 4[456] (39|40|41)$/)
  // The middle of the box is the middle of the button, whichever way it is turned.
  const box = (await button.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  expect(await page.frames()[1]!.title()).toMatch(/^BUTTON 4[456] (39|40|41)$/)
  const size = { 'as it is': [50, 20], 'twice as large': [100, 40], 'twice as large by itself': [100, 40], 'at another width than height': [75, 16], 'moved and half as large': [25, 10], turned: [64.6, 43.1], flipped: [50, 20] }[name]!
  expect(Math.abs(box.width - size[0]!)).toBeLessThan(0.6)
  expect(Math.abs(box.height - size[1]!)).toBeLessThan(0.6)
})

test.describe('a page that puts its own functions in place of the browser\'s', () => {
  const nothing = (names: string[]) => { for (const name of names) for (const { prototype } of [Element, HTMLElement, SVGElement, HTMLInputElement, HTMLTextAreaElement] as any[]) if (Object.hasOwn(prototype, name)) prototype[name] = () => {} }

  test('still has its fields and buttons focused', async ({ page }) => {
    await page.setContent('<input id="a"><input id="b" value="old"><button onkeydown="this.textContent = event.key">Go</button><svg tabindex="0" width="20" height="20"><rect width="20" height="20"/></svg><div contenteditable>Words</div>')
    await page.evaluate(nothing, ['focus', 'blur', 'select'])
    await page.locator('button').focus()
    await expect(page.locator('button')).toBeFocused()
    await page.locator('#a').press('x')
    await expect(page.locator('#a')).toHaveValue('x')
    await page.locator('#b').fill('new')
    await expect(page.locator('#b')).toHaveValue('new')
    await page.locator('#b').selectText()
    await page.keyboard.type('typed')
    await expect(page.locator('#b')).toHaveValue('typed')
    await page.locator('#b').blur()
    await expect(page.locator('#b')).not.toBeFocused()
    await page.locator('svg').focus()
    await expect(page.locator('svg')).toBeFocused()
    await page.locator('div').fill('Other')
    await expect(page.locator('div')).toHaveText('Other')
    await page.locator('button').press('Enter')
    await expect(page.locator('button')).toHaveText('Enter')
  })

  test('is still scrolled to what a test clicks', async ({ page }) => {
    await page.setContent('<div style="height:3000px"></div><button onclick="this.textContent = \'Gone\'">Go</button>')
    await page.evaluate(nothing, ['scrollIntoView', 'scrollIntoViewIfNeeded'])
    await page.locator('button').click()
    await expect(page.locator('button')).toHaveText('Gone')
  })

  test('hears of a date that a test fills in, as React does', async ({ page }) => {
    await page.setContent('<input type="date"><input type="range" min="0" max="10" value="1"><output></output>')
    // React notes the value on the field itself, and takes an event for news only when the value isn't the one it noted.
    await page.evaluate(() => {
      for (const field of document.querySelectorAll('input')) {
        const { get, set } = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!
        let noted = field.value
        Object.defineProperty(field, 'value', { configurable: true, get() { return get!.call(this) }, set(value) { noted = String(value); set!.call(this, value) } })
        field.addEventListener('input', () => { if (field.value !== noted) document.querySelector('output')!.textContent += `${noted = field.value} ` })
      }
    })
    await page.locator('input').first().fill('2027-01-09')
    await page.locator('input').last().fill('7')
    await expect(page.locator('output')).toHaveText('2027-01-09 7')
  })

  test('has its own element focused as the browser would, whatever its focus() does', async ({ page }) => {
    await page.setContent('<own-field tabindex="0"></own-field><input>')
    await page.evaluate(() => customElements.define('own-field', class extends HTMLElement { override focus() { document.querySelector('input')!.focus() } }))
    await page.locator('own-field').focus()
    await expect(page.locator('own-field')).toBeFocused()
  })

  test('may have a Map, an Event and other names of its own', async ({ page }) => {
    await page.setContent(`<script>
      class Map {} class Node {} class URL {} class Element {} class Document {} class WeakMap {}
      const Set = 1, CSS = 2, JSON = 3, Error = 4
      let Range = 5, RegExp = 6, HTMLInputElement = 7
      var Event = { observe() {} }
      function MutationObserver() {}
      window.Promise = class { static resolve() { return {} } then() { return this } }
      window.getComputedStyle = () => ({})
      EventTarget.prototype.dispatchEvent = () => true
    </script>
    <h1>Title</h1><input aria-label="Name"><input type="date" aria-label="Day" oninput="heard.value += this.value"><select aria-label="Pick" onchange="heard.value += this.value"><option>a</option><option>b</option></select>
    <div style="height:3000px"></div><button onclick="heard.value += 'clicked'">Go</button><output id="heard"></output>`)
    await page.getByLabel('Name').fill('Ada')
    await page.getByLabel('Day').fill('2027-01-09')
    await page.getByLabel('Pick').selectOption('b')
    await page.getByRole('button', { name: 'Go' }).click()
    await expect(page.locator('output')).toHaveText('2027-01-09bclicked')
    await expect(page.getByLabel('Name')).toHaveValue('Ada')
    await expect(page.getByRole('heading')).toHaveText('Title')
  })
})
