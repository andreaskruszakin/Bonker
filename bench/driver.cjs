// Expose the same newline protocol as "cruncher session" for this fixture.
const pw = require('playwright-core')
const { createInterface } = require('node:readline')
const { writeFileSync, writeSync, closeSync } = require('node:fs')
const { createHash } = require('node:crypto')
const { pathToFileURL } = require('node:url')

async function run() {
  const [, , name, file, options] = process.argv
  const live = options && JSON.parse(options)
  const fast = name === 'chromium-fast'
  const browser = await pw[fast ? 'chromium' : name].launch(fast
    ? { args: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] } : {})
  try {
    const [width, height, scale] = live?.viewport ?? [800, 450, 2]
    const viewport = { width, height }
    const page = await browser.newPage({
      viewport, deviceScaleFactor: scale,
      reducedMotion: live?.reduced_motion ? 'reduce' : 'no-preference'
    })
    const cdp = fast && await page.context().newCDPSession(page)
    const open = source => page.goto(live ? source : pathToFileURL(source).href)
    const controls = 'a[href],button,input,textarea,select,summary,[role=button],[role=link],[role=checkbox],[role=tab],[contenteditable=true]'
    await open(file)
    const reply = result => process.stdout.write(JSON.stringify({ result }) + '\n')
    reply({ version: browser.version() })
    for await (const line of createInterface({ input: process.stdin })) {
      const { op, source, target, selector, text, path, checks, seconds } = JSON.parse(line)
      if (op === 'open') {
        await open(source)
        reply(true)
      } else if (op === 'layout') {
        reply(await page.evaluate(() => Object.fromEntries(
          [...document.querySelectorAll('[id]')].map(element => {
            const { x, y, width, height } = element.getBoundingClientRect()
            return [element.id, [x, y, width, height]]
          })
        )))
      } else if (live && op === 'inspect') {
        reply(await page.evaluate(selector => ({
          controls: [...document.querySelectorAll(selector)].flatMap((el, id) => {
            const { x, y, width, height } = el.getBoundingClientRect()
            if (!el.checkVisibility({opacityProperty:true, visibilityProperty:true}) || !width || !height) return []
            return [{ id, name: (el.getAttribute('aria-label') || el.innerText || '').trim(), bounds: [x,y,width,height] }]
          })
        }), controls))
      } else if (op === 'inspect') {
        reply(await page.evaluate(() => ({
          controls: [...document.querySelectorAll('button')].map(button => {
            const { x, y, width, height } = button.getBoundingClientRect()
            return { id: '#' + button.id, name: button.innerText, bounds: [x, y, width, height] }
          })
        })))
      } else if (op === 'click') {
        const [x, y] = await page.evaluate(([target, selector]) => {
          const el = selector ? document.querySelectorAll(selector)[target] : document.querySelector(target)
          const b = el.getBoundingClientRect()
          const x = b.x + b.width / 2, y = b.y + b.height / 2
          if (el.disabled || !el.contains(document.elementFromPoint(x, y))) throw Error('Covered button')
          return [x, y]
        }, [target, live ? controls : null])
        await page.mouse.click(x, y)
        reply(true)
      } else if (live && op === 'wait_all') {
        await page.waitForFunction(items => items.every(({selector, text, exact}) => {
          const nodes = document.querySelectorAll(selector)
          if (nodes.length !== 1) return false
          const el = nodes[0]
          const { width, height } = el.getBoundingClientRect()
          return width > 0 && height > 0 &&
            el.checkVisibility({opacityProperty:true, visibilityProperty:true}) &&
            (text == null || (exact ? el.innerText === text : el.innerText.includes(text)))
        }), checks, {timeout:10000})
        reply(true)
      } else if (live && op === 'wait') {
        await page.waitForFunction(([selector, text]) => {
          const el = document.querySelector(selector)
          return el?.checkVisibility({opacityProperty:true, visibilityProperty:true}) &&
            (text == null || el.innerText.includes(text))
        }, [selector,text], {timeout:10000})
        reply(true)
      } else if (op === 'wait') {
        await page.evaluate(([selector, text]) => {
          if (document.querySelector(selector).innerText !== text) throw Error('Wrong count')
        }, [selector, text])
        reply(true)
      } else if (op === 'finish' && live?.filmFd) {
        closeSync(live.filmFd)
        reply(true)
      } else if (op === 'capture' || (op === 'frame' && live?.filmFd)) {
        let retries = 0
        async function snapshot() {
          if (!fast) return page.screenshot()
          for (;;) {
            try {
              const { data } = await cdp.send('Page.captureScreenshot', {
                format: 'png', optimizeForSpeed: true, clip: { x: 0, y: 0, ...viewport, scale }
              })
              return Buffer.from(data, 'base64')
            } catch (error) {
              if (!error.message.includes('Unable to capture screenshot') || retries === 3) throw error
              retries++
              await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)))
            }
          }
        }
        if (op === 'frame') {
          await page.evaluate(async t => {
            await window.render(t)
            await document.fonts.ready
          }, seconds)
          const png = await snapshot()
          if (png.readUInt32BE(16) !== width * scale || png.readUInt32BE(20) !== height * scale)
            throw Error('Wrong frame size')
          let offset = 0
          while (offset < png.length) offset += writeSync(live.filmFd, png, offset, png.length - offset)
          reply({ hash: createHash('sha256').update(png).digest('hex'), retries })
          continue
        }
        const deadline = Date.now() + 10000
        if (live) await page.evaluate(async () => {
          await document.fonts.ready
          const tick = () => new Promise(resolve => requestAnimationFrame(resolve))
          const until = performance.now() + 10000
          await tick()
          while (document.getAnimations().some(a => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime))) {
            if (performance.now() > until) throw Error('Animation did not settle')
            await tick()
          }
        })
        let png = await snapshot()
        if (live) {
          for (;;) {
            if (Date.now() > deadline) throw Error('Image did not settle')
            await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
            const prior = png
            png = await snapshot()
            if (prior.equals(png)) break
          }
        }
        writeFileSync(path, png)
        reply({ bytes: png.length, retries })
      } else throw Error(op)
    }
  } finally {
    await browser.close()
  }
}
run().catch(error => { console.error(error); process.exit(1) })
