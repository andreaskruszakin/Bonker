// A wait ends before its limit only when nothing can change the page any more. Each test here brings what it
// waits for late, in a way that could be missed, and fails when Bonker gives up before it is there.
import { expect, test } from 'bonker-browser/test'
import type { Page } from 'bonker-browser'
import { execFile } from 'node:child_process'
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { setTimeout as nap } from 'node:timers/promises'
import { Worker } from 'node:worker_threads'

const late = 700
let server: Server
let base: string
/** Pages and files by path. `slow` ones answer after a while. */
const files: Record<string, { type: string; body: string | Buffer; headers?: Record<string, string> }> = {
  '/': { type: 'text/html', body: '<!doctype html><title>x</title><h1>Hello</h1>' },
  '/refresh': { type: 'text/html', body: '<!doctype html><h1>Wait</h1>', headers: { refresh: '1; url=/done' } },
  '/done': { type: 'text/html', body: '<!doctype html><p id="late">here</p>' },
  '/slow.json': { type: 'application/json', body: '{}' },
  '/slow.js': { type: 'text/javascript', body: 'export const x = 1; window.add?.()' },
  '/slow.svg': { type: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>' },
  '/slow-done': { type: 'text/html', body: '<!doctype html><p id="late">here</p>' },
  '/worker.js': { type: 'text/javascript', body: `setTimeout(() => (self.postMessage ?? (() => {}))('x'), ${late})` },
  '/plain': { type: 'text/html', body: '<!doctype html><button disabled>Pay</button>' },
  '/slow-frame': { type: 'text/html', body: '<!doctype html><script>parent.add()</script>' },
  '/moves-on': { type: 'text/html', body: '<!doctype html><meta http-equiv="refresh" content="1; url=/slow-frame">' },
  '/frame': { type: 'text/html', body: `<script>setTimeout(() => parent.postMessage('x', '*'), ${late})</script>` },
}
test.beforeAll(async () => {
  server = createServer((request, response) => {
    const path = request.url!.split('?')[0]!
    if (path === '/events') return events(response)
    const file = files[path]
    if (!file) return void response.writeHead(404).end()
    setTimeout(() => response.writeHead(200, { 'content-type': file.type, ...file.headers }).end(file.body), path.startsWith('/slow') ? late : 0)
  })
  const events = (response: ServerResponse) => { response.writeHead(200, { 'content-type': 'text/event-stream' }).write(':\n\n'); setTimeout(() => response.write('data: x\n\n'), late) }
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
test.afterAll(() => { server.closeAllConnections(); server.close() })

const add = () => { (window as any).add = () => { const p = document.createElement('p'); p.id = 'late'; p.textContent = 'here'; document.body.append(p) } }
test.beforeEach(async ({ page }) => { await page.addInitScript(add); await page.goto(base) })
const arrives = (page: Page) => expect(page.locator('#late')).toHaveText('here', { timeout: 15_000 })

/** What a page can wait for. Each one ends in a call of `add`. */
const ways: Record<string, string> = {
  'a timer': `setTimeout(add, ${late})`,
  'a timer that sets a timer': `setTimeout(() => setTimeout(() => setTimeout(add, 300), 300), 300)`,
  'an interval': `let left = 3; const id = setInterval(() => { if (!--left) { clearInterval(id); add() } }, 300)`,
  'a slow interval': `const id = setInterval(() => { clearInterval(id); add() }, 2000)`,
  'animation frames': `let left = 60; const step = () => { if (--left) requestAnimationFrame(step); else add() }; requestAnimationFrame(step)`,
  'idle work': `const end = performance.now() + ${late}; const step = () => { if (performance.now() < end) (window.requestIdleCallback ?? setTimeout)(step); else add() }; step()`,
  'messages it posts to itself': `const { port1, port2 } = new MessageChannel(); const end = performance.now() + ${late}; port1.onmessage = () => { if (performance.now() < end) port2.postMessage(0); else add() }; port2.postMessage(0)`,
  'messages to its own window': `const end = performance.now() + ${late}; addEventListener('message', () => { if (performance.now() < end) postMessage(0, '*'); else add() }); postMessage(0, '*')`,
  'a request': `fetch('/slow.json').then((answer) => answer.json()).then(add)`,
  'an old request': `const ask = new XMLHttpRequest(); ask.onload = add; ask.open('GET', '/slow.json'); ask.send()`,
  'a request, then a timer': `fetch('/slow.json').then(() => setTimeout(add, 300))`,
  'a script': `const script = document.createElement('script'); script.type = 'module'; script.src = '/slow.js'; document.head.append(script)`,
  'a module': `import('/slow.js?2')`,
  'a picture': `const image = new Image(); image.onload = add; image.src = '/slow.svg'`,
  'a server that pushes': `new EventSource('/events').onmessage = add`,
  'a worker': `new Worker('/worker.js').onmessage = add`,
  'a frame': `addEventListener('message', add); const frame = document.createElement('iframe'); frame.src = '/frame'; document.body.append(frame)`,
  'a signal that times out': `AbortSignal.timeout(${late}).onabort = add`,
  'a task set for later': `if (window.scheduler?.postTask) scheduler.postTask(add, { delay: ${late} }); else setTimeout(add, ${late})`,
  'the end of an animation': `document.body.append(Object.assign(document.createElement('style'), { textContent: '@keyframes x { to { opacity: 0.5 } } h1 { animation: x ${late}ms }' })); addEventListener('animationend', add)`,
  'the end of a transition with a delay': `const h1 = document.querySelector('h1'); h1.style.transition = 'opacity 100ms ${late}ms'; getComputedStyle(h1).opacity; h1.style.opacity = 0.5; addEventListener('transitionend', add)`,
  'a script animation': `document.querySelector('h1').animate({ opacity: [1, 0] }, ${late}).finished.then(add)`,
  'a drawing that moves by itself': `document.body.insertAdjacentHTML('beforeend', '<svg><rect width="9" height="9"><animate attributeName="x" to="9" dur="0.7s" begin="indefinite"/></rect></svg>'); const animate = document.querySelector('animate'); animate.addEventListener('endEvent', add); animate.beginElement()`,
  'its database': `const open = indexedDB.open('x' + Math.random()); open.onupgradeneeded = () => open.result.createObjectStore('s'); open.onsuccess = () => { const end = performance.now() + ${late}; const next = () => { if (performance.now() > end) return add(); const put = open.result.transaction('s', 'readwrite').objectStore('s').put('x'.repeat(1000), 'k'); put.onsuccess = next }; next() }`,
  'a long calculation of the browser': `crypto.subtle.importKey('raw', new Uint8Array(8), 'PBKDF2', false, ['deriveBits']).then((key) => crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new Uint8Array(8), iterations: 3000000, hash: 'SHA-512' }, key, 256)).then(add)`,
  'a page that loads slowly': `location.href = '/slow-done'`,
  'a page that sends itself on': `document.head.insertAdjacentHTML('beforeend', '<meta http-equiv="refresh" content="1; url=/done">')`,
}
for (const [way, script] of Object.entries(ways)) {
  test(`waits for ${way}`, async ({ page }) => {
    await page.evaluate(`(() => { ${script} })()`)
    await arrives(page)
  })
}

/** What a frame can bring late, once it is there and looks done. `add` is the page's, `frame` the element and `inside` its window. */
const framed: Record<string, string> = {
  'a timer in it': `inside.setTimeout(add, ${late})`,
  'a timer of its own script': `inside.eval('setTimeout(() => parent.add(), ${late})')`,
  'a request in it': `inside.fetch('/slow.json').then(add)`,
  'an animation in it': `inside.document.body.animate({ opacity: [1, 0] }, ${late}).finished.then(add)`,
  'a picture in it': `const image = new inside.Image(); image.onload = add; image.src = '/slow.svg'; inside.document.body.append(image)`,
  'its database': `inside.crypto.subtle.importKey('raw', new Uint8Array(8), 'PBKDF2', false, ['deriveBits']).then((key) => inside.crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new Uint8Array(8), iterations: 3000000, hash: 'SHA-512' }, key, 256)).then(add)`,
  'messages to and fro': `const end = performance.now() + ${late}; inside.addEventListener('message', () => parent.postMessage(0, '*')); addEventListener('message', () => { if (performance.now() < end) inside.postMessage(0, '*'); else add() }); inside.postMessage(0, '*')`,
  'a worker in it': `new inside.Worker('/worker.js').onmessage = add`,
  'a server that pushes to it': `new inside.EventSource('/events').onmessage = add`,
  'another page in it': `frame.src = '/slow-frame'`,
  'a page in it that sends itself on': `frame.src = '/moves-on'`,
  'a frame in it': `const more = inside.document.createElement('iframe'); more.onload = () => more.contentWindow.setTimeout(add, ${late}); more.src = '/plain'; inside.document.body.append(more)`,
}
const withFrame = async (page: Page, src = '/plain') => {
  await page.evaluate((src) => new Promise((done) => { const frame = document.createElement('iframe'); frame.onload = done; frame.src = src; document.body.append(frame) }), src)
}
for (const [way, script] of Object.entries(framed)) {
  test(`waits for a frame and ${way}`, async ({ page }) => {
    await withFrame(page)
    await page.evaluate(`(() => { const frame = document.querySelector('iframe'), inside = frame.contentWindow; ${script} })()`)
    await arrives(page)
  })
}
test('waits for a frame from another site', async ({ page }) => {
  await page.evaluate(() => { addEventListener('message', (window as any).add) })
  await withFrame(page, `${base.replace('127.0.0.1', 'localhost')}/frame`)
  await arrives(page)
})
test('waits for a frame in a web component that nobody can look into', async ({ page }) => {
  await page.evaluate((ms) => {
    const host = document.body.appendChild(document.createElement('div'))
    const frame = document.createElement('iframe')
    frame.onload = () => { frame.contentWindow!.setTimeout((window as any).add, ms) }
    frame.src = '/plain'
    host.attachShadow({ mode: 'closed' }).append(frame)
  }, late)
  await arrives(page)
})
test('in a frame, waits for the page around it', async ({ page }) => {
  await withFrame(page)
  await page.evaluate((ms) => { setTimeout(() => { document.querySelector('iframe')!.contentDocument!.querySelector('button')!.disabled = false }, ms) }, late)
  await page.frameLocator('iframe').getByRole('button').click({ timeout: 9000 })
})
test('waits for a page whose answer says to go on', async ({ page }) => {
  await page.goto(`${base}/refresh`)
  await arrives(page)
})
test('waits for a second tab', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', 'it tells no other tab of a change in the storage they share')
  await page.evaluate(() => { addEventListener('storage', () => (window as any).add()) })
  const other = await context.newPage()
  await other.goto(base)
  await other.evaluate((ms) => { setTimeout(() => localStorage.setItem('x', 'y'), ms) }, late)
  await arrives(page)
})

/** What a test can have going while it waits. Each one ends in a change to the page. */
const starts: Record<string, (page: Page, add: () => Promise<unknown>) => unknown> = {
  'a timer': (_, add) => setTimeout(add, late),
  'a timer from a module': (_, add) => nap(late).then(add),
  'a pause of the page': (page, add) => page.waitForTimeout(late).then(add),
  'another program': (_, add) => execFile(process.execPath, ['-e', `setTimeout(() => {}, ${late})`], add),
  'a request': (_, add) => fetch(`${base}/slow.json`).then(add),
  'a thread': (_, add) => new Worker(`setTimeout(() => require('node:worker_threads').parentPort.postMessage(0), ${late})`, { eval: true }).once('message', add),
  'another page': async (page, add) => { const other = await page.context().browser()!.newPage(); await other.goto(base); await other.evaluate((ms) => new Promise((done) => setTimeout(done, ms)), late); await add(); await other.close() },
  'an event it waits for': async (page, add) => { const told = page.waitForEvent('console'); await page.evaluate((ms) => { setTimeout(() => console.log('x'), ms) }, late); await told; await add() },
}
for (const [what, start] of Object.entries(starts)) {
  test(`waits while the test has going: ${what}`, async ({ page }) => {
    const work = start(page, () => page.evaluate(() => (window as any).add()))
    await arrives(page)
    if (work instanceof Promise) await work
  })
}
test('waits for a function of the test that the page called', async ({ page }) => {
  await page.exposeFunction('ask', () => nap(late))
  await page.evaluate(() => { void (window as any).ask().then((window as any).add) })
  await arrives(page)
})
test('waits for an answer that the test holds back', async ({ page }) => {
  await page.route('**/held', async (route) => { await nap(late); await route.fulfill({ body: 'x' }) })
  await page.evaluate(() => { void fetch('/held').then((window as any).add) })
  await arrives(page)
})
test('waits for a clock that the test moves', async ({ page }) => {
  await page.clock.install()
  await page.goto(base)
  await page.evaluate(() => { setTimeout((window as any).add, 60_000) })
  await Promise.all([arrives(page), page.clock.runFor(61_000)])
})
test('a click waits for its button too', async ({ page }) => {
  await page.setContent(`<button disabled onclick="this.textContent = 'clicked'">Go</button><script>setTimeout(() => { document.querySelector('button').disabled = false }, ${late})</script>`)
  await page.getByRole('button').click()
  await expect(page.getByRole('button')).toHaveText('clicked')
})

const timed = async (work: Promise<unknown>) => { const from = performance.now(); const error: Error = await work.then(() => new Error('it passed'), (error) => error); return { ms: performance.now() - from, message: error.message } }
test('gives up at once on a page that has nothing left to do, and says so', async ({ page }) => {
  await page.setContent('<h1>Hello</h1><button disabled>Go</button>')
  for (const work of [
    () => expect(page.locator('h1')).toHaveText('Bye', { timeout: 9000 }),
    () => expect(page.locator('h1')).toBeHidden({ timeout: 9000 }),
    () => page.getByRole('button').click({ timeout: 9000 }),
    () => page.locator('h2').textContent({ timeout: 9000 }),
    () => page.waitForSelector('h2', { timeout: 9000 }),
  ]) {
    const { ms, message } = await timed(work())
    expect(message).toMatch(/(cut short|Timeout 9000ms exceeded ahead of time,) after \d+ms\. The page had no timer, request or animation left that could change it before then\./)
    expect(ms).toBeLessThan(5000)
  }
})
test('gives up at once on a page with frames of its own site that are done too', async ({ page }) => {
  await withFrame(page)
  await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<iframe srcdoc="<h1>Inside</h1>"></iframe>') })
  await expect(page.frameLocator('iframe >> nth=1').locator('h1')).toHaveText('Inside')
  for (const work of [
    () => expect(page.locator('h1')).toHaveText('Bye', { timeout: 9000 }),
    () => page.getByRole('button', { name: 'Pay' }).click({ timeout: 9000 }),
    () => page.frameLocator('iframe >> nth=0').getByRole('button').click({ timeout: 9000 }),
    () => expect(page.frameLocator('iframe >> nth=1').locator('h1')).toHaveText('Bye', { timeout: 9000 }),
  ]) {
    const { ms, message } = await timed(work())
    expect(message).toMatch(/cut short|ahead of time/)
    expect(ms).toBeLessThan(5000)
  }
})
test('gives up at once when all that is left comes after the limit', async ({ page }) => {
  await page.evaluate(() => { setTimeout((window as any).add, 60_000) })
  expect((await timed(expect(page.locator('#late')).toBeVisible({ timeout: 9000 }))).message).toContain('cut short')
})
test('gives up soon after the test is done with something of its own', async ({ page }) => {
  setTimeout(() => {}, 5000)
  const { ms, message } = await timed(expect(page.locator('h1')).toHaveText('Bye', { timeout: 15_000 }))
  expect(message).toContain('cut short')
  expect(ms).toBeGreaterThan(4500)
  expect(ms).toBeLessThan(10_000)
})
// Two contexts take turns in a worker with many tests. On a busy Windows the last one took seconds to close, and a
// check in the next test read that as something of its own.
test.describe('while the page of the test before is still being closed', () => {
  test('a test that is slow to clear up after', async ({ context }) => {
    const driver = (context as any)._driver
    const close = driver.close.bind(driver)
    driver.passOn = async () => { throw new Error('no') }
    driver.close = async () => { await nap(5000); await close() }
  })
  test('the next one gives up once that is over', async ({ page }) => {
    test.setTimeout(60_000)
    // GitHub's Windows machines have needed more than ten seconds to close it, on top of the nap.
    const { ms, message } = await timed(expect(page.locator('h1')).toHaveText('Bye', { timeout: 40_000 }))
    expect(message).toContain('cut short')
    expect(ms).toBeLessThan(35_000)
  })
})
// WebKit never answers a `goto` whose tab is closed right behind it. Left open, it read as something the test has going, and every
// wait in the worker's later tests ran its full time.
test('gives up at once after a tab was closed right behind its goto', async ({ page, context }) => {
  const other = await context.newPage()
  const going = other.goto(base).then(() => 'it got there', () => 'closed')
  await other.close()
  expect(await going).toBe('closed')
  const { ms, message } = await timed(expect(page.locator('h1')).toHaveText('Bye', { timeout: 9000 }))
  expect(message).toContain('cut short')
  expect(ms).toBeLessThan(5000)
})
// One left behind reads as something the test has going, and every wait in the worker's later tests runs its full time.
test('leaves no timer of its own behind when a page closes', async ({ context }) => {
  const timers = () => process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length
  const visit = async () => { await (await context.newPage()).close(); return timers() }
  const first = await visit()
  for (let more = 0; more < 5; more++) await visit()
  // One more or fewer is the runner's own. A timer per page would be five.
  expect(timers() - first).toBeLessThan(3)
})
test('leaves no timer behind when a page is asked whether it still answers', async ({ page }) => {
  const timers = () => process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length
  const first = timers()
  for (let more = 0; more < 5; more++) expect(await (page.mainFrame() as any)._answers(20_000)).toBe(true)
  expect(timers() - first).toBeLessThan(3)
})
// Clearing up after the test before must not count as something this one has going.
for (const nth of [1, 2, 3, 4]) test(`gives up at once in a tab that comes from the test before, ${nth}`, async ({ page }) => {
  const { ms, message } = await timed(expect(page.locator('h2')).toHaveText('Bye', { timeout: 9000 }))
  expect(message).toMatch(/cut short|ahead of time/)
  expect(ms).toBeLessThan(2500)
})
test('takes the whole time when asked to be patient', async ({ page }) => {
  test.skip(!process.env.BONKER_PATIENT, 'only with --patient')
  expect((await timed(expect(page.locator('#late')).toBeVisible({ timeout: 1000 }))).ms).toBeGreaterThan(990)
})
