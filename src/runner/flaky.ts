// Says why a test only sometimes passes, by running it by itself, on a slow machine and next to the
// other tests of its file. Which of the three fails is most of the answer.
import { spawn, spawnSync } from 'node:child_process'
import { availableParallelism } from 'node:os'
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'

type Outcome = { ok: boolean; error?: string; at?: string }
type Way = { say: string; flags: string[]; slow?: boolean; whole?: boolean }

const plain = (text: string) => text.replace(/\u001b\[[\d;]*m/g, '')
/** On Linux the whole run gets less than half a core. Elsewhere one copy per core keeps the machine busy. */
const quota = () => (process.platform === 'linux' && spawnSync('systemd-run', ['--user', '--scope', '-q', '-p', 'CPUQuota=40%', 'true'], { stdio: 'ignore' }).status === 0 ? ['systemd-run', '--user', '--scope', '-q', '-p', 'CPUQuota=40%', 'env', 'DBUS_SESSION_BUS_ADDRESS=disabled:'] : undefined)

function run(args: string[], before: string[] = []): Promise<Map<string, Outcome[]>> {
  const [command, ...rest] = [...before, process.execPath, fileURLToPath(new URL('./cli.js', import.meta.url)), 'test', ...args, '--reporter', 'json', '--retries', '0']
  return new Promise((resolve, reject) => {
    const child = spawn(command!, rest, { stdio: ['ignore', 'pipe', 'pipe'] })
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
          if (result.status !== 'skipped') found.set(key, [...(found.get(key) ?? []), { ok: result.status === test.expectedStatus, error: error && plain(error.message), at }])
        }
        for (const child of suite.suites ?? []) walk(child, child.file && child.title === child.file ? titles : [...titles, child.title])
      }
      for (const suite of report.suites ?? []) walk(suite, [])
      resolve(found)
    })
  })
}

export async function flaky(args: string[], times: number): Promise<number> {
  const files = args.filter((arg) => !arg.startsWith('-') && /\.[cm]?[jt]sx?(:\d+)*$/.test(arg))
  if (!files.length) throw new Error('Name the test to look into: bonker flaky tests/checkout.spec.ts:12')
  const rest = args.filter((arg) => !files.includes(arg))
  const cores = availableParallelism()
  const slow = quota()
  const ways: Way[] = [
    { say: 'by itself', flags: ['--repeat-each', String(times), '--workers', '1'] },
    { say: 'on a slow machine', flags: ['--repeat-each', String(slow ? times : cores * 2), '--workers', slow ? '1' : String(cores)], slow: true },
    { say: 'with the rest of its file', flags: ['--repeat-each', String(Math.ceil(times / 2)), '--workers', String(Math.min(6, cores)), '--fully-parallel'], whole: true },
  ]
  const table = new Map<string, (Outcome[] | undefined)[]>()
  for (const [index, way] of ways.entries()) {
    process.stderr.write(`${way.say}…\n`)
    const found = await run([...(way.whole ? files.map((file) => file.replace(/(:\d+)+$/, '')) : files), ...rest, ...way.flags], way.slow ? slow : undefined)
    for (const [key, outcomes] of found) {
      if (index === 0) table.set(key, [])
      const row = table.get(key)
      if (row) row[index] = outcomes
    }
  }
  let bad = 0
  for (const [key, row] of table) {
    const missed = (outcomes?: Outcome[]) => outcomes?.filter(({ ok }) => !ok).length ?? 0
    const [alone, slowly, together] = [missed(row[0]), missed(row[1]), missed(row[2])]
    process.stdout.write(`\n${key}\n`)
    for (const [index, way] of ways.entries()) { const all = row[index]; if (all) process.stdout.write(`  ${way.say.padEnd(26)} passed ${all.length - missed(all)} of ${all.length}\n`) }
    if (!alone && !slowly && !together) { process.stdout.write('  It passed every time.\n'); continue }
    bad++
    const why = alone === row[0]!.length ? 'It fails every time, so it is broken and not flaky.'
      : alone ? 'It fails by itself, so nothing around it is to blame. Look for a time, a random value, or a step that does not wait for the one before it.'
        : slowly ? 'It only fails when the machine is slow. A step reads or clicks before the page is ready. Wait for the exact thing it needs with expect(...), never for a length of time.'
          : 'It only fails next to other tests. They share something: a record on the server, a file, a port or saved storage.'
    process.stdout.write(`  ${why}\n`)
    const errors = new Map<string, { count: number; at?: string; text: string }>()
    for (const { ok, error, at } of row.flatMap((outcomes) => outcomes ?? [])) if (!ok) { const text = (error ?? 'no error').split('\nCall log:')[0]!.split('\n').filter((line) => line.trim() && !/^Timeout: /.test(line)).slice(0, 5).join('\n').replace(/after [\d.]+ s|Timeout \d+ms/g, (match) => match.replace(/[\d.]+/, 'N')); const key = `${at} ${text.replace(/\d+/g, '0')}`; const entry = errors.get(key) ?? { count: 0, at, text }; entry.count++; errors.set(key, entry) }
    for (const { count, at, text } of [...errors.values()].sort((a, b) => b.count - a.count).slice(0, 3)) process.stdout.write(`\n  ${count === 1 ? 'Once' : `${count} times`}${at ? ` at ${at}` : ''}\n${text.split('\n').map((line) => `    ${line}`).join('\n')}\n`)
  }
  return bad ? 1 : 0
}
