#!/usr/bin/env node
// Every command an agent types starts this file, and most of them only send one line to the browser that is
// already open. So it imports the few things that takes, and each command loads the rest for itself.
import { enableCompileCache } from 'node:module'
import { fileURLToPath } from 'node:url'
import { engineOf, parse, words, type Call } from './agent/parse.ts'
import { send, sessionName, sessions } from './agent/remote.ts'
import type { Session } from './agent/session.ts'

async function version() { const { readFile } = await import('node:fs/promises'); return JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version as string }

/** Becomes the process that keeps the browser. `typed` is the command that made it necessary, so the browser
 *  it needs can come up while everything else is still loading. */
async function serve(name: string, typed: string[]) {
  try { enableCompileCache?.() } catch { /* only a speed-up */ }
  const { flags } = parse(typed)
  if (typed.length && !flags.attach) (await import('./engine/launch.ts')).startAhead(engineOf(flags), { headless: !flags.headed })
  await (await import('./agent/serve.ts')).serve(name)
  process.stdout.write('ready\n')
  return -1
}

async function agent(argv: string[]): Promise<number> {
  if (argv[0] === '__serve') return serve(argv[1]!, argv.slice(2))
  const first = parse(argv)
  const name = typeof first.flags.session === 'string' ? first.flags.session : undefined
  const on = typeof first.flags.on === 'string' ? first.flags.on : undefined
  if (first.name === 'sessions') { const all = sessions(); process.stdout.write(all.length ? all.map((one) => `${one.name}  ${one.last} at ${one.at}  ${one.cwd}\n`).join('') : 'no session is open\n'); return 0 }
  let lines = [argv]
  if (first.name === 'do') {
    const typed = first.args.length ? first.args : await (async () => { const { createInterface } = await import('node:readline'); const all: string[] = []; for await (const line of createInterface({ input: process.stdin })) all.push(line); return all })()
    lines = typed.filter((line) => line.trim() && !line.trim().startsWith('#')).map(words)
  }
  const call = (line: string[]): Call => { const { flags, ...rest } = parse(line); delete flags.on; delete flags.session; return { ...rest, flags, cwd: process.cwd() } }
  let single: Session | undefined
  try {
    if (on || lines.every(([word]) => word === 'proof')) single = new (await import('./agent/session.ts')).Session()
    if (on) await single!.run({ name: 'open', args: [on], flags: { ...call(argv).flags, quiet: true }, cwd: process.cwd() })
    for (const [index, line] of lines.entries()) {
      const answer = single ? await single.run(call(line)).then(({ text }) => ({ failed: false, text }), (error: Error) => ({ failed: true, text: error.message })) : await send(sessionName(name), line, fileURLToPath(import.meta.url))
      ;(answer.failed ? process.stderr : process.stdout).write(`${lines.length > 1 ? `${index ? '\n' : ''}> ${line.join(' ')}\n` : ''}${answer.text}\n`)
      if (answer.failed) return 1
    }
    return 0
  } finally { await single?.close() }
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  if (command === 'test') {
    const { parseTest, testHelp } = await import('./runner/options.ts')
    if (rest.includes('--help') || rest.includes('-h')) { process.stdout.write(testHelp); return 0 }
    const { runTests } = await import('./runner/run.ts')
    return runTests(parseTest(rest), new URL('./shim.js', import.meta.url).href)
  }
  // What follows the script belongs to the script, --help included.
  if (command === 'run' && rest[0] !== '--help') return (await import('./runner/script.ts')).runScript(rest)
  if (!command || ['help', '--help', '-h'].includes(command) || rest.includes('--help')) { const { help, helpFor } = await import('./help.ts'); const about = command === 'help' ? rest[0] : command; process.stdout.write((about && helpFor(about)) ?? help); return 0 }
  if (command === '--version' || command === '-v') { process.stdout.write(`${await version()}\n`); return 0 }
  if (command === 'mcp') { const { mcp } = await import('./agent/mcp.ts'); await mcp(await version()); return 0 }
  if (command === 'doctor') return (await import('./doctor.ts')).doctor()
  if (command === 'trace') { const { readableTrace } = await import('./trace/read.ts'); process.stdout.write(readableTrace(rest)); return 0 }
  if (command === '__keep') { const { keep } = await import('./runner/warm.ts'); await keep(rest[0]!, rest[1]!); return 0 }
  if (command === 'flaky') {
    const { flaky } = await import('./runner/flaky.ts')
    const at = rest.indexOf('--times')
    const times = at < 0 ? 10 : Number(rest.splice(at, 2)[1])
    return flaky(rest, times)
  }
  if (command === 'servers') {
    const { servers, stopServers } = await import('./runner/warm.ts')
    const all = rest[0] === 'stop' ? await stopServers() : servers()
    process.stdout.write(all.length ? all.map((one) => `${rest[0] === 'stop' ? 'stopped  ' : ''}${one.where}  ${one.command}  in ${one.cwd}\n`).join('') : 'no test server is being kept\n')
    return 0
  }
  return agent([command, ...rest])
}
process.stdout.on('error', () => process.exit(1))
main().then((code) => { if (code < 0) return; process.exitCode = code; setTimeout(() => process.exit(code), 500).unref() }, (error) => { process.stderr.write(`${process.env.BONKER_DEBUG ? error?.stack ?? error : error?.message ?? error}\n`); process.exit(1) })
