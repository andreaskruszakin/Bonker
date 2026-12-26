const tool = process.argv[3]
const { firefox } = await import(tool === 'playwright' ? '@playwright/test' : '../wire/new.mjs')
const n = Number(process.argv[2]); let died = 0; const times = []
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
for (let i = 0; i < n; i++) {
  const from = performance.now()
  const browser = await firefox.launch({ timeout: 60000 })
  const got = await Promise.race([browser.newContext().then((context) => context.newPage()).then(async (page) => { await page.setContent('<h1>Hi</h1>'); return page.locator('h1').textContent() }).catch((error) => `error ${error.message.split('\n')[0]}`), wait(20000).then(() => 'hung')])
  if (got !== 'Hi') { died++; console.log('DIED', i, got) } else times.push(performance.now() - from)
  await Promise.race([browser.close(), wait(5000)])
}
times.sort((a, b) => a - b)
console.log(`RESULT ${tool} ${n} starts ${died} died ${globalThis.__replaced ?? 0} replaced median ${Math.round(times[times.length >> 1])} ms`)
process.exit(0)
