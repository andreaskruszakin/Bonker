/**
 * The results as tables in Markdown.
 *
 *   node bench/suites/tables.mjs            prints matrix.json and frameworks.json
 *   node bench/suites/tables.mjs <folder>   first puts them together from the parts in that folder, as the
 *                                           Benchmarks workflow leaves them: matrix-*.json, frameworks-*.json and browsers-*
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const here = import.meta.dirname;
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const seconds = ms => `${(ms / 1000).toFixed(2)} s`;

export const scenarioNames = {
  'todomvc': 'TodoMVC, Playwright\'s example suite', 'svgomg': 'SVGOMG, Playwright\'s example suite', 'shop': 'A shop with a login and a slow API',
  'inventory': 'An admin page with 8,500 elements', 'workload:noop': 'Tests that do nothing', 'workload:interaction': 'A click and a check',
  'workload:assertion': 'A check on something that comes late', 'workload:navigation': 'Opening pages', 'workload:setup': 'Fixtures only',
  'workload:backend': 'A form sent to a server', 'workload:failure': 'Checks that fail on purpose', 'workload:broken': 'Every third test fails',
  'workload:screenshot': 'Comparing a screenshot', 'workload:capture': 'Taking a screenshot',
  'one:click': 'One test alone, a click and a check', 'one:todomvc': 'One test alone, from TodoMVC',
};
const names = { playwright: 'Playwright', flashwright: 'Flashwright', bonker: 'Bonker', 'flashwright-strict': 'Flashwright, strict', 'bonker-strict': 'Bonker, strict' };

/** How many times faster `to` is than `from`, over all rows, as a geometric mean. */
export const faster = (rows, from, to) => Math.exp(rows.reduce((sum, { ms }) => sum + Math.log(ms[from] / ms[to]), 0) / rows.length);

export function matrixTable({ rows }) {
  const tools = Object.keys(rows[0].ms);
  return [
    `| What the tests do | Tests | Workers | ${tools.map(tool => names[tool]).join(' | ')} | Bonker against Playwright |`,
    `| --- | ---: | ---: |${' ---: |'.repeat(tools.length + 1)}`,
    ...rows.map(({ scenario, tests, workers, ms }) => {
      const best = Math.min(...Object.values(ms));
      return `| ${scenarioNames[scenario]} | ${tests} | ${workers} | ${tools.map(tool => ms[tool] === best ? `**${seconds(ms[tool])}**` : seconds(ms[tool])).join(' | ')} | ${(ms.playwright / ms.bonker).toFixed(2)}× |`;
    }),
  ].join('\n');
}

const layouts = [['grouped', 1], ['grouped', 4], ['files', 1], ['files', 4]];
export function frameworksTable(entries) {
  const found = layouts.map(([layout, workers]) => entries.find(entry => entry.layout === layout && entry.workers === workers)).filter(Boolean);
  const [first] = found;
  const best = found.map(({ tools }) => Math.min(...Object.values(tools).map(({ ms }) => ms ?? Infinity)));
  return [
    `| Tool | Version | ${found.map(({ layout, workers }) => `${layout === 'files' ? 'A file per test' : 'Seven files'}, ${workers} ${workers === 1 ? 'worker' : 'workers'}`).join(' | ')} |`,
    `| --- | --- |${' ---: |'.repeat(found.length)}`,
    ...Object.entries(first.tools).sort(([, a], [, b]) => (a.ms ?? Infinity) - (b.ms ?? Infinity)).map(([tool, { label, version }]) =>
      `| ${label} | ${version} | ${found.map(({ tools, rounds }, i) => {
        const { ms, failed } = tools[tool];
        return `${ms === null ? 'failed' : ms === best[i] ? `**${seconds(ms)}**` : seconds(ms)}${ms !== null && failed ? ` (${failed} of ${rounds} runs failed)` : ''}`;
      }).join(' | ')} |`),
  ].join('\n');
}

if (import.meta.main) {
  const [folder] = process.argv.slice(2);
  if (folder) {
    const parts = kind => readdirSync(folder, { recursive: true }).filter(file => file.split(/[\\/]/).at(-1).startsWith(`${kind}-`) && file.endsWith('.json')).map(file => read(join(folder, file)));
    const cells = parts('matrix'), races = parts('frameworks').flat();
    const order = Object.keys(scenarioNames);
    const whole = cells => ({ ...cells[0], rows: cells.flatMap(({ rows, machine }) => rows.map(row => ({ ...row, machine }))).sort((a, b) => order.indexOf(a.scenario) - order.indexOf(b.scenario) || a.workers - b.workers) });
    if (cells.length)
      writeFileSync(join(here, 'matrix.json'), JSON.stringify(whole(cells), null, 1) + '\n');
    // A part from WebKit or Firefox has the browser's name where the others have Chromium's version.
    const others = readdirSync(folder, { recursive: true }).filter(file => /(^|[\\/])browsers\.json$/.test(file)).map(file => read(join(folder, file)));
    if (others.length)
      writeFileSync(join(here, 'browsers.json'), JSON.stringify(Object.fromEntries([...new Set(others.map(({ chromium }) => chromium))].sort().reverse().map(browser => [browser, whole(others.filter(({ chromium }) => chromium === browser))])), null, 1) + '\n');
    if (races.length)
      writeFileSync(join(here, 'frameworks.json'), JSON.stringify(races, null, 1) + '\n');
  }
  const matrix = join(here, 'matrix.json'), frameworks = join(here, 'frameworks.json');
  if (existsSync(frameworks)) {
    const entries = read(frameworks);
    console.log(`## The same 24 tests in ten tools\n\nMedian of ${entries[0].rounds} runs, whole command, ${entries[0].chromium}, ${entries[0].machine}.\n\n${frameworksTable(entries)}\n`);
  }
  if (existsSync(matrix)) {
    const record = read(matrix), tools = Object.keys(record.rows[0].ms);
    console.log(`## The same test files in ${tools.length} tools\n\nMedian of ${record.rounds} runs, whole command, ${record.chromium}, ${record.machine}. Playwright ${record.versions.playwright}${record.versions.flashwright ? `, Flashwright ${record.versions.flashwright}` : ''}, Bonker ${record.versions.bonker}.\n\n${matrixTable(record)}\n`);
    for (const tool of tools.filter(tool => tool !== 'playwright'))
      console.log(`- ${names[tool]} is ${faster(record.rows, 'playwright', tool).toFixed(2)}× as fast as Playwright (geometric mean of ${record.rows.length} rows) and the fastest in ${record.rows.filter(({ ms }) => tools.every(other => ms[tool] <= ms[other])).length} of them.`);
  }
}
