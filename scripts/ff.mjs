const { firefox } = await import('../wire/browsers.mjs')
let hung = 0, noload = 0; const n = Number(process.argv[2]); const orders = {}
for (let i = 0; i < n; i++) {
  const log = []; const from = performance.now()
  globalThis.__wire = (way, text) => log.push(`${(performance.now() - from).toFixed(0)} ${text.slice(0, 200)}`)
  const browser = await firefox.launch({ timeout: 60000 })
  const context = await browser.newContext()
  const page = await Promise.race([context.newPage(), new Promise((r) => setTimeout(r, 15000))])
  const order = log.filter((l) => /Page\.(ready|eventFired|navigationCommitted|navigationStarted)|"targetId":"[^"]+"}/.test(l)).map((l) => /Page\.ready/.test(l) ? 'ready' : /name":"load/.test(l) ? 'load' : /DOMContent/.test(l) ? 'dom' : /Committed/.test(l) ? 'commit' : /Started/.test(l) ? 'start' : 'made').join(' ')
  orders[order] = (orders[order] ?? 0) + 1
  if (!page) { hung++; console.log('HUNG', i); console.log(log.slice(-40).join('\n')) }
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 5000))])
}
console.log(n, 'starts,', hung, 'hung'); console.log(orders)
process.exit(0)
