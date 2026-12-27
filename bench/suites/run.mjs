/**
 * Times complete `test` commands on one scenario, one tool after the other.
 *
 *   node bench/suites/run.mjs <scenario> <workers> <rounds> [tool,...]
 *
 * Scenarios: todomvc, svgomg, shop, inventory, or workload:<name> (workloads/server.mjs lists them).
 * one:click and one:todomvc run a single test of a suite, the way an agent repeats the test it is fixing.
 * Tools: playwright, flashwright, flashwright-strict (a new context for every test, like Playwright), bonker, bonker-strict.
 * `bonker+NAME=value` starts a tool with that in its environment, to race two settings of one tool.
 * BENCH_BROWSER=webkit or firefox runs the same tests there. The default is Chromium.
 * Every run is checked: the right number of tests passed, and the ones that should fail did.
 *
 * Adapted from Flashwright's bench/run.mjs, Apache-2.0. See NOTICE at the root of this repository.
 */
import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { applicationCorpusDirectory, loadApplicationCorpus, materializeApplicationTests, startApplicationServer } from './application-corpus.mjs';
import { startInventoryServer } from './apps/inventory/server.mjs';
import { startShopServer } from './apps/shop/server.mjs';
import { headlessShell, otherBrowser } from './browsers.mjs';
import { summarize, validateRun, verifyIntentionalFailures } from './results.mjs';
import { startWorkloadServer, workloadFiles } from './workloads/server.mjs';

const [scenario = 'todomvc', workersArg = '1', roundsArg = '3', enginesArg = 'playwright,flashwright,bonker'] = process.argv.slice(2);
const workers = Number(workersArg), rounds = Number(roundsArg), engines = enginesArg.split(',');
if (![workers, rounds].every(n => Number.isSafeInteger(n) && n > 0) || !/^[a-z]+(:[a-z-]+)?$/.test(scenario) || new Set(engines).size !== engines.length)
  throw new Error('Usage: node bench/suites/run.mjs <scenario> <workers> <rounds> [tool,...]');

/** The suite to run, and the one test to pick from it. */
const [app, only] = { 'one:click': ['workload:interaction', 'interaction 1$'], 'one:todomvc': ['todomvc', 'should-complete-single-todo'] }[scenario] ?? [scenario];
const picked = only ? 1 : undefined;

const here = import.meta.dirname;
const root = resolve(here, '../..');
const installed = name => ({ pkg: join(here, 'engines', name, 'node_modules/@playwright/test/index.mjs'), cli: join(here, 'engines', name, 'node_modules/@playwright/test/cli.js') });
const checkout = process.env.BONKER_DIR ? resolve(process.env.BONKER_DIR) : root;
const bonker = { pkg: join(checkout, 'dist/index.js'), cli: join(checkout, 'dist/cli.js') };
const definitions = {
  'playwright': installed('playwright'),
  // Its warm session keeps working after a run, so it would slow down whoever comes next. Its own benchmark leaves it off too.
  'flashwright': { ...installed('flashwright'), env: { FLASHWRIGHT_SESSION: '0' } },
  'flashwright-strict': { ...installed('flashwright'), env: { FLASHWRIGHT_SESSION: '0' }, use: { isolation: 'strict' } },
  'bonker': bonker,
  'bonker-strict': { ...bonker, use: { isolation: 'strict' } },
};
const browserName = process.env.BENCH_BROWSER ?? 'chromium';
const executable = tool => browserName === 'chromium' ? headlessShell() : otherBrowser(browserName, tool);
const versionOf = async name => JSON.parse(await readFile(name.startsWith('bonker') ? join(checkout, 'package.json') : join(here, 'engines', name.split('+')[0].replace('-strict', ''), 'node_modules/@playwright/test/package.json'), 'utf8')).version;
const versions = {};
for (const engine of engines) {
  const [name, ...settings] = engine.split('+');
  if (settings.length && definitions[name])
    definitions[engine] = { ...definitions[name], env: { ...definitions[name].env, ...Object.fromEntries(settings.map(setting => setting.split('='))) } };
  const definition = definitions[engine];
  if (!definition)
    throw new Error(`Unknown tool "${engine}". There are: ${Object.keys(definitions).join(', ')}`);
  if (!existsSync(definition.cli))
    throw new Error(`${definition.cli} is missing. Run: ${engine.startsWith('bonker') ? 'pnpm build' : 'sh bench/suites/setup.sh engines'}`);
  versions[engine] = await versionOf(engine);
}

const base = join(root, 'out/bench', `${scenario.replace(':', '-')}-w${workers}`);
await rm(base, { recursive: true, force: true });
const workload = app.startsWith('workload:') ? app.slice('workload:'.length) : undefined;
const shop = app === 'shop', inventory = app === 'inventory';
const corpus = workload || shop || inventory ? undefined : await loadApplicationCorpus(applicationCorpusDirectory(app));
const server = shop ? await startShopServer() : inventory ? await startInventoryServer() : workload ? await startWorkloadServer({ workload }) : await startApplicationServer(corpus);

/** Every tool gets the same test files and the same config, in a project of its own. */
const projects = {};
for (const engine of engines) {
  const definition = definitions[engine];
  const project = join(base, engine);
  await mkdir(join(project, 'tests'), { recursive: true });
  const adapter = join(project, 'adapter.mjs');
  await writeFile(join(project, 'package.json'), JSON.stringify({ type: 'module' }));
  await writeFile(adapter, `export { test, expect, defineConfig } from ${JSON.stringify(definition.pkg)};\n`);
  if (shop || inventory)
    await cp(join(here, 'apps', app, 'tests'), join(project, 'tests'), { recursive: true });
  else if (workload)
    for (const [name, content] of Object.entries(workloadFiles(workload)))
      await writeFile(join(project, 'tests', name), content);
  else
    await materializeApplicationTests(corpus, project, adapter);
  const config = {
    testDir: './tests', workers, retries: 0, fullyParallel: shop || inventory, timeout: 30000, expect: { timeout: 5000 },
    reporter: [['json', { outputFile: join(project, 'report.json') }]],
    outputDir: join(project, 'results'),
    use: { browserName, headless: true, viewport: { width: 1280, height: 720 }, trace: 'off', video: 'off', screenshot: 'off', ...definition.use },
  };
  if (shop)
    config.projects = [{ name: 'setup', testMatch: '**/*.setup.ts' }, { name: 'chromium', dependencies: ['setup'], use: { storageState: 'auth.json' } }];
  // The file is the same on every run, like a real project's, so a tool that keeps compiled files can use them.
  await writeFile(join(project, 'runner.config.mjs'), `import { defineConfig } from './adapter.mjs';
const config = ${JSON.stringify(config, null, 2)};
if (process.env.BENCH_BASE_URL) config.use.baseURL = process.env.BENCH_BASE_URL;
config.use.launchOptions = { executablePath: ${JSON.stringify(executable(engine))} };
export default defineConfig(config);
`);
  projects[engine] = { project, definition };
}

async function runOnce(engine, extraArgs = []) {
  const { project, definition } = projects[engine];
  await rm(join(project, 'report.json'), { force: true });
  const env = { ...process.env, FORCE_COLOR: '0', FLASHWRIGHT_APPLICATION_URL: server.url, ...(corpus ? {} : { BENCH_BASE_URL: server.url }), ...definition.env };
  const started = performance.now();
  const child = spawn(process.execPath, [definition.cli, 'test', '--config', join(project, 'runner.config.mjs'), ...(only ? ['--grep', only] : []), ...extraArgs], { cwd: project, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', chunk => output += chunk);
  child.stderr.on('data', chunk => output += chunk);
  const { code, signal } = await new Promise((done, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => done({ code, signal }));
  });
  const elapsed = performance.now() - started;
  let report;
  try {
    report = JSON.parse(await readFile(join(project, 'report.json'), 'utf8'));
  } catch (error) {
    throw new Error(`[${engine}] exit ${signal ?? code}, no JSON report\n${output.slice(-4000)}`, { cause: error });
  }
  if (signal || code !== (workload === 'broken' ? 1 : 0))
    console.error(`[${engine}] exit ${signal ?? code}\n${output.slice(-4000)}`);
  verifyIntentionalFailures(app, report);
  return { ...report.stats, errors: report.errors?.length, elapsed, code, signal };
}

const results = Object.fromEntries(engines.map(engine => [engine, []]));
try {
  // The baselines come from the first tool, untimed, and the others compare against the same files,
  // as a project that moves from one to the other would.
  if (workload === 'screenshot') {
    const folder = join('tests', 'screenshot.spec.ts-snapshots');
    validateRun(app, await runOnce(engines[0], ['--update-snapshots']));
    for (const engine of engines.slice(1))
      await cp(join(projects[engines[0]].project, folder), join(projects[engine].project, folder), { recursive: true });
  }
  for (let round = 0; round < rounds; round++) {
    for (const engine of engines.map((_, index) => engines[(index + round) % engines.length])) {
      const sample = { ...await runOnce(engine), busy: server.takeBusyTime?.() };
      server.takeCounts?.();
      validateRun(app, sample, picked);
      results[engine].push(sample);
      console.log(`${scenario} w${workers} ${round + 1}/${rounds} ${engine.padEnd(20)} ${sample.elapsed.toFixed(0).padStart(6)} ms`);
    }
  }
} finally {
  await server.close();
}
const record = { scenario: app, filtered: Boolean(only), workers, iterations: rounds, engines, versions, results, chromium: browserName === 'chromium' ? execFileSync(headlessShell(), ['--version'], { encoding: 'utf8' }).trim() : browserName };
if (process.env.BENCH_RESULT_FILE)
  await writeFile(process.env.BENCH_RESULT_FILE, JSON.stringify(record));
const summary = summarize(record);
for (const engine of engines)
  console.log(`median ${engine.padEnd(20)} ${summary[engine].elapsed.toFixed(0).padStart(6)} ms  ${(summary[engines[0]].elapsed / summary[engine].elapsed).toFixed(2)}x`);
