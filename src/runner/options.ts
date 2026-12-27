// What can be typed after `bonker test`.
import { readTrace } from '../trace/modes.ts'
import type { Options } from './run.ts'

export const testHelp = `bonker test [files...]          run a project's tests, Playwright files included, as they are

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
  --browser <name>              chromium, webkit, firefox or all, without a config
  --headed                      show the browser
  --tsconfig <file>             read import paths from this file, for every import
`

export function parseTest(args: string[]): Options {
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
