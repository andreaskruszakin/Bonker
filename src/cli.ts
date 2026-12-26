#!/usr/bin/env node
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { runTests, type Options } from './runner/run.ts'
import { readTrace } from './trace/modes.ts'
import type { Call } from './agent/session.ts'

const entry = new URL('./shim.js', import.meta.url).href
const testHelp = `bonker test [files...]          run a project's tests, Playwright files included, as they are

  -c, --config <file>           bonker.config or playwright.config, found by itself in this folder
  --project <name...>           only these projects
  -g, --grep <pattern>          only tests whose title matches
  --grep-invert <pattern>       skip tests whose title matches
  -j, --workers <n>             processes at once, a number or a percentage of cores
  --retries <n>                 try a failed test again
  --repeat-each <n>             run every test n times, to find flaky ones
  --timeout <ms>                limit per test
  -x, --max-failures <n>        stop early (-x stops at the first)
  --last-failed                 only the tests that failed last time
  --only-changed [ref]          only tests that a change since a commit, or since the last one, can touch:
                                they import a changed file, or their page loaded one the last time they
                                ran (from a server that sends each source file on its own, like Vite's)
  --test-list <file>            only the tests this file names, one to a line as --list prints them
                                (--test-list-invert leaves them out)
  --warm                        leave the config's web servers up for the next run (bonker servers)
  --hold                        leave the first failed test open, for bonker look, click and the rest
  --patient                     wait the full time for an element, also on a page where nothing happens
  --reporter <name>             list, line, dot, json, junit, github, html
  --trace <mode>                record a trace: on, off, retain-on-failure, on-first-retry,
                                on-all-retries, retain-on-first-failure
  -u, --update-snapshots        save new pictures
  --ignore-snapshots            skip every comparison with a saved picture or text
  --fail-on-flaky-tests         a test that passed on a retry fails the run
  --global-timeout <ms>         limit for the whole run
  --add-reporter <name>         one more reporter beside those in the config
  --list                        print the tests, run nothing
  --shard <n/total>             one part of the suite
  --browser <name>              chromium, webkit or firefox, without a config
  --headed                      show the browser
  --tsconfig <file>             read import paths from this file, for every import
`
function parseTest(args: string[]): Options {
  const options: Options = { files: [], projects: [] }
  for (let i = 0; i < args.length; i++) {
    let arg = args[i]!
    let inline: string | undefined
    const equals = /^(--[\w-]+)=([\s\S]*)$/.exec(arg)
    if (equals) { arg = equals[1]!; inline = equals[2] }
    const value = () => inline ?? args[++i]!
    switch (arg) {
      case '-c': case '--config': options.config = value(); break
      case '--project': { options.projects.push(value()); while (inline === undefined && args[i + 1] && !args[i + 1]!.startsWith('-') && !/[./]/.test(args[i + 1]!)) options.projects.push(args[++i]!); break }
      case '-g': case '--grep': options.grep = value(); break
      case '--grep-invert': case '-gv': options.grepInvert = value(); break
      case '-j': case '--workers': options.workers = value(); break
      case '--retries': options.retries = Number(value()); break
      case '--repeat-each': options.repeatEach = Number(value()); break
      case '--timeout': options.timeout = Number(value()); break
      case '-x': options.maxFailures = 1; break
      case '--max-failures': options.maxFailures = Number(value()); break
      case '--last-failed': options.lastFailed = true; break
      case '--last-failed-file': options.lastFailedFile = value(); break
      case '--only-changed': options.onlyChanged = inline ?? (args[i + 1] && !args[i + 1]!.startsWith('-') ? args[++i]! : 'HEAD'); break
      case '--test-list': options.testList = value(); break
      case '--test-list-invert': options.testListInvert = value(); break
      case '--fail-on-flaky-tests': options.failOnFlakyTests = true; break
      case '--ignore-snapshots': options.ignoreSnapshots = true; break
      case '--global-timeout': options.globalTimeout = Number(value()); break
      case '--add-reporter': options.addReporter = value(); break
      case '--reporter': options.reporter = value(); break
      case '-u': case '--update-snapshots': options.updateSnapshots = inline ?? (/^(all|changed|missing|none)$/.test(args[i + 1] ?? '') ? args[++i]! : 'changed'); break
      case '--list': options.list = true; break
      case '--shard': options.shard = value(); break
      case '--browser': options.browser = value(); break
      case '--headed': options.headed = true; break
      case '--output': options.outputDir = value(); break
      case '--quiet': options.quiet = true; break
      case '--fully-parallel': options.fullyParallel = true; break
      case '--forbid-only': options.forbidOnly = true; break
      case '--pass-with-no-tests': options.passWithNoTests = true; break
      case '--no-deps': options.noDeps = true; break
      case '--trace': options.trace = readTrace(value())?.mode ?? 'off'; break
      case '--tsconfig': options.tsconfig = value(); break
      case '--warm': options.warm = true; break
      case '--hold': options.hold = true; break
      case '--patient': process.env.BONKER_PATIENT = '1'; break
      case '--ui-host': case '--ui-port': value(); break
      case '--debug': case '--ui': throw new Error(`${arg} is not available in Bonker. A failed test leaves error-context.md with the page, console and requests in it.`)
      default:
        if (arg.startsWith('-')) throw new Error(`unknown option '${arg}'\n\n${testHelp}`)
        options.files.push(arg)
    }
  }
  return options
}

const help = `Bonker drives a real browser: Chromium, the WebKit in Safari, or Firefox.

Open a page, act on it, prove it. The browser stays open between commands.

  bonker open <url>                 a fresh browser on this page, and its outline. Waits for a server that
                                    is still starting, 10 s or --wait 60s
      --size 390x844  --phone  --device "Pixel 7"  --browser webkit
      --scale 1                 pictures and films are 2x without it
      --dark  --reduced-motion  --login login.json  --headed
      --attach http://127.0.0.1:9222    a tab in a browser that is already open, logins included
  bonker look [target]              the page as an outline. e12 is a ref you can act on
  bonker click <target>             also dblclick, tap, hover, focus, check, uncheck
      --accept ["text"]             say OK to the confirm or prompt it opens
      --right  --with Shift
  bonker fill <target> <text>       also select <target> <option>, upload <target> <file>
  bonker press <key...>             Enter, Control+K. Also type <text>
  bonker drag <target> <target>     or --by 120,0
  bonker scroll [down|up|top|bottom|pixels|target]
  bonker goto <url>                 also back, reload, tabs, tab <n>, size 768x900, dark, light
  bonker wait <text|time>
  bonker text [target]              what it says, as plain text
  bonker eval <js>

A target is a ref (e12), the words on the control ("Place order"), or a CSS selector.
Every action answers with what changed, console errors and failed requests.

  bonker expect "Paid by Alex"      waits up to 5 s for it, exit code 1 when it isn't so
  bonker expect <target> <text>     --exact --gone --count 3 --value x --checked --focused --disabled --url /done
  bonker save tests/checkout.spec.ts     everything since open, as a test that runs without an agent
  bonker login login.json           cookies and storage, for --login next time

  bonker shot [file.png] [target]   once motion has ended and images are in. --full, --live
  bonker proof before <url>         pictures at 390 and 1440 wide, then make the change, then
  bonker proof after                the same again, side by side.  --widths  --both  --full  --do "click Menu"
  bonker track <target...>          how it moves, frame by frame: distance, time and easing
      --do "click Open"  --for 600  --json frames.json
  bonker film out.mp4 --for 6s      every frame at its exact time. --at "500 click Save"  --fps 60

  bonker do                         several commands from stdin, one per line, stops at the first failure
  bonker close                      also closes itself after 20 quiet minutes
  bonker sessions                   what is open

  bonker test [files...]            run a project's tests, Playwright files included. bonker test --help
  bonker trace <trace.zip>          what a recorded test did and where it failed, as text
  bonker flaky <file:line>          why a test only sometimes passes: alone, on a slow machine, next to others
      --times 30  --project webkit      10 times each way without it, and it stops once it knows
  bonker servers [stop]             test servers that bonker test --warm left up
  bonker mcp                        the same commands as MCP tools on stdio
  bonker doctor                     what is installed

  --session <name>                  a browser of your own, for agents that work side by side
  --on <url>                        open, run one command, close: bonker shot --on localhost:3000 home.png
`

/** The part of the help that is about one command. A line can name more of them after "also". */
function helpFor(command: string): string | undefined {
  const lines = help.split('\n')
  const names = (line: string) => [line.trim().split(' ')[1], ...(line.split(/\balso\b/i)[1] ?? '').split(',').map((part) => part.trim().split(/[ .]/)[0])]
  const at = lines.findIndex((line) => line.startsWith('  bonker ') && names(line).includes(command))
  if (at < 0) return
  let end = at + 1
  while (/^ {6,}\S/.test(lines[end] ?? '')) end++
  return `${lines.slice(at, end).join('\n')}\n\nbonker help lists every command.\n`
}

async function doctor() {
  const { findBrowser } = await import('./engine/launch.ts')
  const { chromium, firefox, webkit } = await import('./api/browser.ts')
  const { ffmpegPath } = await import('./api/video.ts')
  let bad = 0
  for (const type of [chromium, webkit, firefox]) {
    const began = performance.now()
    try {
      const browser = await type.launch({ timeout: 20_000 })
      const page = await browser.newPage()
      await page.setContent('<h1>ok</h1>')
      await browser.close()
      process.stdout.write(`${type.name()}: ready in ${Math.round(performance.now() - began)} ms, ${findBrowser(type.name())}\n`)
    } catch (error) {
      bad++
      const [message = ''] = (error as Error).message.split('\n')
      const help = !/Timeout/.test(message) ? `install it with: npx playwright install --with-deps ${type.name()}`
        : process.platform === 'darwin' && type === webkit ? 'on a Mac it only starts for a user who is signed in on the screen, so not over plain ssh' : 'it is installed and does not answer'
      process.stdout.write(`${type.name()}: ${message}\n  ${help}\n`)
    }
  }
  const { spawnSync } = await import('node:child_process')
  process.stdout.write(spawnSync(ffmpegPath(), ['-version']).status === 0 ? `ffmpeg: ${ffmpegPath()}\n` : 'ffmpeg: missing, only films need it\n')
  return bad === 3 ? 1 : 0
}

async function version() { const { readFile } = await import('node:fs/promises'); return JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version as string }

async function agent(argv: string[]): Promise<number> {
  const { parse, words, Session } = await import('./agent/session.ts')
  const { send, serve, sessionName, sessions } = await import('./agent/remote.ts')
  if (argv[0] === '__serve') { await serve(argv[1]!); process.stdout.write('ready\n'); return -1 }
  const first = parse(argv)
  const name = typeof first.flags.session === 'string' ? first.flags.session : undefined
  const on = typeof first.flags.on === 'string' ? first.flags.on : undefined
  delete first.flags.session
  if (first.name === 'sessions') { const all = sessions(); process.stdout.write(all.length ? all.map((one) => `${one.name}  ${one.last} at ${one.at}  ${one.cwd}\n`).join('') : 'no session is open\n'); return 0 }
  const calls: Call[] = []
  if (first.name === 'do') {
    const lines = first.args.length ? first.args : await (async () => { const all: string[] = []; for await (const line of createInterface({ input: process.stdin })) all.push(line); return all })()
    for (const line of lines) if (line.trim() && !line.trim().startsWith('#')) calls.push({ ...parse(words(line)), cwd: process.cwd() })
  } else calls.push({ ...first, cwd: process.cwd() })
  let single: InstanceType<typeof Session> | undefined
  try {
    if (on || calls.every((call) => call.name === 'proof')) single = new Session()
    if (on) {
      const { args: _args, name: _name, flags } = first
      await single!.run({ name: 'open', args: [on], flags: { ...flags, quiet: true }, cwd: process.cwd() })
    }
    for (const [index, call] of calls.entries()) {
      delete call.flags.on
      const answer = single ? await single.run(call).catch((error: Error) => ({ failed: true, text: error.message })) : await send(sessionName(name), call, fileURLToPath(import.meta.url))
      const failed = 'failed' in answer && answer.failed
      ;(failed ? process.stderr : process.stdout).write(`${calls.length > 1 ? `${index ? '\n' : ''}> ${[call.name, ...call.args].join(' ')}\n` : ''}${answer.text}\n`)
      if (failed) return 1
    }
    return 0
  } finally { await single?.close() }
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  if (command === 'test') {
    if (rest.includes('--help') || rest.includes('-h')) { process.stdout.write(testHelp); return 0 }
    return runTests(parseTest(rest), entry)
  }
  if (!command || ['help', '--help', '-h'].includes(command)) { process.stdout.write(help); return 0 }
  if (rest.includes('--help')) { process.stdout.write(helpFor(command) ?? help); return 0 }
  if (command === '--version' || command === '-v') { process.stdout.write(`${await version()}\n`); return 0 }
  if (command === 'mcp') { const { mcp } = await import('./agent/mcp.ts'); await mcp(await version()); return 0 }
  if (command === 'doctor') return doctor()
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
