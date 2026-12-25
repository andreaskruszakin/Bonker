// Expose the same newline protocol as "cruncher session" for this fixture.
const pw = require('playwright-core')
const { createInterface } = require('node:readline')
const { writeFileSync } = require('node:fs')
const { pathToFileURL } = require('node:url')

async function run() {
  const [, , name, file] = process.argv
  const fast = name === 'chromium-fast'
  const browser = await pw[fast ? 'chromium' : name].launch(fast
    ? { args: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] } : {})
  try {
    const viewport = { width: 800, height: 450 }
    const page = await browser.newPage({ viewport, deviceScaleFactor: 2 })
    const cdp = fast && await page.context().newCDPSession(page)
    const open = source => page.goto(pathToFileURL(source).href)
    await open(file)
    const reply = result => process.stdout.write(JSON.stringify({ result }) + '\n')
    reply({ version: browser.version() })
    for await (const line of createInterface({ input: process.stdin })) {
      const { op, source, target, selector, text, path } = JSON.parse(line)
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
      } else if (op === 'inspect') {
        reply(await page.evaluate(() => ({
          controls: [...document.querySelectorAll('button')].map(button => {
            const { x, y, width, height } = button.getBoundingClientRect()
            return { id: '#' + button.id, name: button.innerText, bounds: [x, y, width, height] }
          })
        })))
      } else if (op === 'click') {
        const [x, y] = await page.evaluate(target => {
          const el = document.querySelector(target)
          const b = el.getBoundingClientRect()
          const x = b.x + b.width / 2, y = b.y + b.height / 2
          if (el.disabled || !el.contains(document.elementFromPoint(x, y))) throw Error('Covered button')
          return [x, y]
        }, target)
        await page.mouse.click(x, y)
        reply(true)
      } else if (op === 'wait') {
        await page.evaluate(([selector, text]) => {
          if (document.querySelector(selector).innerText !== text) throw Error('Wrong count')
        }, [selector, text])
        reply(true)
      } else if (op === 'capture') {
        let png, retries = 0
        if (fast) {
          for (;;) {
            try {
              const { data } = await cdp.send('Page.captureScreenshot', {
                format: 'png', optimizeForSpeed: true, clip: { x: 0, y: 0, ...viewport, scale: 2 }
              })
              png = Buffer.from(data, 'base64')
              break
            } catch (error) {
              if (!error.message.includes('Unable to capture screenshot') || retries === 3) throw error
              retries++
              await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)))
            }
          }
        } else png = await page.screenshot()
        writeFileSync(path, png)
        reply({ bytes: png.length, retries })
      } else throw Error(op)
    }
  } finally {
    await browser.close()
  }
}
run().catch(error => { console.error(error); process.exit(1) })
