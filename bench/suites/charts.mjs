/** The two charts of the README, drawn from matrix.json and frameworks.json. bench/report.mjs saves them. */
import { scenarioNames } from './tables.mjs';

const style = `text{font:400 14px -apple-system,BlinkMacSystemFont,'Segoe UI',Inter,sans-serif;font-variant-numeric:tabular-nums;fill:#5f6166}.title{font-size:17px;font-weight:600;fill:#18191b}.name{fill:#18191b}.small{font-size:13px}.us{font-weight:600;fill:#1f5eff}.bar-us{fill:#1f5eff}.bar-them{fill:#cfd1d6}.bar-other{fill:#8e9197}@media (prefers-color-scheme:dark){text{fill:#a8a9ad}.title,.name{fill:#f2f2f2}.us{fill:#7ea2ff}.bar-us{fill:#5b87ff}.bar-them{fill:#4a4b4f}.bar-other{fill:#85878d}}`;
const page = (title, about, height, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 860 ${height}" width="860" height="${height}" role="img" aria-label="${title}"><style>${style}</style><text x="0" y="22" class="title">${title}</text><text x="0" y="46">${about}</text>${body}</svg>\n`;
const seconds = ms => `${(ms / 1000).toFixed(2)} s`;
const bar = (x, y, length, height, kind) => `<path d="M${x} ${y}h${Math.max(0, length - 3).toFixed(1)}q3 0 3 3v${height - 6}q0 3 -3 3h-${Math.max(0, length - 3).toFixed(1)}z" class="bar-${kind}"/>`;

/** Every tool with one and with four workers, the quickest first in each half. */
export function toolsChart(entries, title) {
  const halves = [1, 4].map(workers => entries.find(entry => entry.layout === 'grouped' && entry.workers === workers));
  const most = Math.max(...halves.flatMap(({ tools }) => Object.values(tools).map(({ ms }) => ms ?? 0)));
  const body = halves.map(({ tools, workers }, half) => {
    const left = half * 440;
    const drawn = Object.entries(tools).sort(([, a], [, b]) => (a.ms ?? Infinity) - (b.ms ?? Infinity)).map(([tool, { label, ms }], i) => {
      const y = 104 + i * 30, us = tool === 'bonker';
      const length = ms === null ? 0 : ms / most * 220;
      return `<text x="${left}" y="${y + 13}" class="${us ? 'us' : 'name'}">${label.replace(/ [+&].*/, '')}</text>${ms === null ? '' : bar(left + 104, y, length, 18, us ? 'us' : 'them')}<text x="${left + 112 + length}" y="${y + 13}" class="${us ? 'us' : ''}">${ms === null ? 'failed' : seconds(ms)}</text>`;
    }).join('');
    return `<text x="${left}" y="84" class="name">${workers} ${workers === 1 ? 'worker' : 'workers'}</text>${drawn}`;
  }).join('');
  return page(title, 'Seconds from the command to its end. Less is better.', 112 + Object.keys(halves[0].tools).length * 30, body);
}

const kinds = { playwright: ['Playwright', 'them'], flashwright: ['Flashwright', 'other'], bonker: ['Bonker', 'us'] };
/** Each suite as a share of what Playwright needs for it, so that a short one can be read as well as a long one. */
export function suitesChart({ rows }, title) {
  const left = 330, full = 390;
  const legend = Object.values(kinds).map(([label, kind], i) => `<rect x="${left + i * 120}" y="66" width="12" height="12" rx="3" class="bar-${kind}"/><text x="${left + 18 + i * 120}" y="77" class="${kind === 'us' ? 'us' : 'name'} small">${label}</text>`).join('');
  let y = 100;
  const body = rows.map(({ scenario, workers, ms }) => {
    const top = y;
    y += 54;
    return `<text x="0" y="${top + 13}" class="name">${scenarioNames[scenario].replace(/, Playwright's example suite/, '')}</text><text x="0" y="${top + 31}" class="small">${workers} ${workers === 1 ? 'worker' : 'workers'}</text>${Object.entries(kinds).map(([tool, [, kind]], i) => `${bar(left, top + i * 13, ms[tool] / ms.playwright * full, 11, kind)}<text x="${left + 8 + ms[tool] / ms.playwright * full}" y="${top + 10 + i * 13}" class="small ${kind === 'us' ? 'us' : ''}">${seconds(ms[tool])}${tool === 'playwright' ? '' : `, ${(ms.playwright / ms[tool]).toFixed(1)}×`}</text>`).join('')}`;
  }).join('');
  return page(title, 'Seconds from the command to its end, drawn as a share of what Playwright needs. Less is better.', y - 8, legend + body);
}
