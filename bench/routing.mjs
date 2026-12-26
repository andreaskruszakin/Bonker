// Repeat visits with a route on: 60 files that may be cached, from a server that takes 25 ms to answer.
//   node bench/routing.mjs ../dist/index.js
//   node bench/routing.mjs playwright-core
import { createServer } from 'node:http'
const lib = process.argv[2] ?? '../dist/index.js'
const { chromium } = await import(lib)
const names = Array.from({ length: 60 }, (_, i) => `/f${i}.js`)
let hits = 0
const server = createServer((q, r) => { hits++; setTimeout(() => { if (q.url.endsWith('.js')) { r.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'max-age=3600' }); r.end(`window.n=(window.n||0)+1;/*${'x'.repeat(50000)}*/`) } else if (q.url.startsWith('/api')) r.end('{}'); else { r.writeHead(200, { 'content-type': 'text/html' }); r.end(names.map((n) => `<script src="${n}"></script>`).join('')) } }, 25) })
await new Promise((d) => server.listen(0, '127.0.0.1', d)); const base = `http://127.0.0.1:${server.address().port}`
const browser = await chromium.launch()
for (const [label, glob] of [['no route', null], ['**/api/**', '**/api/**'], ['**/*', '**/*']]) {
  const context = await browser.newContext(); const page = await context.newPage()
  if (glob) await page.route(glob, (route) => route.continue())
  await page.goto(base + '/a'); hits = 0
  const times = []
  for (let i = 0; i < 12; i++) { const t = performance.now(); await page.goto(`${base}/p${i}`); times.push(performance.now() - t) }
  times.sort((a, b) => a - b)
  console.log(label.padEnd(12), 'median', times[6].toFixed(0) + ' ms', 'requests per visit', (hits / 12).toFixed(1))
  await context.close()
}
await browser.close(); server.close(); server.closeAllConnections()
