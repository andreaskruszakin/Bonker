// WebSockets in the hands of a test, on Playwright and on Bonker. The server is written out by hand
// so the suite needs no package for it: it repeats what it hears and says who it is.
import { createHash } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { expect, test, type Page } from '@playwright/test'

let server: Server
let base = ''
const open = new Set<Duplex>()
let heard: string[] = []
const frame = (kind: number, body: Buffer) => Buffer.concat([Buffer.from([0x80 | kind, body.length]), body])

test.beforeAll(async () => {
  server = createServer((request, response) => {
    if (request.url === '/events') { response.writeHead(200, { 'content-type': 'text/event-stream' }); response.write(':\n\n'); setTimeout(() => response.write('data: Report ready\n\n'), 6500); return }
    response.writeHead(200, { 'content-type': 'text/html' }); response.end('<title>Chat</title><ul></ul>')
  })
  server.on('upgrade', (request, socket) => {
    open.add(socket)
    const key = createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
    const wanted = request.headers['sec-websocket-protocol']?.split(',')[0].trim()
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n${wanted ? `Sec-WebSocket-Protocol: ${wanted}\r\n` : ''}\r\n`)
    let rest = Buffer.alloc(0)
    let leaving = false
    socket.on('data', (part) => {
      rest = Buffer.concat([rest, part])
      while (rest.length >= 6 && rest.length >= 6 + (rest[1] & 0x7f)) {
        const size = rest[1] & 0x7f
        const mask = rest.subarray(2, 6)
        const body = Buffer.from(rest.subarray(6, 6 + size)).map((byte, at) => byte ^ mask[at % 4])
        const kind = rest[0] & 0x0f
        rest = rest.subarray(6 + size)
        if (kind === 8) { heard.push(`close ${body.length ? Buffer.from(body).readUInt16BE(0) : 'none'}`); if (!leaving) socket.write(frame(8, Buffer.from(body))); socket.end() }
        else if (kind === 2) socket.write(frame(2, Buffer.from(body)))
        else if (kind === 1) {
          const text = Buffer.from(body).toString()
          heard.push(text)
          if (text === 'leave') { leaving = true; socket.write(frame(8, Buffer.concat([Buffer.from([0x0f, 0xa1]), Buffer.from('bye')]))) }
          else if (text === 'work') setTimeout(() => socket.write(frame(1, Buffer.from('Report ready'))), 6500)
          else socket.write(frame(1, Buffer.from(`server: ${text}`)))
        }
      }
    })
    socket.on('error', () => {})
    socket.on('close', () => open.delete(socket))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `127.0.0.1:${(server.address() as { port: number }).port}`
})
test.beforeEach(() => { heard = [] })
test.afterAll(() => { for (const socket of open) socket.destroy(); server.closeAllConnections(); server.close() })

/** Opens a socket in the page and keeps a log of everything that happens to it. */
const dial = (page: Page, path = '/chat', protocols?: string[]) => page.evaluate(([url, protocols]) => {
  const scope = window as any
  scope.log = []
  const socket = (scope.socket = new WebSocket(url as string, protocols as string[] | undefined))
  socket.binaryType = 'arraybuffer'
  socket.onopen = () => scope.log.push(`open ${socket.protocol}`.trim())
  socket.onmessage = ({ data }) => scope.log.push(typeof data === 'string' ? data : `bytes ${[...new Uint8Array(data)].join(',')}`)
  socket.addEventListener('close', ({ code, reason, wasClean }) => scope.log.push(`close ${code} ${reason} ${wasClean}`))
}, [`ws://${base}${path}`, protocols] as const)
const log = (page: Page) => page.evaluate(() => (window as any).log as string[])
const say = (page: Page, text: string) => page.evaluate((text) => (window as any).socket.send(text), text)

test('a mock answers a socket no server ever sees', async ({ page }) => {
  const asked: string[] = []
  await page.routeWebSocket(/\/chat/, (socket) => {
    asked.push(socket.url())
    socket.onMessage((message) => { if (message === 'price') socket.send('£42'); else socket.send(Buffer.from([1, 2, 3])) })
  })
  await page.goto(`http://${base}`)
  await dial(page)
  await expect.poll(() => log(page)).toEqual(['open'])
  await say(page, 'price')
  await say(page, 'bytes')
  await expect.poll(() => log(page)).toEqual(['open', '£42', 'bytes 1,2,3'])
  expect(asked).toEqual([`ws://${base}/chat`])
  expect(heard).toEqual([])
})

test('a mock reads bytes, text and blobs', async ({ page }) => {
  const got: string[] = []
  await page.routeWebSocket('**/chat', (socket) => { socket.onMessage((message) => { got.push(typeof message === 'string' ? message : `bytes ${[...message].join(',')}`) }) })
  await page.goto(`http://${base}`)
  await dial(page)
  await expect.poll(() => log(page)).toEqual(['open'])
  await page.evaluate(() => { const { socket } = window as any; socket.send(new Uint8Array([7, 8])); socket.send('text'); socket.send(new Blob(['blob'])) })
  await expect.poll(() => got).toEqual(['bytes 7,8', 'text', 'bytes 98,108,111,98'])
})

test('a proxy passes messages along until a handler changes them', async ({ page }) => {
  await page.routeWebSocket(/chat/, (socket) => {
    const real = socket.connectToServer()
    socket.onMessage((message) => real.send(message === 'hello' ? 'HELLO' : message))
    real.onMessage((message) => socket.send(typeof message === 'string' ? `${message}!` : message))
  })
  await page.goto(`http://${base}`)
  await dial(page)
  await expect.poll(() => log(page)).toEqual(['open'])
  await say(page, 'hello')
  await page.evaluate(() => (window as any).socket.send(new Uint8Array([4, 5])))
  await expect.poll(() => log(page)).toEqual(['open', 'server: HELLO!', 'bytes 4,5'])
  expect(heard).toEqual(['HELLO'])
})

test('a proxy with no handlers changes nothing, the close included', async ({ page }) => {
  await page.routeWebSocket(/chat/, (socket) => { socket.connectToServer() })
  await page.goto(`http://${base}`)
  await dial(page, '/chat', ['v2'])
  await expect.poll(() => log(page)).toEqual(['open v2'])
  await say(page, 'one')
  await expect.poll(() => log(page)).toEqual(['open v2', 'server: one'])
  await say(page, 'leave')
  await expect.poll(() => log(page)).toEqual(['open v2', 'server: one', 'close 4001 bye true'])
})

test('messages sent before the server answers still arrive', async ({ page }) => {
  await page.routeWebSocket(/chat/, (socket) => { const real = socket.connectToServer(); real.send('early') })
  await page.goto(`http://${base}`)
  await dial(page)
  await expect.poll(() => log(page)).toEqual(['open', 'server: early'])
})

test('either side can close, and the other hears why', async ({ page }) => {
  const closed: unknown[] = []
  await page.routeWebSocket(/chat/, (socket) => {
    socket.onClose((code, reason) => { closed.push([code, reason]) })
    socket.onMessage(() => { void socket.close({ code: 3001, reason: 'full' }) })
  })
  await page.goto(`http://${base}`)
  await dial(page)
  await expect.poll(() => log(page)).toEqual(['open'])
  await say(page, 'let me in')
  await expect.poll(() => log(page)).toEqual(['open', 'close 3001 full true'])
  await dial(page)
  await expect.poll(() => log(page)).toEqual(['open'])
  await page.evaluate(() => (window as any).socket.close(3002, 'done'))
  await expect.poll(() => closed).toContainEqual([3002, 'done'])
})

test('a socket nobody asked for is the real one', async ({ page }) => {
  await page.routeWebSocket(/other/, (socket) => socket.send('never'))
  await page.goto(`http://${base}`)
  await dial(page)
  await expect.poll(() => log(page)).toEqual(['open'])
  await say(page, 'straight')
  await expect.poll(() => log(page)).toEqual(['open', 'server: straight'])
  await page.evaluate(() => (window as any).socket.close(1000, 'done'))
  await expect.poll(() => log(page)).toEqual(['open', 'server: straight', 'close 1000 done true'])
  expect(await page.evaluate(() => [WebSocket.OPEN, (window as any).socket.readyState, (window as any).socket instanceof WebSocket])).toEqual([1, 3, true])
})

test('the page comes before the context, and the newest route first', async ({ page, context }) => {
  await context.routeWebSocket(/chat/, (socket) => socket.send('context'))
  await page.goto(`http://${base}`)
  await dial(page)
  await expect.poll(() => log(page)).toEqual(['open', 'context'])
  await page.routeWebSocket(/chat/, (socket) => socket.send('first'))
  await page.routeWebSocket(/chat/, (socket) => socket.send('second'))
  await page.goto(`http://${base}/again`)
  await dial(page)
  await expect.poll(() => log(page)).toEqual(['open', 'second'])
})

test('a context covers its popups and its frames', async ({ page, context }) => {
  await context.routeWebSocket(/chat/, (socket) => socket.send('hi'))
  await page.goto(`http://${base}`)
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.evaluate(() => { window.open('/popup') })])
  await popup.waitForLoadState()
  await dial(popup)
  await expect.poll(() => log(popup)).toEqual(['open', 'hi'])
  const said = await page.evaluate((url) => new Promise((resolve) => {
    const frame = document.body.appendChild(document.createElement('iframe'))
    frame.onload = () => { const socket = new (frame.contentWindow as any).WebSocket(url); socket.onmessage = ({ data }: MessageEvent) => resolve(data) }
    frame.src = '/frame'
  }), `ws://${base}/chat`)
  expect(said).toBe('hi')
})

test('baseURL and a glob find a socket', async ({ browser }) => {
  const context = await browser.newContext({ baseURL: `http://${base}` })
  const page = await context.newPage()
  await page.routeWebSocket('/chat', (socket) => socket.send('found'))
  await page.goto('/')
  await dial(page)
  await expect.poll(() => log(page)).toEqual(['open', 'found'])
  await context.close()
})

test('wrong uses of a route say so', async ({ page }) => {
  const said: string[] = []
  await page.routeWebSocket(/chat/, (socket) => {
    const real = socket.connectToServer()
    for (const wrong of [() => socket.connectToServer(), () => real.connectToServer()]) try { wrong() } catch (error) { said.push((error as Error).message) }
  })
  await page.goto(`http://${base}`)
  await dial(page)
  await expect.poll(() => said).toHaveLength(2)
  expect(said[0]).toContain('Already connected to the server')
  expect(said[1]).toContain('connectToServer must be called on the page-side WebSocketRoute')
})

// Nothing on the page moves for longer than five seconds, and the server still has something to say. The address
// has no http in front, which a test may leave out for a server on this machine.
for (const [name, listen] of [
  ['a WebSocket', `const socket = new WebSocket(location.origin.replace('http', 'ws')); socket.onopen = () => socket.send('work'); socket.onmessage = ({ data }) => show(data)`],
  ['an event stream', `new EventSource('/events').onmessage = ({ data }) => show(data)`],
]) test(`a click waits for what comes over ${name}`, async ({ page }) => {
  await page.goto(base)
  await page.evaluate(`const show = (text) => { document.body.innerHTML = '<button>' + text + '</button>' }; ${listen}; undefined`)
  await page.getByRole('button', { name: 'Report ready' }).click()
})
