// Turns the measurements into the charts the README shows and the numbers the film uses.
//   node bench/report.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { picture, tool } from './draw.mjs'
import { suitesChart, toolsChart } from './suites/charts.mjs'
import { faster, frameworksTable, matrixTable, scenarioNames } from './suites/tables.mjs'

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

/** Bars in groups, ours in blue, the longest one as wide as the page allows. */
function chart(title, groups, unit, names = 116, tools = ['bonker', 'playwright']) {
  const left = 290 + names
  const most = Math.max(...groups.flatMap(({ bars }) => bars.map(({ value }) => value)))
  let y = 54
  const body = groups.map(({ name, bars }) => {
    const top = y
    const drawn = bars.map(({ by, label, value }, i) => {
      const at = top + i * 28
      const long = Math.max(2, (value / most) * (860 - left - 66))
      return `${tool(by, label, 290, at + 14)}<rect x="${left}" y="${at}" width="${long.toFixed(1)}" height="18" rx="4" class="${by === 'bonker' ? 'bar-us' : 'bar-them'}"/><text x="${(left + long + 10).toFixed(1)}" y="${at + 14}" class="${by === 'bonker' ? 'us' : 'name'}">${unit(value)}</text>`
    }).join('')
    y += bars.length * 28 + 22
    return `<text x="0" y="${top + 14}" class="name">${name}</text>${drawn}`
  }).join('')
  return picture(title, y - 14, tools, body)
}
const seconds = (ms) => `${(ms / 1000).toFixed(2)} s`
const save = (name, svg) => writeFileSync(here(`../assets/${name}.svg`), svg)

/** One bar per tool, cut into the kinds of steps a test is made of. `suites/where.mjs` measures them. */
const where = JSON.parse(readFileSync(here('suites/where.json'), 'utf8'))
function whereChart(title) {
  const kinds = { page: 'Fresh page', open: 'Open the app', act: 'Click and type', check: 'Check the result' }
  const total = (name) => Object.values(where.ms[name]).reduce((sum, ms) => sum + ms, 0)
  const scale = 640 / total('playwright')
  const left = 132
  let at = left
  const key = Object.entries(kinds).map(([kind, name]) => { const x = at; at += name.length * 7 + 48; return `<rect x="${x}" y="42" width="12" height="12" rx="3" class="${kind}"/><text x="${x + 19}" y="53">${name}</text>` }).join('')
  const rows = Object.entries({ playwright: 'Playwright', flashwright: 'Flashwright', bonker: 'Bonker' }).map(([by, name], row) => {
    const y = 76 + row * 42
    let x = left
    const parts = Object.keys(kinds).map((kind) => {
      const long = where.ms[by][kind] * scale
      const part = `<rect x="${x.toFixed(1)}" y="${y}" width="${Math.max(1, long - 2).toFixed(1)}" height="30" rx="3" class="${kind}"/>${long > 34 ? `<text x="${(x + long / 2 - 1).toFixed(1)}" y="${y + 20}" text-anchor="middle" class="in-${kind}">${Math.round(where.ms[by][kind])}</text>` : ''}`
      x += long
      return part
    }).join('')
    return `${tool(by, name, 0, y + 20)}${parts}<text x="${(x + 8).toFixed(1)}" y="${y + 20}" class="sum name">${Math.round(total(by))} ms</text>`
  }).join('')
  return picture(title, 194, ['playwright', 'flashwright', 'bonker'], key + rows, {
    light: '.sum{font-weight:600}.page{fill:#1f5eff}.open{fill:#6f727a}.act{fill:#b4b7bd}.check{fill:#dcdee2}.in-page,.in-open{fill:#fff}.in-act,.in-check{fill:#18191b}',
    dark: '.act{fill:#9a9da3}.check{fill:#4a4b4f}.in-check{fill:#f2f2f2}',
  })
}
save('where', whereChart('Where the time goes in one test'))

const flows = { checkout: 'Checkout test', counter: 'Ten clicks and pictures' }
save('jobs', chart('How long a whole job takes', [{ name: 'Six shell commands, one by one', bars: [{ by: 'bonker', label: 'Bonker', value: steps.bonker.ms }, { by: 'playwright', label: 'Playwright', value: steps.playwright.ms }] }, ...Object.keys(flows).flatMap((flow) => Object.keys(engines).map((engine) => {
  const { bonker, playwright } = job(flow, engine)
  return { name: `${flows[flow]}, ${engines[engine]}`, bars: [{ by: 'bonker', label: 'Bonker', value: bonker.ms }, { by: 'playwright', label: 'Playwright', value: playwright.ms }] }
}))], seconds))
save('motion', chart('How far off each recording is, at worst', Object.keys(engines).map((engine) => ({
  name: engines[engine],
  bars: [['bonker film', 'Bonker film'], ['playwright video 60 fps', 'Playwright video, 60 fps'], ['playwright video', 'Playwright video, default'], ['bonker track', 'Bonker track'], ['playwright boundingBox', 'Playwright boundingBox()']].map(([way, label]) => ({ by: way.split(' ')[0], label, value: miss(way, engine).px })),
})), (px) => `${px < 1 ? px.toFixed(2) : px.toFixed(0)} px`, 220))

/** Each tool's film of one movement, the worst of ten. `films/films.mjs` records them. */
const films = rows('films/films.jsonl')
const filmed = Object.fromEntries([...new Set(films.map(({ way }) => way))].map((way) => { const px = films.filter((row) => row.way === way).map((row) => row.px); return [way, { px: median(px), worst: Math.max(...px) }] }))
const names = { bonker: 'Bonker', flashwright: 'Flashwright', playwright: 'Playwright', puppeteer: 'Puppeteer', 'agent-browser': 'agent-browser' }
save('films', chart('How far off a film at 60 frames a second is, the worst of ten', [{ name: 'Chromium', bars: Object.entries(names).map(([by, label]) => ({ by, label, value: filmed[`${by}, 60 fps`].worst })) }], (px) => `${px < 10 ? px.toFixed(px < 1 ? 2 : 1) : px.toFixed(0)} px`, 130, Object.keys(names)))

const summary = {
  jobs: Object.fromEntries(Object.keys(flows).map((flow) => [flow, Object.fromEntries(Object.keys(engines).map((engine) => {
    const pair = job(flow, engine)
    return [engine, { ...pair, less: { ms: less(pair.bonker.ms, pair.playwright.ms), cpu: less(pair.bonker.cpu, pair.playwright.cpu), memory: less(pair.bonker.memory, pair.playwright.memory) }, ...ahead(flow, engine) }]
  }))])),
  motion: Object.fromEntries([...new Set(motion.map(({ way }) => way))].map((way) => [way, Object.fromEntries(Object.keys(engines).map((engine) => [engine, miss(way, engine)]))])),
  films: filmed,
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
/** Whole suites against every other tool: a chart and a sentence for the README, all the rows for docs/BENCHMARKS.md. */
const matrix = JSON.parse(readFileSync(here('suites/matrix.json'), 'utf8'))
const races = JSON.parse(readFileSync(here('suites/frameworks.json'), 'utf8'))
const listed = (names) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
const ranked = (layout, workers) => Object.entries(races.find((race) => race.layout === layout && race.workers === workers).tools).filter(([, { ms }]) => ms !== null).sort(([, a], [, b]) => a.ms - b.ms)
/** Where Bonker comes in, and how far the best of the others is. */
const place = (layout, workers) => {
  const all = ranked(layout, workers)
  const [, ours] = all.find(([tool]) => tool === 'bonker')
  const [, next] = all.find(([tool]) => tool !== 'bonker')
  return { rank: all.findIndex(([tool]) => tool === 'bonker') + 1, ours, next, of: all.length }
}
const toolCount = Object.keys(races[0].tools).length
const inWords = { 1: 'one worker', 4: 'four' }
const places = [1, 4].map((workers) => { const { rank, ours, next } = place('grouped', workers); return `${seconds(ours.ms)} with ${inWords[workers]}, ${rank === 1 ? `where the next one, ${next.label}, needs ${seconds(next.ms)}` : `behind ${next.label} with ${seconds(next.ms)}`}` })
const lost = matrix.rows.filter(({ ms }) => ms.bonker > Math.min(...Object.values(ms)))
const times = (tool) => `${faster(matrix.rows, 'playwright', tool).toFixed(1)}×`
const suitesSay = `Over all ${matrix.rows.length} rows Bonker is ${times('bonker')} as fast as Playwright, and Flashwright ${times('flashwright')}. Bonker is first in ${lost.length ? `${matrix.rows.length - lost.length} of them. Flashwright wins ${listed([...new Set(lost.map(({ scenario, workers }) => `"${scenarioNames[scenario]}" with ${workers} ${workers === 1 ? 'worker' : 'workers'}`))])}` : 'every one'}.`
/** The same files in the other two browsers. */
const browsers = JSON.parse(readFileSync(here('suites/browsers.json'), 'utf8'))
const inBrowsers = (tool) => ['webkit', 'firefox'].map((browser) => `${faster(browsers[browser].rows, 'playwright', tool).toFixed(1)}×`)
const [inWebkit, inFirefox] = inBrowsers('bonker')
const [theirWebkit, theirFirefox] = inBrowsers('flashwright')
const browsersSay = `In WebKit Bonker is ${inWebkit} as fast as Playwright, and in Firefox ${inFirefox}. Flashwright leads in both, with ${theirWebkit} and ${theirFirefox}.`
save('tools', toolsChart(races, `The same 24 tests in ${toolCount} tools`))
save('suites', suitesChart(matrix, 'The same test files in three tools'))
const measuredOn = `${matrix.date.slice(0, 10)}, GitHub's own machines (ubuntu-24.04, 4 cores, 16 GB), ${matrix.chromium}, Node ${matrix.node.slice(1)}`

const section = `
![The same 24 tests in ${toolCount} tools, with 1 and with 4 workers](assets/tools.svg)

Playwright's TodoMVC example, written for each tool the way that tool wants it, in the same Chromium. Bonker takes ${places.join('. It takes ')}.

![The same test files in Playwright, Flashwright and Bonker](assets/suites.svg)

These are Playwright test files, and all three tools run them without a change. Each bar is drawn as a share of Playwright's time. ${suitesSay}

That was Chromium. ${browsersSay}

The suites come from the benchmark of [Flashwright](https://github.com/xcodebeast/flashwright), so nobody can say we picked tests we are good at. They ran on GitHub's machines, ${matrix.rounds} times each. [Every row, and how to run it yourself](docs/BENCHMARKS.md).

### What an agent does

![Time for a whole job on both tools](assets/jobs.svg)

These ran on our own machine. Both tools had the same browser build and took turns, ${checkout.chromium.of} rounds each. A job runs [the same script](bench/flows.mjs) in both: it starts Node, opens the browser, does its work, saves the pictures and quits.

- **Six commands an agent types: ${say(steps.bonker.ms / 1000)} against ${say(steps.playwright.ms / 1000)}, ${summary.steps.less}% less.** Open, fill, click, check, picture, close, [each its own process](bench/steps.mjs), next to \`playwright cli\`. The agent has ${steps.bonker.read} characters to read, where Playwright gives it ${steps.playwright.read.toLocaleString('en')}.${steps['agent-browser'] ? ` Vercel's [agent-browser](https://github.com/vercel-labs/agent-browser) needs seven commands and ${say(steps['agent-browser'].ms / 1000, 2)}, where Bonker takes ${say(steps.bonker.ms / 1000, 2)}, and prints ${steps['agent-browser'].read} characters. With a second between commands, the way an agent works, it's ${say(thinking.bonker.ms / 1000, 2)} for Bonker and ${say(thinking['agent-browser'].ms / 1000, 2)} for agent-browser. It has no test runner.` : ''}
- **As a script, the checkout takes ${change(checkout.chromium.less.ms, 'more time', 'less time')} in Chromium and ${change(checkout.webkit.less.ms, 'more', 'less')} in WebKit.** Fill, click, check, one picture.
- **Ten clicks with ten pictures take ${change(counter.chromium.less.ms, 'more time', 'less time')} in Chromium and ${change(counter.webkit.less.ms, 'more', 'less')} in WebKit.** Most of what is left is the browser packing 2560 x 1440 PNGs.
- **In Chromium the checkout uses ${change(checkout.chromium.less.cpu, 'more CPU', 'less CPU')} and ${change(checkout.chromium.less.memory, 'more memory', 'less memory')}.** WebKit needs ${change(checkout.webkit.less.memory, 'more', 'less')} memory. Its ten-click job costs ${change(counter.webkit.less.cpu, 'more CPU', 'less CPU')} than Playwright's.
- **${summary.mistakes.tests} broken tests: ${say(mistakes.bonker)} against ${say(mistakes.playwright)}, ${summary.mistakes.less}% less.** The [usual mistakes](bench/mistakes/mistakes.spec.ts), such as a button that got another label, with the timeouts a new project starts with. Bonker stops once the page has nothing left that could help.
${suiteLines.join('\n')}

[How it was measured](bench/README.md), with every raw row beside it.
`
const readme = here('../README.md')
const text = readFileSync(readme, 'utf8')
writeFileSync(readme, text.replace(/(<!-- bench\/report\.mjs[^\n]*-->)[\s\S]*(<!-- \/bench -->)/, (_, open, close) => `${open}\n${section}\n${close}`))

const full = `# Benchmarks

<!-- Written by bench/report.mjs from bench/suites/matrix.json, frameworks.json and browsers.json. Change it there. -->

Every number is the time of a complete test command, from the moment it is typed until it has exited, because that is what you
wait for. Each tool ran each suite ${matrix.rounds} times, the tools took turns, and the tables give the median. A run counts only
when the right tests passed and, in the suites that fail on purpose, the right ones failed.

Measured on ${measuredOn}.

## The same 24 tests in ${toolCount} tools

![The same 24 tests in ${toolCount} tools](../assets/tools.svg)

Playwright's TodoMVC example, ported from one description of its 24 tests, with the same actions, checks and CSS selectors.
Every tool drives the same Chromium, with the waits it recommends and the isolation it has by default.

${frameworksTable(races)}

- "Seven files" keeps the tests of a feature together, as most people do. "A file per test" is how Playwright's example is laid out. Tools that
  open a browser for each file lose there.
- Each column ran on a machine of its own, so compare the tools down a column and not one column with the next.
- Each Cypress worker is a whole Cypress process with a browser of its own. The flag is new in 16.7.0, and until 27 December 2026 this
  table had Cypress running one file at a time.
- \`Bun.WebView\` has no checks of its own. Its port waits with a helper of 40 lines.

## The same test files in three tools

![The same test files in Playwright, Flashwright and Bonker](../assets/suites.svg)

Playwright ${matrix.versions.playwright}, Flashwright ${matrix.versions.flashwright} and Bonker ${matrix.versions.bonker}, all in Chromium's headless shell. The files are the same, down to the import.

${matrixTable(matrix)}

${suitesSay} These are geometric means, so a long suite counts as much as a short one.
The small suites hold a single file, and a file runs in one worker, so they aren't run with four.

## The same test files in WebKit and Firefox

Bonker ${browsers.webkit.versions.bonker}, on the same kind of machine, ${browsers.webkit.rounds} times each. ${browsersSay}

A new tab is a new process, which costs about 0.1 s in WebKit and 0.3 s in Firefox. Playwright opens one for every test.
Flashwright clears the tab and uses it again. Bonker clears the sites the test has been to, and opens the next tab in the process that is already there.

WebKit:

${matrixTable(browsers.webkit)}

Firefox:

${matrixTable(browsers.firefox)}

## What an agent reads

Four whole web pages read to the end, in tokens, and four commands in a row, open, fill, click and close.

| Tool | Version | Tokens | Time |
| --- | --- | ---: | ---: |
| FlashBrowse | 1.14.1 | 35,200 | 2.35 s |
| Bonker | 0.4.2 | 35,303 | **0.50 s** |
| agent-browser | 0.45.1 | 56,487 | 0.57 s |
| Playwright CLI | 0.1.27 | 81,018 | 3.67 s |

FlashBrowse and Bonker tie on tokens. After a click Bonker says a few words more than FlashBrowse and agent-browser, 91
tokens against 69 and 74, and Playwright CLI says 214. [bench/agents](../bench/agents/README.md) has the scripts, every
round and what is counted.

## Where the difference comes from

- Bonker passes a cleared context on to the next test, and so does Flashwright. Playwright makes a new one. That is a real difference
  in what happens, and \`isolation: 'strict'\` turns it off. [What gets cleared, and when Bonker doesn't dare](DECISIONS.md#chromium-passes-a-cleared-context-on-26-december-2026).
- Bonker asks the page whether it has anything left to do, and waits only then. A click on a page at rest takes about a millisecond.
- A test that fails doesn't sit out its timeout when nothing is left that could still make it pass.
- The rest of the time belongs to the browser and the app. No tool can take that away.

## What these numbers don't say

- It is one kind of machine, with Linux on it. The ten tools ran in Chromium only.
- Small suites on a quiet app show the tool. In a suite that waits for a slow server all day, the server decides.
- Flashwright can keep a browser open between two runs, and then a single test starts in about 0.1 s. It is off here, as in its own
  benchmark and in CI. Bonker has nothing like it for tests yet.
- We wrote one of the tools. The ports, the scripts and the raw rows are in this repository so you can check.

## Run it yourself

\`\`\`sh
pnpm install && node scripts/build.mjs --fast     # Bonker, from this checkout
sh bench/suites/setup.sh                          # the other nine tools, about 2 GB
node bench/suites/matrix.mjs ${matrix.rounds}
BENCH_BROWSER=webkit BENCH_OUT=webkit.json node bench/suites/matrix.mjs ${browsers.webkit.rounds}
sh bench/suites/frameworks/run-all.sh ${matrix.rounds}
node bench/suites/tables.mjs
\`\`\`

Or without your own machine: fork the repository, open Actions, pick Benchmarks and press "Run workflow". The tables appear on the page of the run.
[bench/suites](../bench/suites/README.md) says what each suite and each port does, and [bench](../bench/README.md) how the numbers about
agents, broken tests, films and reliability were made.

A port that its users would write differently, or a setting that makes a tool faster? Please [open an
issue](https://github.com/andreaskruszakin/Bonker/issues/new/choose).
`
writeFileSync(here('../docs/BENCHMARKS.md'), full)
