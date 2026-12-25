// Turns the measurements into the charts the README shows and the numbers the film uses.
//   node bench/report.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const here = (name) => new URL(name, import.meta.url)
const rows = (name) => readFileSync(here(name), 'utf8').trim().split('\n').map((line) => JSON.parse(line))
const median = (values) => { const sorted = [...values].sort((a, b) => a - b); const half = sorted.length >> 1; return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2 }
const less = (ours, theirs) => Math.round((1 - ours / theirs) * 100)
const engines = { chromium: 'Chromium', webkit: 'WebKit' }

const jobs = rows('jobs.jsonl')
const job = (flow, engine) => Object.fromEntries(['bonker', 'playwright'].map((tool) => {
  const mine = jobs.filter((row) => row.flow === flow && row.engine === engine && row.tool === tool)
  return [tool, Object.fromEntries(['ms', 'cpu', 'memory'].map((key) => [key, Math.round(median(mine.map((row) => row[key])))]))]
}))
const ahead = (flow, engine) => {
  const by = (tool) => new Map(jobs.filter((row) => row.flow === flow && row.engine === engine && row.tool === tool).map(({ round, ms }) => [round, ms]))
  const [ours, theirs] = [by('bonker'), by('playwright')]
  return { won: [...ours].filter(([round, ms]) => ms < theirs.get(round)).length, of: ours.size }
}
const motion = rows('motion.jsonl')
const miss = (way, engine) => { const mine = motion.filter((row) => row.way === way && row.engine === engine); return { px: median(mine.map((row) => row.px)), worst: Math.max(...mine.map((row) => row.px)), positions: median(mine.map((row) => row.positions)) } }
const suites = existsSync(here('suites.json')) ? JSON.parse(readFileSync(here('suites.json'), 'utf8')) : []

/** Pairs of bars, ours in blue. GitHub shows the file on a light and on a dark page. */
function chart(title, groups, unit) {
  const width = 860
  const left = 250
  const most = Math.max(...groups.flatMap(({ bars }) => bars.map(({ value }) => value)))
  let y = 62
  const body = groups.map(({ name, bars }) => {
    const top = y
    const drawn = bars.map(({ label, value, ours }, i) => {
      const at = top + i * 26
      const long = Math.max(2, (value / most) * (width - left - 190))
      return `<text x="${left - 14}" y="${at + 14}" class="${ours ? 'us' : 'them'}" text-anchor="end">${label}</text><rect x="${left}" y="${at}" width="${long.toFixed(1)}" height="18" rx="4" class="${ours ? 'bar-us' : 'bar-them'}"/><text x="${left + long + 10}" y="${at + 14}" class="${ours ? 'us' : 'them'}">${unit(value)}</text>`
    }).join('')
    y += bars.length * 26 + 26
    return `<text x="0" y="${top + 14}" class="name">${name}</text>${drawn}`
  }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${y - 8}" width="${width}" height="${y - 8}" role="img" aria-label="${title}"><style>text{font:400 14px -apple-system,BlinkMacSystemFont,'Segoe UI',Inter,sans-serif;font-variant-numeric:tabular-nums}.title{font-size:17px;font-weight:600;fill:#18191b}.name{font-weight:500;fill:#18191b}.us{font-weight:600;fill:#1f5eff}.them{fill:#5f6166}.bar-us{fill:#1f5eff}.bar-them{fill:#cfd1d6}@media (prefers-color-scheme:dark){.title,.name{fill:#f2f2f2}.us{fill:#7ea2ff}.them{fill:#a8a9ad}.bar-us{fill:#5b87ff}.bar-them{fill:#4a4b4f}}</style><text x="0" y="22" class="title">${title}</text>${body}</svg>\n`
}
const seconds = (ms) => `${(ms / 1000).toFixed(2)} s`
const save = (name, svg) => writeFileSync(here(`../assets/${name}.svg`), svg)

const flows = { checkout: 'Checkout test', counter: 'Ten clicks, ten pictures' }
save('jobs', chart('Time for a whole job, from start to exit', Object.keys(flows).flatMap((flow) => Object.keys(engines).map((engine) => {
  const { bonker, playwright } = job(flow, engine)
  return { name: engine === 'chromium' ? flows[flow] : '', bars: [{ label: `Bonker, ${engines[engine]}`, value: bonker.ms, ours: true }, { label: 'Playwright', value: playwright.ms }] }
})), seconds))
save('motion', chart('How far off each recording is, at worst, on a movement with a known answer', Object.keys(engines).map((engine) => ({
  name: engines[engine],
  bars: [['bonker film', 'Bonker film', true], ['playwright video', 'Playwright video'], ['bonker track', 'Bonker track', true], ['playwright boundingBox', 'Playwright boundingBox()']].map(([way, label, ours]) => ({ label, value: miss(way, engine).px, ours })),
})), (px) => `${px < 1 ? px.toFixed(2) : px.toFixed(0)} px`))
if (suites.length) save('suites', chart('A real test suite, unchanged', suites.map(({ name, tests, bonker, playwright }) => ({ name: `${name}, ${tests} tests`, bars: [{ label: 'Bonker', value: median(bonker), ours: true }, { label: 'Playwright', value: median(playwright) }] })), (value) => `${Math.floor(value / 60)} min ${String(Math.round(value % 60)).padStart(2, '0')} s`))

const summary = {
  jobs: Object.fromEntries(Object.keys(flows).map((flow) => [flow, Object.fromEntries(Object.keys(engines).map((engine) => {
    const pair = job(flow, engine)
    return [engine, { ...pair, less: { ms: less(pair.bonker.ms, pair.playwright.ms), cpu: less(pair.bonker.cpu, pair.playwright.cpu), memory: less(pair.bonker.memory, pair.playwright.memory) }, ...ahead(flow, engine) }]
  }))])),
  motion: Object.fromEntries([...new Set(motion.map(({ way }) => way))].map((way) => [way, Object.fromEntries(Object.keys(engines).map((engine) => [engine, miss(way, engine)]))])),
  suites: suites.map(({ name, tests, bonker, playwright }) => ({ name, tests, less: less(median(bonker), median(playwright)) })),
}
writeFileSync(here('summary.json'), `${JSON.stringify(summary, null, 1)}\n`)
writeFileSync(here('../film/results.js'), `// Generated by bench/report.mjs\nconst results = ${JSON.stringify(summary, null, 1)};\n`)
