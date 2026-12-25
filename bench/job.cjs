// The Playwright half of bench/job.py, written the way Playwright's docs show it.
const pw = require('playwright-core')
const { execFileSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')

async function run() {
  const [, , engine, file, out, pause] = process.argv
  const job = require(file)
  const browser = await pw[engine].launch()
  const [width, height] = job.viewport
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: job.scale })
  await page.goto(/^https?:/.test(job.page) ? job.page : pathToFileURL(job.page).href)
  if (job.ready) await page.locator(job.ready).first().waitFor()
  const steps = []
  for (const [i, { fill, click, checks }] of job.steps.entries()) {
    const start = performance.now()
    if (fill) await page.getByLabel(fill[0], { exact: true }).fill(fill[1])
    await page.getByRole(click[0], { name: click[1], exact: true }).click()
    for (const { selector, text } of checks) {
      const target = page.locator(selector)
      await (text ? target.and(page.getByText(text, { exact: true })) : target).waitFor()
    }
    if (+pause) await page.waitForTimeout(+pause)
    await page.screenshot({ path: `${out}/${i}.png` })
    steps.push(+(performance.now() - start).toFixed(1))
  }
  const pss = +execFileSync('python3', [`${__dirname}/job.py`, '--memory'])
  await browser.close()
  console.log(JSON.stringify({ steps, pss }))
}
run().catch(error => { console.error(error); process.exit(1) })
