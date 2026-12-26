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
const broken = rows('mistakes.jsonl')
const mistakes = Object.fromEntries(['bonker', 'playwright'].map((tool) => [tool, median(broken.filter((row) => row.tool === tool).map(({ ms }) => ms)) / 1000]))
const single = rows('steps.jsonl')
const stepsWith = (think) => { const rows = single.filter((row) => (row.think ?? 0) === think); return Object.fromEntries([...new Set(rows.map(({ tool }) => tool))].map((tool) => { const mine = rows.filter((row) => row.tool === tool); return [tool, { ms: Math.round(median(mine.map(({ total }) => total))), read: median(mine.map(({ read }) => read)) }] })) }
const steps = stepsWith(0)
/** The same with a second between two commands, in which an agent thinks and Bonker gets ready. */
const thinking = stepsWith(1000)
const suites = existsSync(here('suites.json')) ? JSON.parse(readFileSync(here('suites.json'), 'utf8')) : []

/** Pairs of bars, ours in blue. GitHub shows the file on a light and on a dark page. */
function chart(title, groups, unit, wide = 330) {
  const width = 860
  const left = wide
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

const flows = { checkout: 'Checkout test', counter: 'Ten clicks and pictures' }
save('jobs', chart('Time for a whole job, from start to exit', [{ name: 'Six shell commands, one by one', bars: [{ label: 'Bonker', value: steps.bonker.ms, ours: true }, { label: 'Playwright', value: steps.playwright.ms }] }, ...Object.keys(flows).flatMap((flow) => Object.keys(engines).map((engine) => {
  const { bonker, playwright } = job(flow, engine)
  return { name: `${flows[flow]}, ${engines[engine]}`, bars: [{ label: 'Bonker', value: bonker.ms, ours: true }, { label: 'Playwright', value: playwright.ms }] }
}))], seconds))
save('motion', chart('How far off each recording is, at worst, on a movement with a known answer', Object.keys(engines).map((engine) => ({
  name: engines[engine],
  bars: [['bonker film', 'Bonker film', true], ['playwright video 60 fps', 'Playwright video, 60 fps'], ['playwright video', 'Playwright video, default'], ['bonker track', 'Bonker track', true], ['playwright boundingBox', 'Playwright boundingBox()']].map(([way, label, ours]) => ({ label, value: miss(way, engine).px, ours })),
})), (px) => `${px < 1 ? px.toFixed(2) : px.toFixed(0)} px`))

const summary = {
  jobs: Object.fromEntries(Object.keys(flows).map((flow) => [flow, Object.fromEntries(Object.keys(engines).map((engine) => {
    const pair = job(flow, engine)
    return [engine, { ...pair, less: { ms: less(pair.bonker.ms, pair.playwright.ms), cpu: less(pair.bonker.cpu, pair.playwright.cpu), memory: less(pair.bonker.memory, pair.playwright.memory) }, ...ahead(flow, engine) }]
  }))])),
  motion: Object.fromEntries([...new Set(motion.map(({ way }) => way))].map((way) => [way, Object.fromEntries(Object.keys(engines).map((engine) => [engine, miss(way, engine)]))])),
  steps: { seconds: { bonker: steps.bonker.ms / 1000, playwright: steps.playwright.ms / 1000 }, read: { bonker: steps.bonker.read, playwright: steps.playwright.read }, less: less(steps.bonker.ms, steps.playwright.ms) },
  mistakes: { tests: broken[0].failed, seconds: { bonker: Math.round(mistakes.bonker), playwright: Math.round(mistakes.playwright) }, less: less(mistakes.bonker, mistakes.playwright) },
  suites: suites.map(({ name, tests, bonker, playwright }) => ({ name, tests, seconds: { bonker: Math.round(median(bonker)), playwright: Math.round(median(playwright)) }, less: less(median(bonker), median(playwright)) })),
}
writeFileSync(here('summary.json'), `${JSON.stringify(summary, null, 1)}\n`)
writeFileSync(here('../film/results.js'), `// Generated by bench/report.mjs\nconst results = ${JSON.stringify(summary, null, 1)};\n`)

// The README's speed section comes from the same rows, so it can't fall behind them.
const { checkout, counter } = summary.jobs
const change = (percent, more, fewer) => `${Math.abs(percent)}% ${percent < 0 ? more : fewer}`
const say = (value, digits = 1) => (value < 100 ? `${value.toFixed(digits)} s` : `${Math.floor(value / 60)} min ${Math.round(value % 60)} s`)
const suiteLines = suites.map(({ name, tests, note, bonker, playwright }) => {
  const [ours, theirs] = [median(bonker), median(playwright)]
  return `- **${name}, ${tests} tests: ${say(ours)} against ${say(theirs)}, ${less(ours, theirs)}% less.** ${note}`
})
const section = `
![Time for a whole job on both tools](assets/jobs.svg)

Both tools ran in the same browser build and took turns, ${checkout.chromium.of} rounds each. A job runs [the same script](bench/flows.mjs) in both: it starts Node, opens the browser, does its work, saves the pictures and quits.

- **Six commands an agent types: ${say(steps.bonker.ms / 1000)} against ${say(steps.playwright.ms / 1000)}, ${summary.steps.less}% less.** Open, fill, click, check, picture, close, [each its own process](bench/steps.mjs), next to \`playwright cli\`. The agent has ${steps.bonker.read} characters to read, where Playwright gives it ${steps.playwright.read.toLocaleString('en')}.${steps['agent-browser'] ? ` Vercel's [agent-browser](https://github.com/vercel-labs/agent-browser) needs seven commands and ${say(steps['agent-browser'].ms / 1000, 2)}, where Bonker takes ${say(steps.bonker.ms / 1000, 2)}, and prints ${steps['agent-browser'].read} characters. With a second between commands, the way an agent works, it's ${say(thinking.bonker.ms / 1000, 2)} for Bonker and ${say(thinking['agent-browser'].ms / 1000, 2)} for agent-browser. It has no test runner.` : ''}
- **As a script, the checkout takes ${change(checkout.chromium.less.ms, 'more time', 'less time')} in Chromium and ${change(checkout.webkit.less.ms, 'more', 'less')} in WebKit.** Fill, click, check, one picture.
- **Ten clicks with ten pictures take ${change(counter.chromium.less.ms, 'more time', 'less time')} in Chromium and ${change(counter.webkit.less.ms, 'more', 'less')} in WebKit.** Most of that is the browser packing 2560 x 1440 PNGs, and WebKit leaves no room to hurry it.
- **In Chromium the checkout uses ${change(checkout.chromium.less.cpu, 'more CPU', 'less CPU')} and ${change(checkout.chromium.less.memory, 'more memory', 'less memory')}.** WebKit needs ${change(checkout.webkit.less.memory, 'more', 'less')} memory. Its ten-click job costs ${change(counter.webkit.less.cpu, 'more CPU', 'less CPU')} than Playwright's.
- **${summary.mistakes.tests} broken tests: ${say(mistakes.bonker)} against ${say(mistakes.playwright)}, ${summary.mistakes.less}% less.** The [usual mistakes](bench/mistakes/mistakes.spec.ts), such as a button that got another label, with the timeouts a new project starts with. Bonker stops once the page has nothing left that could help.
${suiteLines.join('\n')}

[How it was measured](bench/README.md), with every raw row beside it.
`
const readme = here('../README.md')
const text = readFileSync(readme, 'utf8')
writeFileSync(readme, text.replace(/(<!-- bench\/report\.mjs[^\n]*-->)[\s\S]*(<!-- \/bench -->)/, (_, open, close) => `${open}\n${section}\n${close}`))
