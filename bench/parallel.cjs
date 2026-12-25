// One Playwright browser, a fresh isolated context per agent.
const pw = require('playwright-core')
const { createInterface } = require('node:readline')
const { writeFileSync } = require('node:fs')

function matches(checks) {
  return checks.every(({ selector, text, exact }) => {
    const nodes = document.querySelectorAll(selector)
    if (nodes.length !== 1) return false
    const el = nodes[0]
    const box = el.getBoundingClientRect()
    return box.width > 0 && box.height > 0 &&
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
      (text == null || (exact ? el.innerText === text : el.innerText.includes(text)))
  })
}

async function run() {
  const lines = createInterface({ input: process.stdin })
  const input = lines[Symbol.asyncIterator]()
  const { engine, agents, site, cycles, simultaneous } = JSON.parse((await input.next()).value)
  const [width, height, scale] = site.viewport
  const fast = engine === 'chromium-fast'
  const browser = await pw[fast ? 'chromium' : engine].launch(fast
    ? { args: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] } : {})
  try {
    const pages = await Promise.all(Array.from({ length: agents }, async () => {
      const page = await browser.newPage({
        viewport: { width, height }, deviceScaleFactor: scale,
        reducedMotion: site.reduced_motion ? 'reduce' : 'no-preference'
      })
      const cdp = fast && await page.context().newCDPSession(page)
      await page.goto(site.url)
      await page.waitForFunction(matches, [site.ready], { timeout: 10000 })
      return { page, cdp }
    }))
    const barrier = async name => {
      process.stdout.write(name + '\n')
      if ((await input.next()).done) throw Error('Controller disconnected')
    }
    await barrier('ready')
    await Promise.all(pages.map(async ({ page }) => {
      for (let cycle = 0; cycle < cycles; cycle++) {
        for (const step of site.steps) {
          const point = await page.evaluate(name => {
            const links = [...document.querySelectorAll('a[href]')].filter(el =>
              (el.getAttribute('aria-label') || el.innerText).trim() === name &&
              el.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
            if (links.length !== 1) throw Error('Expected one visible link')
            const { left, top, width, height } = links[0].getBoundingClientRect()
            const x = left + width / 2, y = top + height / 2
            if (!links[0].contains(document.elementFromPoint(x, y))) throw Error('Covered link')
            return { x, y }
          }, step.name)
          await page.mouse.click(point.x, point.y)
          await page.waitForFunction(matches, step.wait, { timeout: 10000 })
        }
      }
    }))
    await barrier('checked')
    async function save({ page, cdp }, index) {
      const checks = site.steps.at(-1).wait
      const capture = async () => {
        if (!fast) return page.screenshot()
        const { data } = await cdp.send('Page.captureScreenshot', {
          format: 'png', optimizeForSpeed: true, clip: { x: 0, y: 0, width, height, scale }
        })
        return Buffer.from(data, 'base64')
      }
      await page.evaluate(async () => {
        await document.fonts.ready
        const deadline = performance.now() + 10000
        while (document.getAnimations().some(a =>
          a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime))) {
          if (performance.now() > deadline) throw Error('Animation did not settle')
          await new Promise(resolve => requestAnimationFrame(resolve))
        }
      })
      const deadline = Date.now() + 10000
      let previous = await capture()
      for (;;) {
        if (Date.now() >= deadline) throw Error('Image did not settle')
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        const current = await capture()
        if (current.equals(previous)) break
        previous = current
      }
      if (!await page.evaluate(matches, checks)) throw Error('Final page state changed')
      writeFileSync(`${index}.png`, previous)
    }
    if (simultaneous) await Promise.all(pages.map(save))
    else for (const [index, entry] of pages.entries()) await save(entry, index)
    await barrier('saved')
  } finally {
    lines.close()
    await browser.close()
  }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
