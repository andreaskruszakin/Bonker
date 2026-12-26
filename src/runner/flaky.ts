// Says why a test only sometimes passes, by running it by itself, on a slow machine and next to the
// other tests of its file. Which of the three fails is most of the answer.
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { scratch } from '../engine/scratch.ts'

type Outcome = { ok: boolean; error?: string; at?: string; /** A line of the test that waits for a length of time. */ sleeps?: string }
type Way = { say: string; flags: string[]; slow?: boolean; whole?: boolean }
/** More failures of one test than this say nothing new about a way of running it. */
const enough = 5

const plain = (text: string) => text.replace(/\u001b\[[\d;]*m/g, '')
/** On Linux the whole run gets less than half a core. Elsewhere one copy per core keeps the machine busy. */
const quota = () => (process.platform === 'linux' && spawnSync('systemd-run', ['--user', '--scope', '-q', '-p', 'CPUQuota=40%', 'true'], { stdio: 'ignore' }).status === 0 ? ['systemd-run', '--user', '--scope', '-q', '-p', 'CPUQuota=40%', 'env', 'DBUS_SESSION_BUS_ADDRESS=disabled:'] : undefined)

function run(args: string[], before: string[] = []): Promise<Map<string, Outcome[]>> {
  const [command, ...rest] = [...before, process.execPath, fileURLToPath(new URL('./cli.js', import.meta.url)), 'test', ...args, '--reporter', 'json', '--retries', '0', '--output', scratch('flaky')]
  return new Promise((resolve, reject) => {
    // The failures of the last real run stay the ones that --last-failed runs again.
    const { PLAYWRIGHT_LAST_RUN_OUTPUT_FILE: _, ...env } = process.env
    const child = spawn(command!, rest, { stdio: ['ignore', 'pipe', 'pipe'], env })
    let out = ''
    let problems = ''
    child.stdout.on('data', (data) => { out += data })
    child.stderr.on('data', (data) => { problems += data })
    child.on('error', reject)
    child.on('close', () => {
      const from = out.indexOf('{')
      let report: any
      try { report = JSON.parse(out.slice(from)) } catch { return reject(new Error(problems.trim() || out.trim() || 'The run gave no result')) }
      if (report.errors?.length) return reject(new Error(plain(report.errors[0].message ?? String(report.errors[0]))))
      const found = new Map<string, Outcome[]>()
      const walk = (suite: any, titles: string[]) => {
        for (const spec of suite.specs ?? []) for (const test of spec.tests) for (const result of test.results) {
          const key = `${test.projectName ? `[${test.projectName}] ` : ''}${spec.file}:${spec.line} › ${[...titles, spec.title].join(' › ')}`
          const error = result.errors?.[0]
          const at = error?.location && `${relative(process.cwd(), error.location.file)}:${error.location.line}`
          if (!['skipped', 'interrupted'].includes(result.status)) found.set(key, [...(found.get(key) ?? []), { ok: result.status === test.expectedStatus, error: error && plain(error.message), at, sleeps: error?.location && sleepBefore(error.location, spec.line) }])
        }
        for (const child of suite.suites ?? []) walk(child, child.file && child.title === child.file ? titles : [...titles, child.title])
      }
      for (const suite of report.suites ?? []) walk(suite, [])
      resolve(found)
    })
  })
}

/** The nearest line above the failure that waits for a length of time, which is what breaks most of these tests. */
function sleepBefore({ file, line }: { file: string; line: number }, from: number): string | undefined {
  try {
    const lines = readFileSync(file, 'utf8').split('\n')
    for (let i = line - 1; i >= from - 1; i--) if (/\bwaitForTimeout\(|\bsetTimeout\(|\bsleep\(/.test(lines[i]!)) return `${relative(process.cwd(), file)}:${i + 1}  ${lines[i]!.trim()}`
  } catch { /* a file that only exists in the build */ }
}

export async function flaky(args: string[], times: number): Promise<number> {
  const files = args.filter((arg) => !arg.startsWith('-') && /\.[cm]?[jt]sx?(:\d+)*$/.test(arg))
  if (!files.length) throw new Error('Name the test to look into: bonker flaky tests/checkout.spec.ts:12')
  const rest = args.filter((arg) => !files.includes(arg))
  const cores = availableParallelism()
  const slow = quota()
  const stop = ['--max-failures', String(enough * files.length)]
  const ways: Way[] = [
    { say: 'by itself', flags: ['--repeat-each', String(times), '--workers', '1', ...stop] },
    { say: 'on a slow machine', flags: ['--repeat-each', String(slow ? times : cores * 2), '--workers', slow ? '1' : String(cores), ...stop], slow: true },
    // Another test of the file may be broken for good, so nothing stops this one early.
    { say: 'with the rest of its file', flags: ['--repeat-each', String(Math.ceil(times / 2)), '--workers', String(Math.min(6, cores)), '--fully-parallel'], whole: true },
  ]
  const table = new Map<string, (Outcome[] | undefined)[]>()
  for (const [index, way] of ways.entries()) {
    const began = Date.now()
    process.stderr.write(`${way.say}, up to ${way.flags[1]} times… `)
    const found = await run([...(way.whole ? files.map((file) => file.replace(/(:\d+)+$/, '')) : files), ...rest, ...way.flags], way.slow ? slow : undefined)
    for (const [key, outcomes] of found) {
      if (index === 0) table.set(key, [])
      const row = table.get(key)
      if (row) row[index] = outcomes
    }
    process.stderr.write(`${Math.round((Date.now() - began) / 1000)} s\n`)
    // It breaks with nothing around it and no load, so running it the other ways would add nothing.
    if (!index && [...table.values()].every((row) => row[0]!.some(({ ok }) => !ok))) break
  }
  let bad = 0
  for (const [key, row] of table) {
    const missed = (outcomes?: Outcome[]) => outcomes?.filter(({ ok }) => !ok).length ?? 0
    const [alone, slowly, together] = [missed(row[0]), missed(row[1]), missed(row[2])]
    process.stdout.write(`\n${key}\n`)
    for (const [index, way] of ways.entries()) { const all = row[index]; if (all) process.stdout.write(`  ${way.say.padEnd(26)} failed ${missed(all)} of ${all.length}\n`) }
    if (!alone && !slowly && !together) { process.stdout.write('  It passed every time.\n'); continue }
    bad++
    const why = alone === row[0]!.length ? `It failed all ${alone} times, so it is broken and not flaky.`
      : alone ? 'It fails by itself, so nothing around it is to blame. Look for a time, a random value, or a step that does not wait for the one before it.'
        : slowly ? 'It only fails when the machine is slow. A step reads or clicks before the page is ready. Wait for the exact thing it needs with expect(...), never for a length of time.'
          : 'It only fails next to other tests. They share something: a record on the server, a file, a port or saved storage.'
    process.stdout.write(`  ${why}\n`)
    const sleeps = row.flatMap((outcomes) => outcomes ?? []).find((one) => one.sleeps)?.sleeps
    if (sleeps) process.stdout.write(`  This line waits for a length of time, and that is the first thing to replace:\n    ${sleeps}\n`)
    const errors = new Map<string, { count: number; at?: string; text: string }>()
    for (const { ok, error, at } of row.flatMap((outcomes) => outcomes ?? [])) if (!ok) { const text = (error ?? 'no error').split('\nCall log:')[0]!.split('\n').filter((line) => line.trim() && !/^Timeout: /.test(line)).slice(0, 5).join('\n').replace(/after [\d.]+ s|Timeout \d+ms/g, (match) => match.replace(/[\d.]+/, 'N')); const key = `${at} ${text.replace(/\d+/g, '0')}`; const entry = errors.get(key) ?? { count: 0, at, text }; entry.count++; errors.set(key, entry) }
    for (const { count, at, text } of [...errors.values()].sort((a, b) => b.count - a.count).slice(0, 3)) process.stdout.write(`\n  ${count === 1 ? 'Once' : `${count} times`}${at ? ` at ${at}` : ''}\n${text.split('\n').map((line) => `    ${line}`).join('\n')}\n`)
  }
  return bad ? 1 : 0
}
