const tool = process.argv[3]
const { firefox } = await import(tool === 'playwright' ? '@playwright/test' : '../wire/browsers.mjs')
if (tool === 'gently') globalThis.__gently = true
if (tool === 'stdout') globalThis.__stdout = true
let hung = 0, died = 0; const n = Number(process.argv[2]); const later = {}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const attempt = (context) => Promise.race([context.newPage().then(() => 'page', (error) => `error ${error.message.split('\n')[0]}`), wait(15000).then(() => 'hung')])
for (let i = 0; i < n; i++) {
  const log = []; const from = performance.now()
  globalThis.__wire = (way, text) => log.push(`${(performance.now() - from).toFixed(0)} ${way} ${text.slice(0, 220)}`)
  const browser = await firefox.launch({ timeout: 60000, ...(false && { env: { ...process.env, MOZ_DISABLE_SAFE_MODE_KEY: '1', MOZ_REMOTE_SETTINGS_DISABLED: '1', MOZ_REMOTE_SETTINGS_DEVTOOLS: '1' } }) })
  const context = await browser.newContext()
  const got = await attempt(context)
  if (got === 'hung') hung++
  if (got !== 'page') {
    died++; console.log('DIED', i, got, `${(performance.now() - from).toFixed(0)} ms`); if (tool === 'bonker') console.log(log.slice(0, 80).join('\n'))
    for (const pause of [0, 300, 1000, 3000]) { await wait(pause); const next = await attempt(context); console.log(`  again after ${pause}: ${next}`); if (next === 'page') { later[pause] = (later[pause] ?? 0) + 1; break } }
    const fresh = await browser.newContext(); console.log(`  another context: ${await attempt(fresh)}`)
  }
  await Promise.race([browser.close(), wait(5000)])
  if (tool === 'rest') await wait(1500)
}
console.log(tool, n, 'starts,', died, 'died,', hung, 'of them hung', JSON.stringify(later))
process.exit(0)
