/**
 * The same 24 TodoMVC tests in ten tools, on the same browser. Times the complete test command.
 *
 *   node bench/suites/frameworks/run.mjs <workers> <rounds> [tool,...]
 *
 * Each round runs every tool once, and starts with a different one each time. A run counts only when the tool
 * exits cleanly with all 24 tests passed. LAYOUT=files gives every test a file of its own, grouped keeps a feature
 * in one file. The medians go into frameworks.json, or the file BENCH_OUT names, one entry per layout and worker
 * count, for bench/report.mjs.
 *
 * Adapted from Flashwright's bench/competitors/run.mjs, Apache-2.0. See NOTICE at the root of this repository.
 */
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus, loadavg, platform, totalmem } from 'node:os';
import { join } from 'node:path';
import { applicationCorpusDirectory, loadApplicationCorpus, startApplicationServer } from '../application-corpus.mjs';
import { chromedriver, wholeChrome } from '../browsers.mjs';
import { frameworks as every, generate, layout, loadAdapter } from './generate.mjs';
import { scenarios } from './scenarios.mjs';

const [workersArg = '1', roundsArg = '5', frameworksArg] = process.argv.slice(2);
const workers = Number(workersArg), rounds = Number(roundsArg);
const frameworks = frameworksArg?.split(',') ?? every;
const here = import.meta.dirname;
const env = { CHROME_PATH: wholeChrome(), CHROMEDRIVER_PATH: chromedriver(), WORKERS: String(workers), CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' };
/** npm puts Bun beside its package. BUN_BIN picks another one. */
const bun = process.env.BUN_BIN ?? join(here, `bun/node_modules/@oven/bun-${platform()}-${process.arch === 'arm64' ? 'aarch64' : 'x64'}/bin/bun`);

const adapters = {}, versions = {};
for (const framework of frameworks) {
  await generate(framework);
  const adapter = adapters[framework] = await loadAdapter(framework);
  const [name] = Object.keys(framework === 'bonker' ? {} : JSON.parse(readFileSync(join(here, framework, 'package.json'), 'utf8')).dependencies).filter(name => adapter.package.startsWith(name) || name === '@playwright/test').concat(adapter.package);
  versions[framework] = JSON.parse(readFileSync(adapter.manifest ?? join(here, framework, 'node_modules', name, 'package.json'), 'utf8')).version;
}

const server = await startApplicationServer(await loadApplicationCorpus(applicationCorpusDirectory('todomvc')));
const expected = scenarios.length;

function runOnce(framework) {
  const adapter = adapters[framework];
  const runEnv = { ...env, APP_URL: server.url };
  const { command, args, env: own } = adapter.command({ workers, node: process.execPath, bun, env: runEnv });
  return new Promise(done => {
    const started = performance.now();
    const child = spawn(command, args, { cwd: join(here, framework), env: { ...process.env, ...runEnv, ...own }, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', chunk => output += chunk);
    child.stderr.on('data', chunk => output += chunk);
    child.on('error', error => done({ ms: 0, passed: 0, ok: false, output: String(error) }));
    child.on('close', code => {
      const ms = Math.round(performance.now() - started);
      const passed = adapter.passed(output);
      done({ ms, code, passed, ok: code === 0 && passed === expected, output });
    });
  });
}
const median = values => { const sorted = [...values].sort((a, b) => a - b), middle = sorted.length >> 1; return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2); };

const runs = Object.fromEntries(frameworks.map(framework => [framework, []]));
const load = loadavg()[0];
for (let round = 0; round < rounds; round++) {
  for (const framework of frameworks.map((_, index) => frameworks[(index + round) % frameworks.length])) {
    const run = await runOnce(framework);
    runs[framework].push(run);
    console.log(`${layout} w${workers} ${round + 1}/${rounds} ${framework.padEnd(12)} ${String(run.ms).padStart(6)} ms  ${run.ok ? 'ok' : `FAILED (exit ${run.code}, ${run.passed} of ${expected} passed)`}`);
    if (!run.ok && process.env.BENCH_VERBOSE)
      console.log(run.output);
  }
}
await server.close();

const tools = Object.fromEntries(frameworks.map(framework => {
  const good = runs[framework].filter(run => run.ok).map(run => run.ms);
  return [framework, { label: adapters[framework].label, version: versions[framework], ms: good.length ? median(good) : null, runs: good, failed: rounds - good.length, workers: Math.min(workers, adapters[framework].maxWorkers ?? workers) }];
}));
for (const { label, ms, failed } of Object.values(tools).sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity)))
  console.log(`${label.padEnd(24)} ${ms === null ? '     -' : String(ms).padStart(6)} ms${failed ? `  ${failed} of ${rounds} runs failed` : ''}`);
const file = process.env.BENCH_OUT ?? join(here, '../frameworks.json');
const before = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
const entry = { layout, workers, rounds, tests: expected, date: new Date().toISOString(), load: Math.round(load), machine: `${cpus()[0].model.trim()}, ${availableParallelism()} cores, ${Math.round(totalmem() / 2 ** 30)} GB, ${platform()}`, node: process.version, chromium: execFileSync(env.CHROME_PATH, ['--version'], { encoding: 'utf8' }).trim(), tools };
if (frameworks.length === every.length)
  writeFileSync(file, JSON.stringify([...before.filter(old => old.layout !== layout || old.workers !== workers), entry], null, 1) + '\n');
