// Saving a signed-in browser and starting another one from it, with everything a site keeps.
import { createServer, type Server } from 'node:http'
import { expect, test, type Page } from '@playwright/test'

let server: Server
let near = ''
let far = ''
test.beforeAll(async () => {
  server = createServer((_request, response) => { response.writeHead(200, { 'content-type': 'text/html' }); response.end('<title>Site</title>') })
  await new Promise<void>((resolve) => server.listen(0, resolve))
  const { port } = server.address() as { port: number }
  near = `http://127.0.0.1:${port}`
  far = `http://localhost:${port}`
})
test.afterAll(() => { server?.closeAllConnections(); server?.close() })

const fill = (page: Page) => page.evaluate(() => new Promise<void>((resolve, reject) => {
  const opening = indexedDB.open('auth', 3)
  opening.onerror = () => reject(opening.error)
  opening.onupgradeneeded = () => {
    const users = opening.result.createObjectStore('users', { keyPath: 'id' })
    users.createIndex('by-mail', 'mail', { unique: true })
    opening.result.createObjectStore('keys')
    opening.result.createObjectStore('log', { autoIncrement: true })
  }
  opening.onsuccess = () => {
    const work = opening.result.transaction(['users', 'keys', 'log'], 'readwrite')
    work.objectStore('users').put({ id: 1, mail: 'ada@example.com', since: new Date(0), tags: ['a', null, undefined], self: { deep: true } })
    work.objectStore('keys').put(new Uint8Array([1, 2, 250]), 'token')
    work.objectStore('keys').put(12n, new Date(5))
    work.objectStore('log').add('first')
    work.oncomplete = () => { opening.result.close(); resolve() }
    work.onerror = () => reject(work.error)
  }
}))
const read = (page: Page) => page.evaluate(() => new Promise<any>((resolve, reject) => {
  const opening = indexedDB.open('auth')
  opening.onerror = () => reject(opening.error)
  opening.onsuccess = () => {
    if (!opening.result.objectStoreNames.length) { opening.result.close(); return resolve(null) }
    const work = opening.result.transaction(['users', 'keys', 'log'])
    const user = work.objectStore('users').index('by-mail').get('ada@example.com')
    const token = work.objectStore('keys').get('token')
    const dated = work.objectStore('keys').get(new Date(5))
    const log = work.objectStore('log').getAll()
    work.oncomplete = () => { const { version } = opening.result; opening.result.close(); resolve({ version, user: user.result, token: [...token.result], dated: String(dated.result), log: log.result }) }
  }
}))
const kept = { version: 3, user: { id: 1, mail: 'ada@example.com', since: new Date(0), tags: ['a', null, undefined], self: { deep: true } }, token: [1, 2, 250], dated: '12', log: ['first'] }

test('a site the test has left is saved too, without a tab anyone sees', async ({ context, page }) => {
  await page.goto(near)
  await page.evaluate(() => localStorage.setItem('token', 'near'))
  await page.goto(far)
  await page.evaluate(() => localStorage.setItem('token', 'far'))
  const seen: string[] = []
  context.on('page', () => seen.push('page'))
  context.on('request', (request) => seen.push(request.url()))
  const { origins } = await context.storageState()
  expect(origins.map(({ origin, localStorage }) => [origin, localStorage]).sort()).toEqual([[near, [{ name: 'token', value: 'near' }]], [far, [{ name: 'token', value: 'far' }]]])
  expect(seen).toEqual([])
  expect(context.pages()).toEqual([page])
  expect(page.url()).toBe(`${far}/`)
})

test('databases travel when asked for', async ({ browser }, info) => {
  // Four contexts and as many databases. Firefox on a busy Windows machine needs 14 s for it in Playwright as well.
  test.slow(process.platform === 'win32')
  const path = info.outputPath('state.json')
  const first = await browser.newContext()
  const page = await first.newPage()
  await page.goto(near)
  await fill(page)
  expect((await first.storageState()).origins).toEqual([])
  const state = await first.storageState({ indexedDB: true, path })
  expect(state.origins).toHaveLength(1)
  await first.close()
  for (const storageState of [state, path]) {
    const second = await browser.newContext({ storageState })
    const tab = await second.newPage()
    await tab.goto(near)
    expect(await read(tab)).toEqual(kept)
    // Saved again without a visit it comes out the same.
    await second.close()
  }
  const third = await browser.newContext({ storageState: path })
  expect((await third.storageState({ indexedDB: true })).origins).toEqual(state.origins)
  await third.close()
})

test('a sign-out in one tab holds in the next', async ({ browser }) => {
  const context = await browser.newContext({ storageState: { cookies: [], origins: [{ origin: near, localStorage: [{ name: 'token', value: 'ada' }] }] } })
  expect((await context.storageState()).origins).toEqual([{ origin: near, localStorage: [{ name: 'token', value: 'ada' }] }])
  const page = await context.newPage()
  await page.goto(near)
  expect(await page.evaluate(() => localStorage.getItem('token'))).toBe('ada')
  await page.evaluate(() => localStorage.removeItem('token'))
  const next = await context.newPage()
  await next.goto(near)
  expect(await next.evaluate(() => localStorage.getItem('token'))).toBeNull()
  expect((await context.storageState()).origins).toEqual([])
  await context.close()
})

test('a context can be given another state', async ({ context, page }) => {
  await page.goto(near)
  await page.evaluate(() => localStorage.setItem('old', 'yes'))
  await fill(page)
  await context.addCookies([{ name: 'old', value: 'yes', url: near }])
  await context.setStorageState({ cookies: [{ name: 'who', value: 'ada', domain: 'localhost', path: '/', expires: -1, httpOnly: false, secure: false, sameSite: 'Lax' }], origins: [{ origin: far, localStorage: [{ name: 'token', value: 'ada' }] }] })
  expect((await context.cookies()).map(({ name }) => name)).toEqual(['who'])
  await page.goto(near)
  expect(await page.evaluate(async () => ({ ...localStorage, databases: (await indexedDB.databases()).length }))).toEqual({ databases: 0 })
  await page.goto(far)
  expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({ token: 'ada' })
  expect(context.pages()).toEqual([page])
})
