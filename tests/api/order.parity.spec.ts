import { createServer } from 'node:http'
import { expect, test, type Page } from '@playwright/test'

// Found by running a design system's 2,151 tests on both tools. Each of these is something a page can tell
// apart: which time an event carries, what reaches it first, and how long a press takes to follow a pointer.

test.describe('a clock that the test moves', () => {
  test('is the one an event carries too', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-01-01T10:00:00Z') })
    await page.setContent('<button>Go</button><script>window.gaps = []; document.querySelector("button").onclick = (event) => gaps.push(performance.now() - event.timeStamp)</script>')
    await page.clock.pauseAt(new Date('2026-01-01T11:00:00Z'))
    await page.getByRole('button').click()
    await page.clock.fastForward(60_000)
    await page.getByRole('button').click()
    const gaps = await page.evaluate(() => (window as any).gaps as number[])
    expect(gaps).toHaveLength(2)
    for (const gap of gaps) expect(Math.abs(gap)).toBeLessThan(1000)
  })
  test('keeps the time an event was first asked for', async ({ page }) => {
    await page.clock.install()
    await page.setContent('<button>Go</button><script>document.querySelector("button").onclick = (event) => { window.made = event; window.first = event.timeStamp }</script>')
    await page.clock.pauseAt(Date.now() + 60_000)
    await page.getByRole('button').click()
    await page.clock.runFor(500)
    expect(await page.evaluate(() => (window as any).made.timeStamp - (window as any).first)).toBe(0)
  })
  test('is the one a date is written from when none is given', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2031-05-05T12:00:00Z'))
    await page.goto('about:blank')
    const written = await page.evaluate(() => {
      const format = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', year: 'numeric' })
      return [format.format(), format.formatToParts().map(({ value }) => value).join(''), format.format(new Date(0)), format instanceof Intl.DateTimeFormat, Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', year: 'numeric' }).format()]
    })
    expect(written).toEqual(['2031', '2031', '1970', true, '2031'])
  })
  test('decides when a signal has timed out', async ({ page }) => {
    await page.clock.install()
    await page.goto('about:blank')
    await page.clock.pauseAt(Date.now() + 60_000)
    const aborted = () => page.evaluate(() => (window as any).signal.aborted)
    await page.evaluate(() => { (window as any).signal = AbortSignal.timeout(30_000) })
    await page.clock.runFor(29_000)
    expect(await aborted()).toBe(false)
    await page.clock.runFor(2000)
    expect(await aborted()).toBe(true)
    expect(await page.evaluate(() => (window as any).signal.reason.name)).toBe('TimeoutError')
  })
  test('starts where the page says that it did', async ({ page }) => {
    await page.clock.install({ time: 0 })
    await page.clock.pauseAt(60_000)
    expect(await page.evaluate(() => [performance.timeOrigin, performance.now(), Date.now()])).toEqual([0, 60_000, 60_000])
    await page.clock.runFor(1000)
    expect(await page.evaluate(() => [performance.timeOrigin, performance.now(), Date.now()])).toEqual([0, 61_000, 61_000])
    // It stays paused when it is given another date.
    await page.clock.install({ time: 5000 })
    expect(await page.evaluate(() => [performance.now(), Date.now()])).toEqual([61_000, 5000])
  })
  test('gets to its end on a page that never stops setting timers', async ({ page }) => {
    await page.clock.install()
    await page.setContent('<p></p>')
    await page.evaluate(() => { (window as any).ran = 0; const again = () => { (window as any).ran++; setTimeout(again, 0) }; again() })
    await page.clock.pauseAt(Date.now() + 60_000)
    const before = await page.evaluate(() => (window as any).ran)
    await page.clock.runFor(200)
    expect(await page.evaluate((before) => (window as any).ran - before, before)).toBe(200)
  })
  test('tells the page when it has time to spare', async ({ page }) => {
    await page.clock.install()
    await page.setContent('<p></p>')
    await page.clock.pauseAt(Date.now() + 60_000)
    await page.evaluate(() => { (window as any).said = []; setTimeout(() => {}, 1000); requestIdleCallback((idle) => (window as any).said.push(idle.didTimeout, idle.timeRemaining())) })
    await page.clock.runFor(40)
    expect(await page.evaluate(() => (window as any).said)).toEqual([])
    await page.clock.runFor(20)
    expect(await page.evaluate(() => (window as any).said)).toEqual([false, 0])
  })
  test('lets a page finish what a timer began before the next one runs', async ({ page }) => {
    await page.clock.install()
    await page.setContent('<p></p>')
    await page.clock.pauseAt(Date.now() + 60_000)
    await page.evaluate(() => {
      const said: string[] = ((window as any).said = [])
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = () => { said.push('answered'); requestAnimationFrame(() => said.push('drawn')) }
      setTimeout(() => { said.push('asked'); port2.postMessage(0) }, 100)
      setTimeout(() => said.push('later'), 200)
    })
    await page.clock.runFor(300)
    expect(await page.evaluate(() => (window as any).said)).toEqual(['asked', 'answered', 'drawn', 'later'])
  })
})

test.describe('an element without a box of its own', () => {
  const page = (inside: string) => `<div style="height:3000px"></div><section style="display:contents">${inside}</section><div style="height:3000px"></div>`
  const top = (page: Page) => page.getByRole('button').evaluate((button) => button.getBoundingClientRect().top)
  test('is scrolled to by what is in it', async ({ page: p }) => {
    await p.setContent(page('<button>Inside</button>'))
    await p.locator('section').scrollIntoViewIfNeeded()
    expect(await top(p)).toBeGreaterThan(0)
    expect(await top(p)).toBeLessThan(720)
  })
  test('is, when it holds nothing but words', async ({ page: p }) => {
    await p.setContent(page('Words'))
    await p.locator('section').scrollIntoViewIfNeeded()
    expect(await p.evaluate(() => scrollY)).toBeGreaterThan(2000)
  })
})

test('a value that is polled is asked for after 100, 250 and 500 ms', async () => {
  const asked: number[] = []
  await expect.poll(() => asked.push(performance.now())).toBe(4)
  const waited = asked.slice(1).map((at, index) => at - asked[index]!)
  for (const [index, least] of [100, 250, 500].entries()) expect(waited[index]).toBeGreaterThan(least - 5)
})
test('and so is a block that has to pass', async () => {
  const asked: number[] = []
  await expect(() => expect(asked.push(performance.now())).toBe(4)).toPass()
  const waited = asked.slice(1).map((at, index) => at - asked[index]!)
  for (const [index, least] of [100, 250, 500].entries()) expect(waited[index]).toBeGreaterThan(least - 5)
})

test.describe('what the test asked for first comes first', () => {
  const next = (page: Page, type: string) => page.evaluate((type) => new Promise<string>((heard) => { addEventListener(type, () => heard(type), { once: true, capture: true }); setTimeout(() => heard('missed'), 1500) }), type)
  test.beforeEach(async ({ page }) => {
    await page.setContent('<button>Go</button><input>')
    // Something in the page listens for sizes, so that it has a frame to wait for.
    await page.evaluate(() => new ResizeObserver(() => {}).observe(document.body))
    await page.getByRole('button').click()
  })
  test('a key', async ({ page }) => { const heard = next(page, 'keydown'); await page.keyboard.press('a'); expect(await heard).toBe('keydown') })
  test('a key that goes down', async ({ page }) => { const heard = next(page, 'keydown'); await page.keyboard.down('a'); expect(await heard).toBe('keydown') })
  test('text', async ({ page }) => { await page.locator('input').click(); const heard = next(page, 'input'); await page.keyboard.insertText('a'); expect(await heard).toBe('input') })
  test('a move', async ({ page }) => { const heard = next(page, 'mousemove'); await page.mouse.move(300, 300); expect(await heard).toBe('mousemove') })
  test('a press', async ({ page }) => { const heard = next(page, 'mousedown'); await page.mouse.down(); expect(await heard).toBe('mousedown'); await page.mouse.up() })
  test('a release', async ({ page }) => { await page.mouse.down(); const heard = next(page, 'mouseup'); await page.mouse.up(); expect(await heard).toBe('mouseup') })
  test('a click', async ({ page }) => { const heard = next(page, 'click'); await page.getByRole('button').click(); expect(await heard).toBe('click') })
  test('a wheel', async ({ page }) => { const heard = next(page, 'wheel'); await page.mouse.wheel(0, 10); expect(await heard).toBe('wheel') })
  test('a new size', async ({ page }) => { const heard = next(page, 'resize'); await page.setViewportSize({ width: 500, height: 500 }); expect(await heard).toBe('resize') })
  test('a new colour scheme', async ({ page }) => {
    const heard = page.evaluate(() => new Promise<string>((heard) => { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => heard('changed'), { once: true }); setTimeout(() => heard('missed'), 1500) }))
    await page.emulateMedia({ colorScheme: 'dark' })
    expect(await heard).toBe('changed')
  })
  test('a clock', async ({ page }) => {
    await page.clock.install()
    await page.getByRole('button').click()
    const heard = page.evaluate(() => new Promise<string>((heard) => { const from = Date.now(); const { port1, port2 } = new MessageChannel(); port1.onmessage = () => { if (Date.now() - from > 50_000) heard('jumped'); else if (performance.now() < 40_000) port2.postMessage(0) }; port2.postMessage(0) }))
    await page.clock.fastForward(60_000)
    expect(await Promise.race([heard, new Promise((late) => setTimeout(() => late('missed'), 1500))])).toBe('jumped')
  })
})
test('an answer that the test holds back comes after what it asked the page before', async ({ page }) => {
  const server = createServer((request, response) => {
    if (request.url === '/words') return void setTimeout(() => response.end('arrived'), 10)
    response.writeHead(200, { 'content-type': 'text/html' })
    response.end('<button>Go</button><script>new ResizeObserver(() => {}).observe(document.body); document.querySelector("button").onclick = () => fetch("/words").then((answer) => answer.text()).then((words) => { document.body.append(words) })</script>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  let held: ((go: () => void) => void) | undefined
  await page.route('**/words', async (route) => { await new Promise<void>((go) => held!(go)); await route.continue() })
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/`)
  for (let round = 0; round < 10; round++) {
    const asked = new Promise<() => void>((resolve) => { held = resolve })
    await page.getByRole('button').click()
    const go = await asked
    const heard = page.evaluate(() => new Promise<string>((heard) => { new MutationObserver(() => heard('seen')).observe(document.body, { childList: true }); setTimeout(() => heard('missed'), 1500) }))
    go()
    expect(await heard).toBe('seen')
  }
  server.closeAllConnections()
  server.close()
})

test('a press follows the pointer at once, on a page that is still building itself', async ({ page }) => {
  await page.setContent(`<button style="position:fixed;left:100px;top:100px;width:100px;height:40px">Go</button><main></main><script>
    window.log = []
    for (const type of ['pointermove', 'pointerdown']) addEventListener(type, (event) => log.push(performance.now()), true)
    let left = 60
    const build = () => { document.querySelector('main').append(document.createElement('p')); if (left--) setTimeout(build, 25) }
    build()
  </script>`)
  await page.mouse.move(150, 120)
  await page.mouse.down()
  await page.mouse.up()
  const [moved, pressed] = await page.evaluate(() => (window as any).log as number[])
  expect(pressed! - moved!).toBeLessThan(700)
})

test('a button that moves once the page has heard of a new size is pressed where it ends up', async ({ page }) => {
  await page.setContent(`<style>body{margin:0}#text{width:200px}button{position:absolute;left:20px;height:30px}</style><div id="text"></div><button id="send">Send</button><button id="write" style="left:300px;top:0">Write</button><script>
    window.sent = 0
    const text = document.querySelector('#text'), send = document.querySelector('#send')
    text.style.height = '300px'
    send.onclick = () => sent++
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => { send.style.top = text.offsetHeight + 'px' }
    new ResizeObserver(() => port2.postMessage(0)).observe(text)
    document.querySelector('#write').onclick = () => { text.style.height = text.offsetHeight === 300 ? '200px' : '300px'; text.textContent = text.offsetHeight }
  </script>`)
  for (let round = 1; round <= 20; round++) {
    await page.locator('#write').click()
    await expect(page.locator('#text')).toHaveText(round % 2 ? '200' : '300')
    await page.locator('#send').click()
    expect(await page.evaluate(() => (window as any).sent)).toBe(round)
  }
})
