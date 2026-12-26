/**
 * Runs every scenario with every tool and keeps the medians.
 *
 *   node bench/suites/matrix.mjs [rounds] [workers,...] [scenario,...] [tool,...]
 *
 * With all scenarios it writes bench/suites/matrix.json, which bench/report.mjs draws. BENCH_OUT names another
 * file, and then a part of them is written too.
 *
 * Adapted from Flashwright's bench/matrix.mjs, Apache-2.0. See NOTICE at the root of this repository.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus, loadavg, platform, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { summarize } from './results.mjs';

const every = ['todomvc', 'svgomg', 'shop', 'inventory', ...['noop', 'interaction', 'assertion', 'navigation', 'setup', 'backend', 'failure', 'broken', 'screenshot', 'capture'].map(name => `workload:${name}`), 'one:click', 'one:todomvc'];
const [rounds = '3', workers = '1,4', scenarios = every.join(','), engines = 'playwright,flashwright,bonker'] = process.argv.slice(2);
const file = join(mkdtempSync(join(tmpdir(), 'bonker-bench-')), 'cell.json');
const rows = [];
let versions, chromium;
for (const scenario of scenarios.split(',')) {
  for (const count of workers.split(',')) {
    // The small suites and the single tests are one file, and a file runs in one worker whatever the setting.
    if (count !== '1' && scenario.includes(':'))
      continue;
    const load = loadavg()[0];
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(import.meta.dirname, 'run.mjs'), scenario, count, rounds, engines], { encoding: 'utf8', env: { ...process.env, BENCH_RESULT_FILE: file } });
    if (status !== 0)
      throw new Error(`${scenario} with ${count} workers failed\n${stdout}\n${stderr}`);
    const record = JSON.parse(readFileSync(file, 'utf8'));
    ({ versions, chromium } = record);
    const summary = summarize(record);
    const ms = Object.fromEntries(record.engines.map(engine => [engine, Math.round(summary[engine].elapsed)]));
    const runs = Object.fromEntries(record.engines.map(engine => [engine, record.results[engine].map(sample => Math.round(sample.elapsed))]));
    rows.push({ scenario, workers: Number(count), tests: record.results[record.engines[0]][0].expected + record.results[record.engines[0]][0].unexpected, load: Math.round(load), ms, runs });
    console.log(`${scenario.padEnd(22)} w${count} ${Object.entries(ms).map(([engine, value]) => `${engine} ${String(value).padStart(6)}`).join('  ')}  load ${load.toFixed(0)}`);
  }
}
const names = engines.split(',');
const mean = (from, to) => Math.exp(rows.reduce((sum, row) => sum + Math.log(row.ms[from] / row.ms[to]), 0) / rows.length);
for (const name of names.slice(1))
  console.log(`${name}: ${mean(names[0], name).toFixed(2)}x ${names[0]} (geometric mean of ${rows.length}), fastest in ${rows.filter(row => names.every(other => row.ms[name] <= row.ms[other])).length}`);
if (process.env.BENCH_OUT || scenarios === every.join(','))
  writeFileSync(process.env.BENCH_OUT ?? join(import.meta.dirname, 'matrix.json'), JSON.stringify({ date: new Date().toISOString(), rounds: Number(rounds), machine: `${cpus()[0].model.trim()}, ${availableParallelism()} cores, ${Math.round(totalmem() / 2 ** 30)} GB, ${platform()}`, node: process.version, chromium, versions, rows }, null, 1) + '\n');
