// Every test here passes on Playwright too: the file imports it by name, and `bonker test` answers.
import { createServer, type Server } from 'node:http'
import { readFile } from 'node:fs/promises'
import { devices, expect, test } from '@playwright/test'

test.use({ deviceScaleFactor: 1 })
let server: Server
let base = ''
const pages: Record<string, string> = {
  '/': '<title>Home</title><h1>Home</h1><a href="/next">Next</a>',
  '/next': '<title>Next</title><h1>Next</h1>',
  '/report': '<title>Report</title><a href="/file" download>Report</a>',
  '/frame': '<title>Frames</title><iframe name="inner" src="/form"></iframe>',
  '/form': '<title>Form</title><form><label>Name <input name="name"></label><label>Size <select name="size"><option value="s">Small</option><option value="l">Large</option></select></label><label><input type="checkbox"> Agree</label><label>File <input type="file" multiple></label><button type="button" onclick="document.querySelector(\'output\').textContent = [...document.querySelector(\'[type=file]\').files].map((file) => file.name + \':\' + file.size).join()">List files</button><output></output></form>',
  '/slow': '<title>Slow</title><script>setTimeout(() => { document.body.innerHTML = "<button disabled>Pay</button>"; setTimeout(() => { document.querySelector("button").disabled = false }, 150) }, 150)</script><body></body>',
}
test.beforeAll(async () => {
  server = createServer((request, response) => {
    const url = new URL(request.url!, 'http://x')
    if (url.pathname === '/data') { response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ from: 'server', method: request.method })); return }
    if (url.pathname === '/echo') { let body = ''; request.on('data', (part) => { body += part }); request.on('end', () => { response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ body, header: request.headers['x-test'] ?? null, cookie: request.headers.cookie ?? null })) }); return }
    if (url.pathname === '/file') { response.setHeader('content-disposition', 'attachment; filename="report.txt"'); response.end('forty-two'); return }
    if (url.pathname === '/moved') { response.writeHead(302, { location: '/next' }); response.end(); return }
    if (url.pathname === '/cookie') { response.setHeader('set-cookie', 'seen=yes; Path=/'); response.setHeader('content-type', 'text/html'); response.end('<title>Cookie</title>'); return }
    const page = pages[url.pathname]
    response.statusCode = page ? 200 : 404
    response.setHeader('content-type', 'text/html')
    response.end(page ?? '<title>Missing</title>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
test.afterAll(() => { server.closeAllConnections(); server.close() })

test('goes, follows a redirect, and walks the history', async ({ page }) => {
  const response = await page.goto(`${base}/moved`)
  expect(response!.status()).toBe(200)
  expect(response!.request().redirectedFrom()!.url()).toBe(`${base}/moved`)
  await expect(page).toHaveURL(`${base}/next`)
  await page.goto(base)
  await page.getByRole('link', { name: 'Next' }).click()
  await expect(page).toHaveTitle('Next')
  await page.goBack()
  await expect(page).toHaveTitle('Home')
  await page.goForward()
  await expect(page.getByRole('heading')).toHaveText('Next')
  expect((await page.goto(`${base}/nowhere`))!.status()).toBe(404)
})
test('waits for a control that arrives late and is disabled at first', async ({ page }) => {
  await page.goto(`${base}/slow`)
  await page.getByRole('button', { name: 'Pay' }).click()
  await expect(page.getByRole('button')).toBeEnabled()
})
test('fakes, changes and blocks network answers', async ({ page }) => {
  await page.goto(base)
  const get = (path: string) => page.evaluate(async (path) => { try { const response = await fetch(path); return { status: response.status, body: await response.json() } } catch { return 'failed' } }, path)
  await page.route('**/data', (route) => route.fulfill({ status: 201, json: { from: 'test' } }))
  expect(await get('/data')).toEqual({ status: 201, body: { from: 'test' } })
  await page.unroute('**/data')
  await page.route('**/data', async (route) => { const response = await route.fetch(); await route.fulfill({ response, json: { ...(await response.json()), extra: 1 } }) })
  expect(await get('/data')).toEqual({ status: 200, body: { from: 'server', method: 'GET', extra: 1 } })
  await page.unroute('**/data')
  await page.route('**/data', (route) => route.abort())
  expect(await get('/data')).toBe('failed')
  await page.unrouteAll()
  await page.route('**/echo', (route) => route.continue({ headers: { ...route.request().headers(), 'x-test': 'added' } }))
  expect((await get('/echo') as any).body.header).toBe('added')
})
test('sees requests and answers as they happen', async ({ page }) => {
  await page.goto(base)
  const [request, response] = await Promise.all([page.waitForRequest('**/echo'), page.waitForResponse((response) => response.url().endsWith('/echo')), page.evaluate(() => fetch('/echo', { method: 'POST', body: 'hello' }).then(() => {}))])
  expect(request.method()).toBe('POST')
  expect(request.postData()).toBe('hello')
  expect(await response.json()).toMatchObject({ body: 'hello' })
})
test('works inside a frame', async ({ page }) => {
  await page.goto(`${base}/frame`)
  const inner = page.frameLocator('iframe')
  await inner.getByLabel('Name').fill('Ada')
  await expect(inner.getByLabel('Name')).toHaveValue('Ada')
  await inner.getByLabel('Size').selectOption('Large')
  await expect(inner.getByLabel('Size')).toHaveValue('l')
  await inner.getByLabel('Agree').check()
  await expect(inner.getByLabel('Agree')).toBeChecked()
  expect(page.frame('inner')!.url()).toBe(`${base}/form`)
})
test('uploads files from memory and through the chooser', async ({ page }) => {
  await page.goto(`${base}/form`)
  await page.getByLabel('File').setInputFiles([{ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('one') }, { name: 'b.txt', mimeType: 'text/plain', buffer: Buffer.from('three') }])
  await page.getByRole('button', { name: 'List files' }).click()
  await expect(page.locator('output')).toHaveText('a.txt:3,b.txt:5')
  const chooser = page.waitForEvent('filechooser')
  await page.getByLabel('File').click()
  await (await chooser).setFiles({ name: 'c.txt', mimeType: 'text/plain', buffer: Buffer.from('four') })
  await page.getByRole('button', { name: 'List files' }).click()
  await expect(page.locator('output')).toHaveText('c.txt:4')
})
test('a page hears of a chosen file once', async ({ page }) => {
  await page.setContent(`<input type="file" aria-label="File"><script>
    window.heard = []
    for (const type of ['input', 'change']) document.querySelector('input').addEventListener(type, (event) => heard.push(type + event.target.files.length))</script>`)
  const heard = () => page.evaluate(() => (window as any).heard.splice(0))
  await page.getByLabel('File').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('one') })
  expect(await heard()).toEqual(['input1', 'change1'])
  await page.getByLabel('File').setInputFiles([])
  expect(await heard()).toEqual(['input0', 'change0'])
})
test('a page with a route can still read a file', async ({ page }) => {
  await page.route('**/api/*', (route) => route.fulfill({ json: {} }))
  await page.goto(`${base}/form`)
  await page.getByLabel('File').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('some text') })
  const read = page.evaluate(async () => {
    const file = document.querySelector<HTMLInputElement>('input[type=file]')!.files![0]!
    const reader = new FileReader()
    const loaded = new Promise((resolve) => { reader.onload = () => resolve(reader.result) })
    reader.readAsText(file)
    return [await file.text(), await file.slice(0, 4).text(), await loaded, await new Blob(['made here']).text()]
  })
  expect(await Promise.race([read, new Promise((resolve) => setTimeout(resolve, 5000, 'never read'))])).toEqual(['some text', 'some', 'some text', 'made here'])
})
test('downloads', async ({ page }) => {
  await page.goto(`${base}/report`)
  const waiting = page.waitForEvent('download')
  await page.getByText('Report').click()
  const download = await waiting
  expect(download.suggestedFilename()).toBe('report.txt')
  expect(await readFile((await download.path())!, 'utf8')).toBe('forty-two')
})
test('extra headers of a context are replaced as a whole', async ({ browser }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { 'x-first': '1' } })
  const page = await context.newPage()
  const sent = async () => { const response = await page.goto(`${base}/next`); const headers = await response!.request().allHeaders(); return [headers['x-first'], headers['x-second']] }
  expect(await sent()).toEqual(['1', undefined])
  await context.setExtraHTTPHeaders({ 'x-second': '2' })
  expect(await sent()).toEqual([undefined, '2'])
  await context.close()
})
test('answers dialogs, inside a click handler too', async ({ page }) => {
  await page.setContent('<button onclick="this.textContent = confirm(\'Sure?\') ? prompt(\'Name?\', \'x\') : \'no\'">Ask</button>')
  const seen: string[] = []
  page.on('dialog', (dialog) => { seen.push(`${dialog.type()}:${dialog.message()}`); void (dialog.type() === 'prompt' ? dialog.accept('Zed') : dialog.accept()) })
  await page.getByRole('button').click()
  await expect(page.getByRole('button')).toHaveText('Zed')
  expect(seen).toEqual(['confirm:Sure?', 'prompt:Name?'])
})
test('a dialog nobody listens for is dismissed', async ({ page }) => {
  await page.setContent('<button onclick="this.textContent = String(confirm(\'Sure?\'))">Ask</button>')
  await page.getByRole('button').click()
  await expect(page.getByRole('button')).toHaveText('false')
})
test('follows a popup', async ({ page }) => {
  await page.goto(base)
  await page.setContent(`<a href="${base}/next" target="_blank">Open</a><button onclick="window.open('${base}/form')">Window</button>`)
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByText('Open').click()])
  await expect(popup).toHaveTitle('Next')
  const [second] = await Promise.all([page.context().waitForEvent('page'), page.getByText('Window').click()])
  await second.waitForLoadState()
  expect(await second.title()).toBe('Form')
  expect(page.context().pages()).toHaveLength(3)
})
test('owns the clock', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-01-01T10:00:00Z') })
  await page.goto(base)
  await page.setContent('<output></output><script>setTimeout(() => { document.querySelector("output").textContent = "due" }, 60_000)</script>')
  await expect(page.locator('output')).toHaveText('')
  await page.clock.fastForward('01:00')
  await expect(page.locator('output')).toHaveText('due')
  await page.clock.pauseAt(new Date('2026-01-01T12:00:00Z'))
  expect(await page.evaluate(() => new Date().toISOString())).toBe('2026-01-01T12:00:00.000Z')
  await page.clock.setFixedTime(new Date('2030-05-05T00:00:00Z'))
  expect(await page.evaluate(() => Date.now())).toBe(Date.parse('2030-05-05T00:00:00Z'))
})
test('keeps cookies and storage, and hands them to another context', async ({ page, context, browser }) => {
  await page.goto(`${base}/cookie`)
  await page.evaluate(() => localStorage.setItem('theme', 'dark'))
  await context.addCookies([{ name: 'mine', value: '1', url: base }])
  expect((await context.cookies()).map(({ name, value }) => `${name}=${value}`).sort()).toEqual(['mine=1', 'seen=yes'])
  const state = await context.storageState()
  const other = await browser.newContext({ storageState: state })
  const second = await other.newPage()
  await second.goto(base)
  expect(await second.evaluate(() => [document.cookie.split('; ').sort().join(), localStorage.getItem('theme')])).toEqual(['mine=1,seen=yes', 'dark'])
  await other.close()
  await context.clearCookies()
  expect(await context.cookies()).toEqual([])
})
test('requests without a page share the context cookies', async ({ page, request }) => {
  const answer = await request.post(`${base}/echo`, { data: { a: 1 }, headers: { 'x-test': 'yes' } })
  await expect(answer).toBeOK()
  expect(await answer.json()).toMatchObject({ body: '{"a":1}', header: 'yes' })
  await page.goto(`${base}/cookie`)
  expect(await (await page.request.get(`${base}/echo`)).json()).toMatchObject({ cookie: 'seen=yes' })
})
test('listens to the console and to errors', async ({ page }) => {
  const heard: string[] = []
  page.on('console', (message) => heard.push(`${message.type()}:${message.text()}`))
  page.on('pageerror', (error) => heard.push(`error:${error.message}`))
  await page.setContent('<script>console.log("one", 2); console.warn("careful"); setTimeout(() => { throw new Error("broke") }, 0)</script>')
  await expect.poll(() => heard).toEqual(['log:one 2', 'warning:careful', 'error:broke'])
})
test('keyboard: shortcuts, selection and typing', async ({ page, browserName }) => {
  // In Firefox on a Mac, End does nothing in a text field and Shift+Home swallows what is typed next.
  const [end, backToStart] = browserName === 'firefox' && process.platform === 'darwin' ? ['Meta+ArrowRight', 'Meta+Shift+ArrowLeft'] : ['End', 'Shift+Home']
  await page.setContent('<input value="hello world"><p></p><script>addEventListener("keydown", (event) => { if (event.key !== "Shift" && event.key !== "Control") document.querySelector("p").textContent += [event.ctrlKey && "ctrl", event.shiftKey && "shift", event.key].filter(Boolean).join("+") + " " })</script>')
  const input = page.getByRole('textbox')
  await input.focus()
  await page.keyboard.press(end)
  await page.keyboard.press(backToStart)
  await page.keyboard.type('Hi!')
  await expect(input).toHaveValue('Hi!')
  await page.keyboard.press('Control+Shift+K')
  await expect(page.locator('p')).toContainText('ctrl+shift+K')
  await input.pressSequentially('é日')
  await expect(input).toHaveValue('Hi!é日')
  await input.press('ControlOrMeta+A')
  await page.keyboard.type('Bye')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Backspace')
  await expect(input).toHaveValue('Be')
  await input.clear()
  await expect(input).toBeEmpty()
})
test('mouse: drag, wheel, right click and double click', async ({ page }) => {
  await page.setContent(`<style>body{margin:0;height:3000px}#box{position:absolute;left:10px;top:10px;width:50px;height:50px;background:red}</style><div id="box"></div><output></output><script>
    const box = document.getElementById('box'); let from; const log = (text) => { document.querySelector('output').textContent += text + ' ' }
    box.onpointerdown = (event) => { from = [event.clientX - box.offsetLeft, event.clientY - box.offsetTop]; box.setPointerCapture(event.pointerId) }
    box.onpointermove = (event) => { if (from) { box.style.left = event.clientX - from[0] + 'px'; box.style.top = event.clientY - from[1] + 'px' } }
    box.onpointerup = () => { from = undefined }
    box.oncontextmenu = (event) => { event.preventDefault(); log('right') }
    box.ondblclick = () => log('double')</script>`)
  await page.mouse.move(30, 30)
  await page.mouse.down()
  await page.mouse.move(130, 80, { steps: 5 })
  await page.mouse.up()
  expect(await page.locator('#box').boundingBox()).toEqual({ x: 110, y: 60, width: 50, height: 50 })
  await page.locator('#box').click({ button: 'right' })
  await page.locator('#box').dblclick()
  await expect(page.locator('output')).toHaveText('right double')
  await page.mouse.wheel(0, 400)
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(400)
})
test('a flick is still moving when it lets go, on a page that is slow to draw', async ({ page }) => {
  // A sheet or a carousel takes a pause before the release for a change of mind, and springs back.
  await page.setContent(`<body style="margin:0;height:100vh"><script>
    window.log = []
    let frames = 0
    const draw = () => { frames++; const end = performance.now() + 25; while (performance.now() < end); requestAnimationFrame(draw) }
    requestAnimationFrame(draw)
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) addEventListener(type, () => log.push([type, frames]))</script>`)
  const waited: number[] = []
  for (let round = 0; round < 8; round++) {
    await page.mouse.move(100, 100)
    await page.mouse.down()
    await page.mouse.move(100, 160, { steps: 3 })
    await page.mouse.up()
    const log = await page.evaluate(() => (window as any).log.splice(0) as [string, number][])
    waited.push(log.at(-1)![1] - log.at(-2)![1])
  }
  // What it usually is. Firefox stops for some frames now and then, on Playwright too.
  expect(waited.sort((a, b) => a - b)[5], waited.join(' ')).toBeLessThanOrEqual(2)
})
test('a page that never stops drawing can still be used', async ({ page }) => {
  // What a shader does without a graphics card. WebKit gives such a page no timers and no messages.
  await page.setContent(`<button onclick="this.nextSibling.textContent = +this.nextSibling.textContent + 1">Add</button><p>0</p><input><script>
    const draw = () => { const end = performance.now() + 20; while (performance.now() < end); requestAnimationFrame(draw) }
    requestAnimationFrame(draw)</script>`)
  for (let round = 1; round <= 4; round++) {
    await page.getByRole('button').click({ timeout: 3000 })
    await expect(page.locator('p')).toHaveText(String(round))
    await page.getByRole('textbox').fill(`text ${round}`)
    expect(await page.getByRole('textbox').inputValue()).toBe(`text ${round}`)
  }
})
test('a click scrolls only what has to move, and puts the target in the middle of it', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 400 })
  await page.setContent(`<!doctype html><style>body{margin:0;height:3000px}button{display:block;height:20px;margin:0;padding:0;border:0}#list{position:absolute;top:100px;height:200px;width:200px;overflow:auto}</style>
    <button>Here</button><div id="list"><div style="height:600px"></div><button>Row</button><div style="height:600px"></div></div><button style="position:absolute;top:1500px">Below</button>`)
  const at = () => page.evaluate(() => [scrollY, document.getElementById('list')!.scrollTop])
  await page.getByText('Here').click()
  expect(await at()).toEqual([0, 0])
  await page.getByText('Row').click()
  expect(await at()).toEqual([0, 510])
  await page.getByText('Row').click()
  expect(await at()).toEqual([0, 510])
  await page.getByText('Below').click()
  expect(await at()).toEqual([1310, 510])
})
test('HTML drag and drop', async ({ page }) => {
  await page.setContent(`<div id="a" draggable="true" style="width:80px;height:40px;background:#aaa">Card</div><div id="b" style="margin-top:60px;width:160px;height:80px;background:#ddd">Drop here</div><script>
    a.ondragstart = (event) => event.dataTransfer.setData('text', 'card'); b.ondragover = (event) => event.preventDefault(); b.ondrop = (event) => { event.preventDefault(); b.textContent = 'got ' + event.dataTransfer.getData('text') }</script>`)
  await page.locator('#a').dragTo(page.locator('#b'))
  await expect(page.locator('#b')).toHaveText('got card')
})
test('strict: two matches is an error, and first, nth and filter choose', async ({ page }) => {
  await page.setContent('<ul><li>One <button>Add</button></li><li>Two <button>Add</button></li><li hidden>Three</li></ul>')
  const add = page.getByRole('button', { name: 'Add' })
  await expect(add.click({ timeout: 500 })).rejects.toThrow(/strict mode violation/)
  await expect(page.getByRole('listitem')).toHaveCount(2)
  await expect(page.locator('li')).toHaveText(['One Add', 'Two Add', 'Three'])
  await expect(page.getByRole('listitem').filter({ hasText: 'Two' }).getByRole('button')).toBeVisible()
  await expect(page.getByRole('listitem').filter({ has: page.getByText('One') })).toHaveCount(1)
  expect(await page.locator('li').nth(1).locator('button').evaluate((button) => button.parentElement!.firstChild!.textContent!.trim())).toBe('Two')
})
test('looks into shadow roots', async ({ page }) => {
  await page.setContent('<x-card></x-card><script>customElements.define("x-card", class extends HTMLElement { connectedCallback() { this.attachShadow({ mode: "open" }).innerHTML = "<button>Inside</button>"; this.shadowRoot.querySelector("button").onclick = (event) => { event.target.textContent = "Pressed" } } })</script>')
  await page.getByRole('button', { name: 'Inside' }).click()
  await expect(page.locator('x-card button')).toHaveText('Pressed')
})
test('calls back into the test', async ({ page }) => {
  await page.exposeFunction('add', (a: number, b: number) => a + b)
  await page.goto(base)
  expect(await page.evaluate(() => (window as any).add(2, 3))).toBe(5)
  await page.addInitScript(() => { (window as any).early = 'yes' })
  await page.reload()
  expect(await page.evaluate(() => (window as any).early)).toBe('yes')
})
test('passes values both ways without losing their kind', async ({ page }) => {
  const value = { date: new Date(0), list: [1, undefined, null, Number.NaN, -0, Infinity], map: { deep: [{ a: 'b' }] }, big: 12n, pattern: /a.b/gi }
  expect(await page.evaluate((given) => given, value)).toEqual(value)
  const handle = await page.evaluateHandle(() => ({ secret: 7 }))
  expect(await page.evaluate((one) => one.secret, handle)).toBe(7)
  await expect(page.evaluate(() => { throw new Error('from the page') })).rejects.toThrow('from the page')
})
test('dark, reduced motion, size and language', async ({ page, browser }) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  expect(await page.evaluate(() => [matchMedia('(prefers-color-scheme: dark)').matches, matchMedia('(prefers-reduced-motion: reduce)').matches])).toEqual([true, true])
  await page.setViewportSize({ width: 500, height: 400 })
  expect(await page.evaluate(() => [innerWidth, innerHeight])).toEqual([500, 400])
  const context = await browser.newContext({ locale: 'de-DE', timezoneId: 'Asia/Tokyo', userAgent: 'Mine/1' })
  const other = await context.newPage()
  expect(await other.evaluate(() => [navigator.language, Intl.DateTimeFormat().resolvedOptions().timeZone, navigator.userAgent, (1.5).toLocaleString()])).toEqual(['de-DE', 'Asia/Tokyo', 'Mine/1', '1,5'])
  await context.close()
})
test('a phone has touch, a small screen and its own density', async ({ browser }) => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone 15']
  const context = await browser.newContext(phone)
  const page = await context.newPage()
  await page.goto(base)
  await page.setContent('<meta name="viewport" content="width=device-width"><button ontouchend="this.textContent = \'Tapped\'">Tap</button>')
  await page.getByRole('button').tap()
  await expect(page.getByRole('button')).toHaveText('Tapped')
  expect(await page.evaluate(() => [innerWidth, devicePixelRatio, matchMedia('(hover: none)').matches])).toEqual([393, 3, true])
  await context.close()
})
test('pictures: window, whole page, element, clip and format', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 300 })
  await page.setContent('<style>body{margin:0}</style><div style="height:900px;background:linear-gradient(red,blue)"></div><p style="position:absolute;left:20px;top:500px;width:60px;height:30px;margin:0;background:lime"></p>')
  const size = (file: Buffer) => [file.readUInt32BE(16), file.readUInt32BE(20)]
  expect(size(await page.screenshot())).toEqual([400, 300])
  expect(size(await page.screenshot({ fullPage: true }))).toEqual([400, 900])
  expect(size(await page.locator('p').screenshot())).toEqual([60, 30])
  expect(size(await page.screenshot({ clip: { x: 10, y: 10, width: 50, height: 40 } }))).toEqual([50, 40])
  expect((await page.screenshot({ type: 'jpeg', quality: 60 })).subarray(0, 2).toString('hex')).toBe('ffd8')
})
test('web assertions wait, and can be turned round', async ({ page }) => {
  await page.setContent('<p class="a b" data-x="1" style="color: rgb(1, 2, 3)">Hello <b>there</b></p><input aria-label="Email" disabled>')
  const line = page.locator('p')
  await expect(line).toHaveText('Hello there')
  await expect(line).toHaveAttribute('data-x', '1')
  await expect(line).toHaveCSS('color', 'rgb(1, 2, 3)')
  // The change starts after the first looks, so a slow machine can't miss them.
  await page.evaluate(() => { setTimeout(() => { const line = document.querySelector('p')!; line.textContent = 'Later'; line.classList.add('done') }, 200) })
  await expect(line).toHaveText('Later')
  await expect(line).toHaveClass(/done/)
  await expect(line).not.toContainText('Hello')
  await expect(page.getByLabel('Email')).toBeDisabled()
  await expect(page.getByLabel('Email')).toHaveAccessibleName('Email')
  await expect(page.getByLabel('Email')).not.toBeFocused()
  await expect(page.locator('nothing')).toBeHidden()
  await expect(async () => { expect(await line.textContent()).toBe('Later') }).toPass()
})
test('locators by text, label, placeholder, title, alt and test id', async ({ page }) => {
  await page.setContent('<label for="i">User  name</label><input id="i" placeholder="Your name" title="Name"><img alt="Logo" src="data:,"><span data-testid="total">$12</span><a href="#">Read <i>more</i></a>')
  for (const locator of [page.getByLabel('user name'), page.getByPlaceholder('Your name'), page.getByTitle('Name')]) await expect(locator).toHaveId('i')
  await expect(page.getByAltText('logo')).toHaveCount(1)
  await expect(page.getByTestId('total')).toHaveText('$12')
  await expect(page.getByText('Read more')).toHaveRole('link')
  await expect(page.getByText(/^\$\d+$/)).toBeVisible()
  await expect(page.locator('text=more >> xpath=..')).toHaveAttribute('href', '#')
  await expect(page.locator('a:has-text("more")').or(page.getByRole('alert'))).toHaveCount(1)
})
test('soft assertions and steps', async ({ page }) => {
  await page.setContent('<h1>Hi</h1>')
  const answer = await test.step('reads the heading', async () => page.getByRole('heading').textContent())
  expect.soft(answer).toBe('Hi')
  expect(test.info().errors).toHaveLength(0)
  expect({ a: 1, b: [1, 2], c: 'text' }).toEqual({ a: expect.any(Number), b: expect.arrayContaining([2]), c: expect.stringMatching(/te/) })
  expect(() => { throw new TypeError('no') }).toThrow(TypeError)
})
