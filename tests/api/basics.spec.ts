import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { chromium, test, expect } from '@playwright/test'

test('fills a field and clicks a button', async ({ page }) => {
  await page.setContent(`<label>Name <input></label><button onclick="document.querySelector('p').textContent = 'Hello ' + document.querySelector('input').value">Greet</button><p></p>`)
  await page.getByLabel('Name').fill('Ada')
  await page.getByRole('button', { name: 'Greet' }).click()
  await expect(page.locator('p')).toHaveText('Hello Ada')
})
test('keeps contexts apart', async ({ page, context, browser }) => {
  expect(context.pages()).toContain(page)
  const other = await browser.newContext()
  expect(await other.newPage()).not.toBe(page)
  await other.close()
})
test.describe('hooks', () => {
  test.describe.configure({ mode: 'default' })
  const order: string[] = []
  test.beforeAll(() => { order.push('all') })
  test.beforeEach(() => { order.push('each') })
  test.afterEach(() => { order.push('after') })
  test('first', () => { expect(order).toEqual(['all', 'each']) })
  test('second', () => { expect(order).toEqual(['all', 'each', 'after', 'each']) })
})
test('a picture shows the change made on the line before it', async ({ page }) => {
  await page.setViewportSize({ width: 40, height: 40 })
  await page.setContent('<style>body{margin:0}</style>')
  const read = await page.context().newPage()
  for (const color of ['rgb(200, 30, 40)', 'rgb(10, 180, 90)', 'rgb(40, 60, 220)', 'rgb(255, 255, 255)', 'rgb(0, 0, 0)']) {
    await page.evaluate((value) => { document.body.style.background = value }, color)
    const picture = (await page.screenshot()).toString('base64')
    expect(await read.evaluate(async (data) => { const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode(); const pen = document.createElement('canvas').getContext('2d')!; pen.drawImage(image, 0, 0); return `rgb(${[...pen.getImageData(5, 5, 1, 1).data].slice(0, 3).join(', ')})` }, picture)).toBe(color)
  }
})
test('a picture comes in the format it was asked for, or says that it can\'t', async ({ page, browserName }) => {
  await page.setContent('<h1>Hello</h1>')
  expect([...(await page.screenshot({ type: 'png' })).subarray(1, 4)]).toEqual([...Buffer.from('PNG')])
  expect([...(await page.screenshot({ type: 'jpeg' })).subarray(0, 2)]).toEqual([0xff, 0xd8])
  const webp = page.screenshot({ type: 'webp' as 'png' })
  if (browserName === 'webkit' && process.platform === 'darwin') await expect(webp).rejects.toThrow('Take a png or a jpeg')
  else expect((await webp).subarray(8, 12).toString()).toBe('WEBP')
})
test('a key press reaches a button that the page redraws while it starts', async ({ page }) => {
  await page.route('http://redraws.test/', (route) => route.fulfill({ contentType: 'text/html', body: `<main></main><output></output><script>
    const draw = () => { document.querySelector('main').innerHTML = '<button onclick="document.querySelector(\\'output\\').textContent = \\'opened\\'">Open</button>' }
    draw(); let left = 24; const again = () => { if (left--) { setTimeout(again, 8); draw() } }; setTimeout(again, 8)
  </script>` }))
  await page.goto('http://redraws.test/')
  await page.getByRole('button', { name: 'Open' }).press('Enter')
  await expect(page.locator('output')).toHaveText('opened')
})
test('a page that freezes half-way through building itself still gets the time it needs', async ({ page }) => {
  await page.route('http://freezes.test/', (route) => route.fulfill({ contentType: 'text/html', body: `<main></main><output></output><script>
    const draw = () => { document.querySelector('main').innerHTML = '<button onclick="document.querySelector(\\'output\\').textContent = left < 0 ? \\'finished\\' : \\'too early\\'">Open</button>' }
    draw(); let left = 24
    const again = () => { if (left-- > 0) { if (left === 12) { const end = performance.now() + 700; while (performance.now() < end); } setTimeout(again, 8); draw() } }
    addEventListener('load', () => setTimeout(again, 8))
  </script>` }))
  await page.goto('http://freezes.test/')
  await page.getByRole('button', { name: 'Open' }).press('Enter')
  await expect(page.locator('output')).toHaveText('finished')
})
test('a script in the page sees the page\'s own names, even one-letter ones', async ({ page }) => {
  await page.setContent('<p>hi</p><script>var a = 1, c = 2, f = 3, h = 4, p = 5, s = 6, t = 7, node = 8</script>')
  const names = () => { const w = [a, c, f, h, p, s, t, node]; return w.join() }
  expect(await page.evaluate(names)).toBe('1,2,3,4,5,6,7,8')
  expect(await page.locator('p').evaluate(names)).toBe('1,2,3,4,5,6,7,8')
  expect(await page.locator('p').evaluateAll(names)).toBe('1,2,3,4,5,6,7,8')
  expect(await (await page.locator('p').elementHandle())!.evaluate(names)).toBe('1,2,3,4,5,6,7,8')
  expect(await (await page.evaluateHandle(names)).jsonValue()).toBe('1,2,3,4,5,6,7,8')
  expect(await (await page.waitForFunction(names)).jsonValue()).toBe('1,2,3,4,5,6,7,8')
  for (const holder of [page, page.locator('p')]) expect(await holder.evaluate(() => self === window)).toBe(true)
})
declare const a: number, c: number, f: number, h: number, p: number, s: number, t: number, node: number
test('a press counts when the page draws over the spot as it goes down', async ({ page }) => {
  await page.setContent(`<button style="width:200px;height:80px">Pick</button><script>
    let presses = 0
    addEventListener('pointerdown', () => { document.title = String(++presses); const cover = document.createElement('div'); cover.style.cssText = 'position:fixed;inset:0;background:#fffc'; document.body.append(cover) }, true)
  </script>`)
  await page.getByRole('button', { name: 'Pick' }).click({ timeout: 2000 })
  expect(await page.title()).toBe('1')
})
test('Tab waits until the page has dealt with the last one', async ({ page }) => {
  // A dialog's focus trap: a guard sits past the last field, and a frame later the page moves the focus back to the first.
  await page.setContent(`<!doctype html><input id="before"><div role="dialog"><input id="first"><input id="last"><span id="guard" tabindex="0"></span></div><input id="after">
    <script>guard.onfocus = () => { guard.blur(); requestAnimationFrame(() => first.focus()) }</script>`)
  await page.locator('#first').focus()
  for (let lap = 0; lap < 10; lap++) {
    for (let step = 0; step < 3; step++) await page.keyboard.press('Tab')
    await page.keyboard.press('Shift+Tab')
    expect(await page.evaluate(() => document.activeElement!.id)).toBe('first')
  }
})
test('Enter waits until the page has drawn the row that the arrows before it highlighted', async ({ page }) => {
  // A long list draws only the rows in view: an arrow scrolls it, and the next rows arrive a frame later.
  await page.setContent(`<!doctype html><input id="search"><div id="list" style="height:100px;overflow:auto"><div style="height:4000px;position:relative" id="rows"></div></div><p id="ran"></p><script>
    let active = 0
    const draw = () => { rows.innerHTML = ''; const first = Math.floor(list.scrollTop / 20); for (let i = first; i < first + 5; i++) { const row = document.createElement('div'); row.id = 'row' + i; row.style.cssText = 'position:absolute;top:' + i * 20 + 'px'; row.textContent = 'Row ' + i; row.onclick = () => { ran.textContent = row.textContent }; rows.append(row) } }
    draw()
    list.onscroll = () => setTimeout(draw)
    search.onkeydown = ({ key }) => {
      if (key === 'ArrowDown') list.scrollTop = Math.max(0, ++active - 4) * 20
      if (key === 'Enter') document.getElementById('row' + active)?.click()
    }
  </script>`)
  await page.locator('#search').focus()
  for (let lap = 1; lap <= 5; lap++) {
    for (let step = 0; step < 12; step++) await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    expect(await page.locator('#ran').textContent()).toBe(`Row ${lap * 12}`)
  }
})
test('the next key comes after what the last input set off, also when the page does that in slices', async ({ page }) => {
  // React renders a slow list this way: a few milliseconds at a time, one message to itself per slice.
  await page.setContent(`<!doctype html><input id="search"><p id="list">all</p><p id="chosen"></p><script>
    const { port1, port2 } = new MessageChannel()
    let left = 0
    port1.onmessage = () => { for (const end = performance.now() + 4; performance.now() < end;); if (--left) port2.postMessage(0); else list.textContent = search.value }
    search.oninput = () => { left = 10; port2.postMessage(0) }
    search.onkeydown = () => { chosen.textContent = list.textContent }
  </script>`)
  const search = page.locator('#search')
  for (const word of ['one', 'two', 'three', 'four', 'five']) {
    await search.fill(word)
    await search.press('ArrowDown')
    expect(await page.locator('#chosen').textContent()).toBe(word)
  }
})
test('the next look after a resize or a wheel sees what the page did about it', async ({ page }) => {
  await page.setContent(`<body style="height:4000px"><p>wide</p><script>
    addEventListener('resize', () => requestAnimationFrame(() => { document.querySelector('p').textContent = innerWidth < 500 ? 'narrow' : 'wide' }))
    addEventListener('wheel', () => requestAnimationFrame(() => { document.querySelector('p').textContent = 'wheeled' }))
  </script>`)
  await page.setViewportSize({ width: 390, height: 800 })
  expect(await page.locator('p').textContent()).toBe('narrow')
  await page.mouse.move(100, 100)
  await page.mouse.wheel(0, 200)
  expect(await page.locator('p').textContent()).toBe('wheeled')
})
// A new page is laid out at the new size from the start, and a heavy one can take seconds to its next frame.
for (const [name, go] of [['goto', (page) => page.goto('http://size.test/next')], ['reload', (page) => page.reload()]] as [string, (page: Page) => Promise<unknown>][]) test(`a look after a resize and a ${name} waits for no frame`, async ({ page }) => {
  await page.route('http://size.test/**', (route) => route.fulfill({ contentType: 'text/html', body: '<p>Hello</p>' }))
  await page.goto('http://size.test/')
  const { driver } = page as any
  const call = driver.call.bind(driver)
  /** What Bonker asked the page in its next frame, its own look at whether the page has settled included. */
  let inFrame = 0
  driver.call = (helper: unknown, declaration: string, ...rest: unknown[]) => { if (declaration.includes('this.inFrame(')) inFrame++; return call(helper, declaration, ...rest) }
  await page.setViewportSize({ width: 390, height: 800 })
  await go(page)
  expect(await page.evaluate(() => innerWidth)).toBe(390)
  expect(inFrame).toBe(0)
  await page.setViewportSize({ width: 500, height: 800 })
  expect(await page.evaluate(() => innerWidth)).toBe(500)
  expect(inFrame).toBe(1)
})
test('a look after a resize and a goto to a part of the same page still sees what the page did about the size', async ({ page }) => {
  await page.route('http://size.test/', (route) => route.fulfill({ contentType: 'text/html', body: `<p id="part">wide</p><script>addEventListener('resize', () => requestAnimationFrame(() => { document.querySelector('p').textContent = 'narrow' }))</script>` }))
  await page.goto('http://size.test/')
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('http://size.test/#part')
  expect(await page.locator('p').textContent()).toBe('narrow')
})
test('focusing something off screen is over once the page has scrolled to it', async ({ page }) => {
  await page.setContent(`<main style="height:400px;overflow:auto"><button>Top</button><div style="height:3000px"></div><button>Far</button></main>`)
  const top = () => page.evaluate(() => document.querySelector('main')!.scrollTop)
  for (let turn = 0; turn < 20; turn++) {
    await page.getByRole('button', { name: 'Far' }).focus()
    expect(await top()).toBeGreaterThan(2000)
    await page.getByRole('button', { name: 'Top' }).focus()
    expect(await top()).toBe(0)
  }
})
test('a goto that shows no page ends at once, and the next one works', async ({ page }) => {
  const server = createServer((request, response) => {
    if (request.url === '/file') response.setHeader('content-disposition', 'attachment; filename="report.bin"')
    // WebKit before 26.7 opens an attachment it can read as a page.
    if (request.url === '/file') response.setHeader('content-type', 'application/octet-stream')
    else response.setHeader('content-type', 'text/html')
    response.end('<title>Next</title>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  page.setDefaultNavigationTimeout(5000)
  // A browser refuses port 1 before it asks for anything, and nothing listens on the second one.
  for (const url of [`${base}/file`, 'http://localhost:1/', 'http://127.0.0.1:9999/', 'http://nowhere.invalid/']) {
    const error: Error = await page.goto(url).then(() => new Error('it went through'), (error: Error) => error)
    expect(error.message).toMatch(url.endsWith('/file') ? /^page\.goto: Download is starting/ : /^page\.goto: (?!Timeout)/)
    await page.goto(`${base}/next`)
    await expect(page).toHaveTitle('Next')
  }
  server.closeAllConnections()
  server.close()
})
test('a tab icon is not one of the page\'s requests', async ({ page }) => {
  const seen: string[] = []
  page.on('request', (request) => seen.push(new URL(request.url()).pathname))
  const server = createServer((request, response) => { response.setHeader('content-type', 'text/html'); response.end('<title>Icon</title>') })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
  await page.evaluate(() => fetch('/later').then((response) => response.text()))
  expect(seen).toEqual(['/', '/later'])
  server.closeAllConnections()
  server.close()
})
test('a service worker starts in every one of many new contexts', async ({ browser }) => {
  test.skip(browser.browserType().name() !== 'chromium', 'only Chromium holds a new worker until we let it go')
  const server = createServer((request, response) => {
    const script = request.url === '/worker.js'
    response.setHeader('content-type', script ? 'text/javascript' : 'text/html')
    response.end(script ? 'self.onactivate = (event) => event.waitUntil(self.clients.claim())' : `<p>waiting</p><script>
      navigator.serviceWorker.oncontrollerchange = () => { document.querySelector('p').textContent = 'ready' }
      navigator.serviceWorker.register('/worker.js')</script>`)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const contexts = await Promise.all(Array.from({ length: 8 }, () => browser.newContext()))
  try {
    await Promise.all(contexts.map(async (context) => {
      const page = await context.newPage()
      await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
      await expect(page.locator('p')).toHaveText('ready', { timeout: 15_000 })
    }))
  } finally {
    await Promise.all(contexts.map((context) => context.close()))
    server.closeAllConnections(); server.close()
  }
})
for (const [how, next] of [['in slices, the way React does', `const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { const end = performance.now() + 5; while (performance.now() < end); grow() }; const next = () => port2.postMessage(0)`], ['on a timer', `const next = () => setTimeout(grow, 4)`]]) {
  test(`the first read of an element waits until the page has built itself ${how}`, async ({ page }) => {
    await page.route('http://slow.test/**', (route) => route.fulfill(route.request().url().endsWith('.js')
      ? { contentType: 'text/javascript', body: `let left = 15; const main = document.querySelector('main'); ${next}; const grow = () => { main.append(document.createElement('p')); if (--left) next(); else main.insertAdjacentHTML('beforeend', '<h2>Last</h2>') }; next()` }
      : { contentType: 'text/html', body: `<main></main><script type="module">import('/lazy.js')</script>` }))
    await page.goto('http://slow.test/')
    expect(await page.locator('main').evaluate((main) => main.querySelector('h2')?.textContent)).toBe('Last')
  })
}
test('the first read of an element waits for a late script that has come and not run yet', async ({ page }) => {
  // Nothing in the page tells that a module is about to run, and nothing on the network either. Each `data:` import is such a moment.
  await page.route('http://late.test/**', (route) => route.fulfill(route.request().url().endsWith('.js')
    ? { contentType: 'text/javascript', body: `for (let i = 0; i < 4; i++) await import('data:text/javascript,//' + i); document.querySelector('main').innerHTML = '<h2>Last</h2>'` }
    : { contentType: 'text/html', body: `<main></main><script type="module">import('/lazy.js')</script>` }))
  await page.goto('http://late.test/')
  expect(await page.locator('main').evaluate((main) => main.textContent)).toBe('Last')
})
test('a press into a frame waits until that is on the screen, also right behind a press on the page around it', async ({ browserName }) => {
  test.skip(browserName !== 'chromium', 'Only a frame in a process of its own loses a press, and only Chromium can be told to make one')
  const browser = await chromium.launch({ args: ['--site-per-process'] })
  for (let round = 0; round < 12; round++) {
    const page = await browser.newPage()
    await page.route(/(page|frame)\.test/, (route) => route.fulfill({ contentType: 'text/html', body: route.request().url().includes('frame.test')
      ? `<body style="margin:0"><button style="width:200px;height:60px" onclick="this.textContent = 'Pressed'">In</button>`
      : `<body style="margin:0"><button style="height:40px">Out</button><div id="box" style="position:absolute;top:50px;width:200px"><iframe src="http://frame.test/" style="display:block;border:0;width:200px;height:60px"></iframe></div>` }))
    await page.goto('http://page.test/')
    await page.getByRole('button', { name: 'Out' }).click()
    // Neither of these says that a frame lies under the point.
    if (round % 2) await page.mouse.click(100, 80); else await page.locator('#box').click()
    await expect(page.frameLocator('iframe').getByRole('button')).toHaveText('Pressed', { timeout: 1000 })
    await page.close()
  }
  await browser.close()
})
test('a press at a point waits for the frame under it, however late that draws', async ({ browserName }) => {
  test.skip(browserName !== 'chromium', 'Only a frame in a process of its own loses a press, and only Chromium can be told to make one')
  const browser = await chromium.launch({ args: ['--site-per-process'] })
  const page = await browser.newPage()
  await page.route(/(page|frame)\.test/, (route) => route.fulfill({ contentType: 'text/html', body: route.request().url().includes('frame.test')
    ? `<body style="margin:0"><button style="width:200px;height:60px" onclick="this.textContent = 'Pressed'">In</button><script>requestAnimationFrame(() => { for (const end = performance.now() + 300; performance.now() < end;); })</script>`
    : `<body style="margin:0"><div id="box" style="position:absolute;top:50px;width:200px"><iframe src="http://frame.test/" style="display:block;border:0;width:200px;height:60px"></iframe></div>` }))
  const ways = [() => page.locator('#box').click(), () => page.mouse.click(100, 80), async () => { await page.mouse.move(100, 80); await page.mouse.down(); await page.mouse.up() }]
  for (const press of [...ways, ...ways]) {
    await page.goto('http://page.test/')
    await press()
    await expect(page.frameLocator('iframe').getByRole('button')).toHaveText('Pressed', { timeout: 1000 })
  }
  await browser.close()
})
test('moving on from a page that still loads is not an error in it', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('http://busy.test/**', async (route) => {
    if (route.request().url().endsWith('.js')) return
    await route.fulfill({ contentType: 'text/html', body: `<h1>${new URL(route.request().url()).pathname}</h1><script>import('/never.js'); fetch('/never-either.js')</script>` })
  })
  for (const path of ['/a', '/b', '/c']) { await page.goto(`http://busy.test${path}`, { waitUntil: 'domcontentloaded' }); await expect(page.locator('h1')).toHaveText(path) }
  expect(errors).toEqual([])
})
test('a promise in a worker is answered as soon as it settles', async ({ page }) => {
  await page.setContent('<p>hi</p>')
  const [worker] = await Promise.all([page.waitForEvent('worker'), page.evaluate(() => { (window as any).worker = new Worker(URL.createObjectURL(new Blob(['self.ready = true']))) })])
  await worker.evaluate(() => 1)
  const from = performance.now()
  expect(await worker.evaluate(async () => { await null; return 2 })).toBe(2)
  // Firefox by itself takes five seconds to notice.
  expect(performance.now() - from).toBeLessThan(3000)
})
test('the window is as large as the viewport', async ({ page, browserName, channel }) => {
  const size = () => page.evaluate(() => [innerWidth, innerHeight, outerWidth, outerHeight])
  // WebKit draws a window frame on Windows, headless too. Firefox counts a toolbar nobody sees, under
  // Playwright as well, and each system draws it at its own height. The whole Chrome has a frame everywhere. All
  // of them add that to the outer size.
  const framed = channel === 'chromium' || browserName === 'firefox' || (browserName === 'webkit' && process.platform === 'win32')
  const expected = (width: number, height: number) => [width, height, ...(framed ? [expect.any(Number), expect.any(Number)] : [width, height])]
  expect(await size()).toEqual(expected(1280, 720))
  await page.setViewportSize({ width: 700, height: 500 })
  expect(await size()).toEqual(expected(700, 500))
})
for (const answer of ['continue', 'fulfill', 'abort'] as const) test(`${answer} on a request the page has given up is no error`, async ({ page }) => {
  await page.route('http://slow.test/', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Slow</h1>' }))
  await page.goto('http://slow.test/')
  let answered: Promise<void> | undefined
  await page.route('**/late', async (route) => {
    await page.evaluate('stop.abort()')
    await (answered = answer === 'fulfill' ? route.fulfill({ body: 'late' }) : route[answer]())
  })
  const name = await page.evaluate(`globalThis.stop = new AbortController(); fetch('/late', { signal: stop.signal }).then(() => 'came', (error) => error.name)`)
  expect(name).toBe('AbortError')
  await answered
})
test('scrolls to what is deep in elements without a box of their own', async ({ page }) => {
  await page.setContent('<div style="height:3000px"></div><section style="display:contents"><i hidden>none</i><span style="display:contents"><button>Inside</button></span></section><div style="height:3000px"></div>')
  await page.locator('section').scrollIntoViewIfNeeded()
  const top = await page.getByRole('button').evaluate((button) => button.getBoundingClientRect().top)
  expect(top).toBeGreaterThan(0)
  expect(top).toBeLessThan(720)
})
