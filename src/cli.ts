#!/usr/bin/env node
import { pathToFileURL } from 'node:url'
import { runTests, type Options } from './runner/run.ts'

const entry = new URL('./shim.js', import.meta.url).href
const help = `bonker test [files...]          run a project's tests, Playwright files included, as they are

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
  --reporter <name>             list, line, dot, json, junit, github
  -u, --update-snapshots        save new pictures
  --list                        print the tests, run nothing
  --shard <n/total>             one part of the suite
  --browser <name>              chromium or webkit, without a config
  --headed                      show the browser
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
      case '--trace': case '--tsconfig': case '--ui-host': case '--ui-port': value(); break
      case '--debug': case '--ui': throw new Error(`${arg} is not available in Bonker. A failed test leaves error-context.md with the page, console and requests in it.`)
      default:
        if (arg.startsWith('-')) throw new Error(`unknown option '${arg}'\n\n${help}`)
        options.files.push(arg)
    }
  }
  return options
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)
  if (command === 'test') {
    if (rest.includes('--help') || rest.includes('-h')) { process.stdout.write(help); return 0 }
    return runTests(parseTest(rest), entry)
  }
  process.stdout.write(help)
  return command && !['help', '--help', '-h'].includes(command) ? 1 : 0
}
process.stdout.on('error', () => process.exit(1))
main().then((code) => { process.exitCode = code; setTimeout(() => process.exit(code), 500).unref() }, (error) => { process.stderr.write(`${error?.stack ?? error}\n`); process.exit(1) })
void pathToFileURL
