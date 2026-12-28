// A context is passed on from one test to the next after it is cleared, because its process has compiled the site's
// scripts by then. Two contexts take turns, so what a test leaves behind would show up in the test
// after the next. Each group here makes one kind of mess, and then looks for it in the four tests behind it.
// A worker with few tests has one context for all of them, so the last tests here run the groups again in twos.
import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect, firefox, test as base, webkit, type BrowserContext, type Page } from 'bonker-browser/test'

type Site = { url: string; other: string; asked: { path: string; headers: IncomingHttpHeaders }[]; slow: (() => void)[] }
const test = base.extend<{}, { site: Site }>({
  site: [async ({}, use) => {
    const asked: Site['asked'] = []
    const slow: Site['slow'] = []
    const server: Server = createServer((request, response) => {
      const path = request.url!
      asked.push({ path, headers: request.headers })
      if (path === '/late-cookie') { slow.push(() => { response.setHeader('set-cookie', 'late=beacon; path=/; max-age=3600'); response.end('ok') }); return }
      if (path === '/private') { if (!request.headers.authorization) { response.writeHead(401, { 'www-authenticate': 'Basic realm="x"' }); response.end('no'); return } response.writeHead(200, { 'content-type': 'text/html' }); response.end('<h1>Welcome</h1>'); return }
      if (path === '/kept.css') { response.writeHead(200, { 'content-type': 'text/css', 'cache-control': 'max-age=3600' }); response.end('body { color: rgb(1, 2, 3) }'); return }
      if (path === '/sw.js') { response.writeHead(200, { 'content-type': 'text/javascript' }); response.end('self.addEventListener("activate", (event) => event.waitUntil(clients.claim())); self.addEventListener("fetch", (event) => { if (event.request.url.endsWith("/from-worker")) event.respondWith(new Response("worker")) })'); return }
      if (path === '/shared.js') { response.writeHead(200, { 'content-type': 'text/javascript' }); response.end('let n = 0; onconnect = ({ ports: [port] }) => port.postMessage(++n)'); return }
      if (path === '/file') { response.writeHead(200, { 'content-disposition': 'attachment; filename=a.txt' }); response.end('a'); return }
      response.writeHead(200, { 'content-type': 'text/html' })
      response.end(path === '/styled' ? '<link rel="stylesheet" href="/kept.css"><p>Styled</p>' : '<!doctype html><title>Site</title><p>Here</p><a href="/visited">Been there</a>')
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    await use({ url: `http://127.0.0.1:${port}`, other: `http://localhost:${port}`, asked, slow })
    server.closeAllConnections()
    server.close()
  }, { scope: 'worker' }],
})
test.describe.configure({ mode: 'default' })
/** How many contexts a worker is expected to use. The runs that the last tests start say so. */
const contexts = Number(process.env.CONTEXTS ?? 2)

/** Everything a page can find out about the tests before it. */
async function traces(page: Page, context: BrowserContext, site: Site) {
  const start = { url: page.url(), pages: context.pages().length, workers: context.serviceWorkers().length, cookies: await context.cookies() }
  const from = site.asked.length
  const seen: unknown[] = []
  for (const url of [site.url, site.other]) {
    await page.goto(`${url}/look`)
    // WebKit on Windows can't be asked about permissions.
    seen.push(await page.evaluate(async () => ({
      cookie: document.cookie, local: { ...localStorage }, session: { ...sessionStorage }, name: window.name, length: history.length > 2 ? 'long' : 'short', referrer: document.referrer,
      databases: (await indexedDB.databases()).map(({ name }) => name), caches: await caches.keys(), workers: (await navigator.serviceWorker.getRegistrations()).length,
      files: await (async () => { const names: string[] = []; const folder: any = await navigator.storage.getDirectory().catch(() => undefined); if (folder) for await (const name of folder.keys()) names.push(name); return names })(),
      location: await navigator.permissions.query({ name: 'geolocation' }).then(({ state }) => state, () => 'prompt'), online: navigator.onLine, ours: [typeof (window as any).fromBefore, typeof (window as any).bound],
      width: innerWidth, dark: matchMedia('(prefers-color-scheme: dark)').matches, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, year: new Date().getFullYear() > 2020,
    })))
  }
  await page.goto('about:blank')
  // The browser may still fetch the icon of the page before.
  return { ...start, seen, headers: site.asked.slice(from).filter(({ path, headers }) => path !== '/favicon.ico' && (headers.cookie || headers.authorization || headers['x-before'])).map(({ path }) => path) }
}
const nothing = {
  cookie: '', local: {}, session: {}, name: '', length: 'short', referrer: '', databases: [], caches: [], workers: 0, files: [], location: 'prompt', online: true, ours: ['undefined', 'undefined'], width: 1280, dark: false, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, year: true,
}
/** The empty page a tab starts with counts as a step back, except in Firefox. */
const first = (browserName: string) => ({ url: 'about:blank', pages: 1, workers: 0, cookies: [], seen: [nothing, { ...nothing, length: browserName === 'firefox' ? 'short' : 'long' }], headers: [] })

const messes: Record<string, (page: Page, context: BrowserContext, site: Site) => Promise<unknown>> = {
  'fills every kind of storage on two sites': async (page, context, { url, other }) => {
    for (const site of [url, other]) {
      await page.goto(site)
      await page.evaluate(async () => {
        document.cookie = 'fromPage=1; max-age=3600'
        localStorage.setItem('local', '1'); sessionStorage.setItem('session', '1'); window.name = 'before'
        history.pushState({}, '', '#one'); history.pushState({}, '', '#two')
        await new Promise<void>((resolve) => { const open = indexedDB.open('before', 1); open.onupgradeneeded = () => open.result.createObjectStore('store'); open.onsuccess = () => { open.result.close(); resolve() } })
        await (await caches.open('before')).put('/x', new Response('x'))
        // WebKit has no folder of files in a private window.
        await navigator.storage.getDirectory().then((folder) => folder.getFileHandle('before.txt', { create: true }), () => {})
      })
    }
    await context.addCookies([{ name: 'fromTest', value: '1', url }])
  },
  'changes every setting of its context': async (page, context, { url }) => {
    await context.addInitScript(() => { (window as any).fromBefore = 1 })
    await context.exposeFunction('bound', () => 1)
    await context.setExtraHTTPHeaders({ 'x-before': '1' })
    await context.route('**/look', (route) => route.fulfill({ body: 'routed' }))
    await context.setGeolocation({ latitude: 1, longitude: 1 })
    await page.setViewportSize({ width: 400, height: 400 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.clock.install({ time: new Date('2001-01-01') })
    await page.goto(url)
  },
  'grants a permission and goes offline': async (page, context, { url }) => { await context.grantPermissions(['geolocation']); await page.goto(url); await context.setOffline(true) },
  'keeps writing until the very end': async (page, _, { url }) => {
    await page.goto(url)
    await page.evaluate(() => {
      const write = (key: string) => { localStorage.setItem(key, 'late'); document.cookie = `${key}=late; max-age=3600`; const open = indexedDB.open('late', 1); open.onupgradeneeded = () => open.result.createObjectStore('store') }
      setInterval(() => write('interval'), 0)
      const loop = () => { write('frame'); requestAnimationFrame(loop) }
      loop()
      for (const name of ['pagehide', 'unload', 'beforeunload']) window.addEventListener(name, () => write(name))
      document.addEventListener('visibilitychange', () => write('visibility'))
      void (async () => { for (;;) { write('promise'); await new Promise((go) => setTimeout(go)) } })()
    })
    await page.waitForFunction(() => localStorage.promise === 'late')
  },
  // Both requests go on when their page is gone, so their cookies arrive in the middle of a later test.
  ...Object.fromEntries([60, 120, 250, 500].map((ms) => [`asks for a cookie that comes ${ms} ms after it has ended`, async (page: Page, _: unknown, { url, slow }: Site) => {
    await page.goto(url)
    await page.evaluate(() => { navigator.sendBeacon('/late-cookie'); void fetch('/late-cookie', { keepalive: true, method: 'POST' }) })
    await expect.poll(() => slow.length).toBe(2)
    const answers = slow.splice(0)
    setTimeout(() => { for (const answer of answers) answer() }, ms)
  }])),
  'says goodbye to the server from every page it leaves': async (page, _, { url, slow }) => {
    await page.goto(url)
    await page.evaluate(() => { addEventListener('pagehide', () => navigator.sendBeacon('/late-cookie')) })
    await page.goto(`${url}/look`)
    await expect.poll(() => slow.length).toBe(1)
    const answers = slow.splice(0)
    setTimeout(() => { for (const answer of answers) answer() }, 100)
  },
  'starts a worker that answers for the site': async (page, _, { url }) => {
    await page.goto(url)
    await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready })
    await expect.poll(() => page.evaluate(() => fetch('/from-worker').then((answer) => answer.text()))).toBe('worker')
  },
  'shares a worker between tabs': async (page, context, { url }) => {
    for (const tab of [page, await context.newPage()]) { await tab.goto(url); expect(await tab.evaluate(() => new Promise((resolve) => { new SharedWorker('/shared.js').port.onmessage = ({ data }) => resolve(data) }))).toBeGreaterThan(0) }
  },
  'opens windows and leaves them': async (page, _, { url }) => { await page.goto(url); const opened = page.waitForEvent('popup'); await page.evaluate(() => { window.open('/look') }); await opened },
  'leaves a dialog open': async (page, _, { url }) => { page.on('dialog', () => {}); await page.goto(url); const opened = page.waitForEvent('dialog'); await page.evaluate(() => { setTimeout(() => alert('open')) }); await opened },
  'leaves the page in an endless loop': async (page, _, { url }) => { await page.goto(url); await page.evaluate(() => { localStorage.left = '1'; setTimeout(() => { for (;;); }, 20) }) },
  'closes its page': async (page, _, { url }) => { await page.goto(url); await page.evaluate(() => { localStorage.left = '1' }); await page.close() },
  'closes its context': async (_, context) => { await context.close() },
  'downloads a file': async (page, _, { url }) => { await page.goto(url); const download = page.waitForEvent('download'); await page.evaluate(() => { location.href = '/file' }); await (await download).path() },
  'asks the browser not to leave': async (page, _, { url }) => { await page.goto(url); await page.evaluate(() => { addEventListener('beforeunload', (event) => event.preventDefault()) }); await page.locator('p').click() },
}
for (const [name, make] of Object.entries(messes)) test.describe(`after a test that ${name}`, () => {
  test('the mess', async ({ page, context, site }) => { await make(page, context, site) })
  for (const nth of [1, 2, 3, 4]) test(`test ${nth} sees a new context`, async ({ page, context, site, browserName }) => { expect(await traces(page, context, site)).toEqual(first(browserName)) })
})

test.describe('a site that asks who it is', () => {
  test('signs in', async ({ page, site }) => { await page.goto(site.url.replace('//', '//me:secret@') + '/private'); await expect(page.locator('h1')).toHaveText('Welcome') })
  // The whole Chrome shows no page at all when its login box goes unanswered.
  for (const nth of [1, 2, 3]) test(`is asked again, ${nth}`, async ({ page, site }) => { expect(await page.goto(`${site.url}/private`).then((answer) => String(answer!.status()), (error) => error.message)).toMatch(/^401$|ERR_INVALID_AUTH_CREDENTIALS/) })
})
test.describe('a file the browser may keep', () => {
  for (const nth of [1, 2, 3, 4]) test(`is asked for in every test, ${nth}`, async ({ page, site }) => {
    const from = site.asked.length
    for (const url of [site.url, site.other]) {
      await page.goto(`${url}/styled`)
      await expect(page.locator('p')).toHaveCSS('color', 'rgb(1, 2, 3)')
    }
    expect(site.asked.slice(from).filter(({ path }) => path === '/kept.css')).toHaveLength(2)
  })
})
test('a context is passed on, and one with doubts about it is not', async ({ page, context, browser, site }) => {
  const id = (one: BrowserContext) => (one as any)._driver.id as string
  const own = await browser.newContext()
  await (await own.newPage()).goto(site.url)
  const next = await (own as any)._renew()
  test.skip(!next && (browser as any)._slowToPass > 0, 'this machine takes too long to pass one on')
  expect(id(next.context)).toBe(id(own))
  expect(own.isClosed()).toBe(true)
  await next.context.grantPermissions(['geolocation'])
  expect(await next.context._renew()).toBeUndefined()
  expect(next.context.isClosed()).toBe(true)
  await page.goto(site.url)
  expect(context.pages()).toEqual([page])
})

test('a browser that was too slow to pass a context on is not asked again', async ({ browserName, channel }) => {
  const slow = await ({ chromium, firefox, webkit })[browserName as 'chromium'].launch({ channel })
  // Where a page has to clear up after itself, the page may be what is slow, so there the browser gets a second go.
  for (let miss = 0; miss < (browserName === 'chromium' ? 1 : 2); miss++) {
    const one = await slow.newContext()
    ;(one as any)._driver.passOn = () => new Promise(() => {})
    expect(await (one as any)._renew()).toBeUndefined()
    expect(one.isClosed()).toBe(true)
  }
  const two = await slow.newContext()
  let asked = false
  ;(two as any)._driver.passOn = async () => { asked = true }
  expect(await (two as any)._renew()).toBeUndefined()
  expect(asked).toBe(false)
  expect(two.isClosed()).toBe(true)
  await (await (await slow.newContext()).newPage()).setContent('<p>still at work</p>')
  await slow.close()
})
/** The first clearing there takes up to two seconds, and a test that would have to wait longer gets a new context. */
const slowly = process.platform === 'win32'
test.describe('six tests in a row', () => {
  test.skip(({ channel }) => slowly && Boolean(channel), 'a whole Chrome on Windows may take a new context')
  const seen: string[] = []
  /** How often a context wasn't cleared in time. The next test gets a new one then, and from there on two take turns. A miss at once is a fault. */
  let late = 0
  for (const nth of [1, 2, 3, 4, 5, 6]) test(`share the contexts of the ones before them, ${nth}`, async ({ context, browser, browserName }) => {
    seen.push((context as any)._driver.id)
    test.skip((browser as any)._slowToPass > 1, 'this machine takes too long to pass one on')
    const renew = (context as any)._renew.bind(context)
    ;(context as any)._renew = async () => {
      const began = performance.now()
      const next = await renew()
      if (!next && performance.now() - began >= 500) late++
      return next
    }
    if (nth < 6) return
    const used = new Set(seen).size
    expect(used).toBeLessThanOrEqual(late ? 2 + late : contexts)
    // Firefox keeps to one until a test before these has left it in a state that can't be cleared.
    if (browserName !== 'firefox') expect(used).toBeGreaterThanOrEqual(contexts)
  })
})

if (!process.env.CONTEXTS) test.describe('in a run of its own', () => {
  // Each is a whole run with a browser to start. On GitHub's Windows machines Firefox needs 20 s for one, and sometimes 30.
  test.describe.configure({ mode: 'parallel', timeout: 90_000 })
  test.skip(({ channel }) => Boolean(channel), 'these start the whole Chrome themselves')
  const again = async (titles: string[], project: string) => {
    const folder = mkdtempSync(join(tmpdir(), 'bonker-renewed-'))
    try {
      await new Promise<void>((resolve, reject) => {
        const args = ['dist/cli.js', 'test', 'tests/api/renewed.spec.ts', `--project=${project}`, '--workers=1', '--reporter=line', '--output', folder, '--grep', titles.join('|')]
        execFile(process.execPath, args, { env: { ...process.env, CONTEXTS: '1' } }, (error, out, err) => { if (error) reject(new Error(out + err)); else resolve() })
      })
    } finally { rmSync(folder, { recursive: true, force: true }) }
  }
  const names = Object.keys(messes)
  for (let at = 0; at < names.length; at += 2) {
    const two = names.slice(at, at + 2)
    test(`one context for a test that ${two.join(', and one that ')}`, ({ browserName }) => again(two.map((name) => `after a test that ${name}`), browserName))
  }
  for (const project of slowly ? ['chromium', 'webkit', 'firefox'] : ['chromium', 'whole-chrome', 'webkit', 'firefox']) test(`few tests share one context in ${project}`, () => again(['six tests in a row'], project))
})
