// Where the time goes on Windows, step by step, in both tools
const [,, tool, engine, rounds] = process.argv
const lib = await import(tool === 'playwright' ? '@playwright/test' : '../wire/new.mjs')
const steps = {}; const wait = (ms) => new Promise((r) => setTimeout(r, ms))
for (let i = 0; i < Number(rounds); i++) {
  let at = performance.now(); const mark = (name) => { const now = performance.now(); (steps[name] ??= []).push(now - at); at = now }
  const browser = await lib[engine].launch({ timeout: 60000 }); mark('launch')
  const context = await browser.newContext(); mark('context')
  const page = await context.newPage(); mark('page')
  await page.setContent('<h1>Hi</h1><input aria-label="Name"><button onclick="this.textContent=\'Done\'">Go</button>'); mark('content')
  await page.locator('h1').textContent(); mark('read')
  await page.getByLabel('Name').fill('Ada'); mark('fill')
  await page.getByRole('button').click(); mark('click')
  await page.getByText('Done').waitFor(); mark('see')
  await page.screenshot(); mark('picture')
  const second = await context.newPage(); mark('page2'); await second.close(); at = performance.now()
  await browser.close(); mark('close')
}
const med = (a) => Math.round(a.sort((x, y) => x - y)[a.length >> 1])
console.log(`TIME ${engine} ${tool} ${Object.entries(steps).map(([k, v]) => `${k} ${med(v)}`).join(' ')} total ${Object.values(steps).reduce((s, v) => s + med(v), 0)}`)
process.exit(0)
