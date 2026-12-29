// Bonker skips a wait only on a page that has nothing left to do. Each test here gives the page one
// thing to do later, in a way it could be missed, and fails when the next step doesn't wait for it.
import { expect, test } from 'bonker-browser/test'
import type { Page } from 'bonker-browser'

/** Ways a page moves a button 40 steps to the right, then stops. The smooth scroll comes two frames after the jump:
 *  asked for in the same moment as one, WebKit on a Mac never starts it, and the button would rest where it is. */
const movers = {
  'animation frames': `let left = 40; const step = () => { move(); if (--left) requestAnimationFrame(step) }; requestAnimationFrame(step)`,
  'a quick interval': `let left = 40; const id = setInterval(() => { move(); if (!--left) clearInterval(id) }, 8)`,
  'timers that set each other': `let left = 40; const step = () => { move(); if (--left) setTimeout(step, 8) }; setTimeout(step, 8)`,
  'timers as long as a frame': `let left = 40; const step = () => { move(); if (--left) setTimeout(step, 17) }; setTimeout(step, 17)`,
  'a transition': `button.style.transition = 'margin-left 400ms linear'; getComputedStyle(button).marginLeft; button.style.marginLeft = '400px'`,
  'a script animation': `button.animate([{ transform: 'none' }, { transform: 'translateX(400px)' }], { duration: 400, fill: 'forwards' })`,
  'a smooth scroll': `const box = document.createElement('div'); box.style.cssText = 'position: absolute; inset: 0; overflow: auto'; box.innerHTML = '<div style="width: 9000px"></div>'
    document.body.append(box); box.prepend(button); button.style.marginLeft = '400px'; box.scrollLeft = 390
    return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => { box.scrollTo({ left: 0, behavior: 'smooth' }); done() })))`,
}
for (const [how, script] of Object.entries(movers)) {
  test(`a click waits for a button that moves by ${how}`, async ({ page }) => {
    await page.setContent(`<!doctype html><style>button { width: 30px; height: 30px; padding: 0 }</style><button id="button">x</button><p id="hit"></p><script>
      let at = 0
      const move = () => { button.style.marginLeft = (at += 10) + 'px' }
      addEventListener('mousedown', ({ target }) => { hit.textContent = target.id + ' at rest: ' + (Math.round(button.getBoundingClientRect().left) >= 400) })
      const start = () => { ${script} }
    </script>`)
    await page.evaluate('start()')
    await page.locator('#button').click()
    expect(await page.locator('#hit').textContent()).toBe('button at rest: true')
  })
}

/** What a page does with typed text, and when Enter may come. */
const lists = {
  'in the next frame': `requestAnimationFrame(draw)`,
  'on a timer': `setTimeout(draw, 5)`,
  'when the browser has time': `(window.requestIdleCallback ?? setTimeout)(draw)`,
  // 40 pieces of other work come first, 5 ms each.
  'when a busy browser has time': `(window.requestIdleCallback ?? setTimeout)(draw); const { port1, port2 } = new MessageChannel(); let left = 40
    port1.onmessage = () => { for (const end = performance.now() + 5; performance.now() < end;); if (--left) port2.postMessage(0) }; port2.postMessage(0)`,
  'when its box has grown': `box.style.height = 20 + search.value.length + 'px'`,
}
for (const [how, script] of Object.entries(lists)) {
  test(`Enter picks from a list that the page draws ${how}`, async ({ page }) => {
    // Watching a size makes Bonker wait for a frame anyway, so only the page that needs it does.
    await page.setContent(`<!doctype html><input id="search"><div id="box" style="height:20px"></div><ul id="list"></ul><p id="picked"></p><script>
      const draw = () => { list.innerHTML = '<li>' + search.value + '</li>' }
      ${script.includes('box') ? 'new ResizeObserver(() => { if (search.value) draw() }).observe(box)' : ''}
      search.oninput = () => { ${script} }
      search.onkeydown = ({ key }) => { if (key === 'Enter') picked.textContent = list.textContent || 'nothing' }
    </script>`)
    for (const text of ['one', 'three', 'fifteen']) {
      await page.locator('#search').fill(text)
      await page.keyboard.press('Enter')
      expect(await page.locator('#picked').textContent()).toBe(text)
    }
  })
}

test('a page that hears something in its next frame is given that frame, however late it comes', async ({ page }) => {
  await page.setContent(`<!doctype html><div id="box"></div><script>new ResizeObserver(() => {}).observe(box)</script>`)
  // No page can make its browser late on purpose, so Bonker's own clock hands out its frames 400 ms late here.
  const { value } = await (page as any).main._call(`async function() {
    const { performance, setTimeout, clearTimeout, requestAnimationFrame } = window
    window.__bonkerClock = { real: { now: () => performance.now(), setTimeout: setTimeout.bind(window), clearTimeout: clearTimeout.bind(window), requestAnimationFrame: (run) => setTimeout(() => requestAnimationFrame(run), 400) } }
    const from = performance.now()
    await this.inFrame(() => {}, 50)
    delete window.__bonkerClock
    return performance.now() - from
  }`, [], true, performance.now() + 5000)
  expect(value).toBeGreaterThan(395)
})

/** What the browser tells the page only later, after a click that ends there and then. */
const later = {
  'draws rows as a list scrolls': [`<button onclick="list.scrollTop = 400">Go</button><div id="list" style="height:40px;overflow:auto"><div style="height:2000px"></div></div>`, `list.onscroll = () => { answer.textContent = 'at ' + list.scrollTop }`, 'at 400'],
  'scrolls to a part of itself': [`<button onclick="end.scrollIntoView()">Go</button><div style="height:3000px"></div><p id="end">end</p>`, `addEventListener('scroll', () => { answer.textContent = scrollY > 1000 ? 'far' : 'near' })`, 'far'],
  'follows its address': [`<a href="#/done">Go</a>`, `addEventListener('hashchange', () => { answer.textContent = location.hash })`, '#/done'],
  'fills a part that opens': [`<details><summary>Go</summary><p>part</p></details>`, `document.querySelector('details').ontoggle = () => { answer.textContent = 'open' }`, 'open'],
  'hears that a dialog closed': [`<dialog id="box"><button onclick="box.close()">Go</button></dialog>`, `box.showModal(); box.onclose = () => { answer.textContent = 'closed' }`, 'closed'],
  'renders in slices': [`<button>Go</button>`, `const { port1, port2 } = new MessageChannel(); let left = 5; port1.onmessage = () => { if (--left) port2.postMessage(0); else answer.textContent = 'drawn' }; document.querySelector('button').onclick = () => port2.postMessage(0)`, 'drawn'],
  'posts a message to itself': [`<button onclick="postMessage('go', '*')">Go</button>`, `addEventListener('message', () => { answer.textContent = 'heard' })`, 'heard'],
  'watches a size': [`<button onclick="box.style.height = '50px'">Go</button><div id="box"></div>`, `new ResizeObserver(() => { answer.textContent = box.offsetHeight + ' high' }).observe(box)`, '50 high'],
} as const
for (const [what, [html, script, answer]] of Object.entries(later)) {
  test(`a read right after a click sees the answer of a page that ${what}`, async ({ page }) => {
    for (let round = 0; round < 3; round++) {
      // An address with nothing after the #, or the second click on the link would change nothing.
      await page.goto('about:blank')
      await page.setContent(`<!doctype html><p id="answer">none</p>${html}<script>{ ${script} }</script>`)
      await page.getByText('Go').click()
      expect(await page.locator('#answer').textContent()).toBe(answer)
    }
  })
}
// While something moves, a look waits 20 ms for that frame and no longer, and a slow machine can be later than that.
// So most of the thirty get it. Without the wait about half do.
test('test code that reads right after a click gets the next frame of a fade it started', async ({ page }) => {
  let next = 0
  for (let round = 0; round < 30; round++) {
    await page.setContent(`<!doctype html><button style="color:rgb(0,0,0);transition:color 5s linear">fades</button><script>{
      const button = document.querySelector('button')
      button.onclick = () => { button.style.color = 'rgb(255,255,255)'; button.dataset.at = document.timeline.currentTime }
    }</script>`)
    await page.getByRole('button').click()
    if (await page.evaluate(() => Number(document.timeline.currentTime) - Number(document.querySelector('button')!.dataset.at)) > 0) next++
  }
  expect(next).toBeGreaterThan(22)
})

const clicks = async (page: Page, script: string) => {
  await page.setContent(`<!doctype html><button>Press</button><script>${script}</script>`)
  const button = page.getByRole('button', { name: 'Press' })
  await button.click()
  const times: number[] = []
  for (let press = 0; press < 20; press++) { const from = performance.now(); await button.click(); times.push(performance.now() - from) }
  // The quickest of them. The others say how busy this machine is.
  return Math.min(...times)
}
test('a page with nothing left to do is not waited for', async ({ page }) => {
  // Measured again when a busy machine blurs the difference. Without the difference it never passes.
  await expect(async () => {
    const idle = await clicks(page, '')
    const busy = await clicks(page, 'const on = () => requestAnimationFrame(on); on()')
    expect(idle).toBeLessThan(busy * 0.7)
  }).toPass({ timeout: 15000 })
})

test('the page sees the browser\'s own functions, and nothing of ours in an error', async ({ page }) => {
  // Set by the page itself, and Firefox adds to the stack who set the timer. That part is left out.
  await page.setContent(`<p>hi</p><script>const stack = new Promise((done) => setTimeout(() => done(new Error('here').stack), 1))</script>`)
  const seen = await page.evaluate(async () => {
    const wrapped = { setTimeout, setInterval, clearTimeout, requestAnimationFrame, fetch, send: XMLHttpRequest.prototype.send, WebSocket, observe: ResizeObserver.prototype.observe }
    const native = Object.entries(wrapped).filter(([name, fn]) => !(fn.name === name && /\[native code\]/.test(Function.prototype.toString.call(fn)))).map(([name]) => name)
    const worker = new Worker(URL.createObjectURL(new Blob([''])))
    const passed = await new Promise((done) => setTimeout((...args: unknown[]) => done(args), 1, 'a', 2))
    return { native, stack: (await (0, eval)('stack') as string).split('Async*')[0], worker: worker instanceof Worker && worker.constructor === Worker, passed, keys: Object.keys(window).filter((key) => /bonker/i.test(key)), refused: await fetch('http://127.0.0.1:1/').catch((error) => error.name) }
  })
  expect(seen).toEqual({ native: [], stack: expect.not.stringMatching(/bonker|apply|Proxy/i), worker: true, passed: ['a', 2], keys: [], refused: 'TypeError' })
})
