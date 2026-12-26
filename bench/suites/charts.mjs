/** The two charts of the README, drawn from matrix.json and frameworks.json. bench/report.mjs saves them. */
import { picture, tool as named } from '../draw.mjs';
import { scenarioNames } from './tables.mjs';

const seconds = ms => `${(ms / 1000).toFixed(2)} s`;
const bar = (x, y, length, height, kind) => `<path d="M${x} ${y}h${Math.max(0, length - 3).toFixed(1)}q3 0 3 3v${height - 6}q0 3 -3 3h-${Math.max(0, length - 3).toFixed(1)}z" class="bar-${kind}"/>`;

/** Every tool with one and with four workers, the quickest first in each half. */
export function toolsChart(entries, title) {
  const halves = [1, 4].map(workers => entries.find(entry => entry.layout === 'grouped' && entry.workers === workers));
  const most = Math.max(...halves.flatMap(({ tools }) => Object.values(tools).map(({ ms }) => ms ?? 0)));
  const body = halves.map(({ tools, workers }, half) => {
    const left = half * 440;
    const drawn = Object.entries(tools).sort(([, a], [, b]) => (a.ms ?? Infinity) - (b.ms ?? Infinity)).map(([tool, { label, ms }], i) => {
      const y = 88 + i * 30, us = tool === 'bonker';
      const length = ms === null ? 0 : ms / most * 226;
      return `${named(tool, label.replace(/ [+&].*/, ''), left, y + 14)}${ms === null ? '' : bar(left + 126, y, length, 18, us ? 'us' : 'them')}<text x="${(left + 134 + length).toFixed(1)}" y="${y + 14}" class="${us ? 'us' : 'name'}">${ms === null ? 'failed' : seconds(ms)}</text>`;
    }).join('');
    return `<text x="${left}" y="64">${workers} ${workers === 1 ? 'worker' : 'workers'}</text>${drawn}`;
  }).join('');
  return picture(title, 82 + Object.keys(halves[0].tools).length * 30, Object.keys(halves[0].tools), body);
}

const kinds = { playwright: ['Playwright', 'them'], flashwright: ['Flashwright', 'other'], bonker: ['Bonker', 'us'] };
/** Each suite as a share of what Playwright needs for it, so that a short one can be read as well as a long one. */
export function suitesChart({ rows }, title) {
  const left = 330, full = 390;
  const legend = Object.entries(kinds).map(([tool, [label, kind]], i) => `<rect x="${left + i * 142}" y="43" width="12" height="12" rx="3" class="bar-${kind}"/>${named(tool, label, left + 20 + i * 142, 54)}`).join('');
  let y = 80;
  const body = rows.map(({ scenario, workers, ms }) => {
    const top = y;
    y += 54;
    return `<text x="0" y="${top + 13}" class="name">${scenarioNames[scenario].replace(/, Playwright's example suite/, '')}</text><text x="0" y="${top + 31}" class="small">${workers} ${workers === 1 ? 'worker' : 'workers'}</text>${Object.entries(kinds).map(([tool, [, kind]], i) => `${bar(left, top + i * 13, ms[tool] / ms.playwright * full, 11, kind)}<text x="${left + 8 + ms[tool] / ms.playwright * full}" y="${top + 10 + i * 13}" class="small ${kind === 'us' ? 'us' : ''}">${seconds(ms[tool])}</text>`).join('')}`;
  }).join('');
  return picture(title, y - 8, Object.keys(kinds), legend + body, { light: '.small{font-size:13px}', dark: '' });
}
