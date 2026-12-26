// Which tests a run picks, checked by running Bonker and Playwright on the same small project.
import { execFile, execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'bonker'

test.skip(({ browserName }) => browserName !== 'chromium', 'no browser takes part, so once is enough')
test.setTimeout(120_000)

const tools = { bonker: join(process.cwd(), 'dist/cli.js'), playwright: join(process.cwd(), 'node_modules/@playwright/test/cli.js') }
const run = (tool: keyof typeof tools, folder: string, ...args: string[]) => new Promise<{ code: number; out: string; ran: string[] }>((resolve) => {
  const env = { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: '' }
  delete (env as Record<string, unknown>).CI
  execFile(process.execPath, [tools[tool], 'test', '--reporter', 'list', ...args], { cwd: folder, env }, (error, out, err) => {
    const ran = [...(out + err).matchAll(/^\s+(?:✓|✘|ok|x)\s+\d+ .*?› ([a-z]+ [a-z]+)/gm)].map((match) => match[1]!)
    resolve({ code: Number(error?.code ?? 0), out: out + err, ran: [...new Set(ran)].sort() })
  })
})
const files = {
  'package.json': '{ "type": "module" }',
  '.gitignore': 'node_modules\ntest-results\n',
  'playwright.config.ts': "import { limit } from './e2e/limit'\nexport default { testDir: 'e2e', timeout: limit, workers: 2 }\n",
  'e2e/limit.ts': 'export const limit = 20_000\n',
  'src/button.ts': 'export const button = 1\n',
  'e2e/price.ts': 'export const price = 30\n',
  'e2e/cart.ts': "export { price as total } from './price'\n",
  'e2e/buy.spec.ts': "import { expect, test } from '@playwright/test'\nimport { total } from './cart'\ntest('buys one', () => { expect(total).toBeGreaterThan(1) })\ntest('buys two', () => {})\n",
  'e2e/read.spec.ts': "import { test } from '@playwright/test'\ntest('reads one', () => {})\ntest.describe('group', () => { test('reads two', () => {}) })\n",
}
let folder: string
const write = (name: string, text: string) => { mkdirSync(join(folder, name, '..'), { recursive: true }); writeFileSync(join(folder, name), text) }
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: folder, stdio: 'pipe' })
test.beforeEach(() => {
  // The long name: Playwright's --only-changed finds nothing in a Windows folder reached by its short one.
  folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'bonker-switches-')))
  symlinkSync(join(process.cwd(), 'node_modules'), join(folder, 'node_modules'), 'junction')
  for (const [name, text] of Object.entries(files)) write(name, text)
  git('init', '-q')
  git('add', '-A')
  git('commit', '-qm', 'first')
})
test.afterEach(() => rmSync(folder, { recursive: true, force: true }))

test('--only-changed runs the tests that import a changed file, through any number of others', async () => {
  for (const tool of ['bonker', 'playwright'] as const) {
    write('e2e/price.ts', files['e2e/price.ts'])
    const none = await run(tool, folder, '--only-changed')
    expect([tool, none.code, none.ran]).toEqual([tool, 0, []])
    write('e2e/price.ts', 'export const price = 31\n')
    expect([tool, (await run(tool, folder, '--only-changed')).ran]).toEqual([tool, ['buys one', 'buys two']])
  }
  git('commit', '-qam', 'second')
  write('e2e/fresh.spec.ts', "import { test } from '@playwright/test'\ntest('opens one', () => {})\n")
  for (const tool of ['bonker', 'playwright'] as const) {
    expect([tool, (await run(tool, folder, '--only-changed')).ran]).toEqual([tool, ['opens one']])
    expect([tool, (await run(tool, folder, '--only-changed=HEAD~1')).ran]).toEqual([tool, ['buys one', 'buys two', 'opens one']])
  }
})
test('--only-changed says what it cannot know, and runs everything when the config changed', async () => {
  write('src/button.ts', 'export const button = 2\n')
  const app = await run('bonker', folder, '--only-changed')
  expect(app).toMatchObject({ code: 0, ran: [] })
  expect(app.out).toContain(`1 changed file is imported by no test, so --only-changed can't tell which tests use it: ${join('src', 'button.ts')}`)
  write('e2e/limit.ts', 'export const limit = 25_000\n')
  expect((await run('bonker', folder, '--only-changed')).ran).toHaveLength(4)
  const wrong = await run('bonker', folder, '--only-changed=nowhere')
  expect(wrong.code).toBe(1)
  expect(wrong.out).toContain('--only-changed asks git what changed: git diff nowhere')
})
test('a list picks the tests, and the inverted one leaves them out', async () => {
  write('some.txt', '# the slow ones\nbuy.spec.ts › buys two\nread.spec.ts > group\n')
  for (const tool of ['bonker', 'playwright'] as const) {
    expect([tool, (await run(tool, folder, '--test-list', 'some.txt')).ran.length]).toEqual([tool, 2])
    expect([tool, (await run(tool, folder, '--test-list-invert', 'some.txt')).ran]).toEqual([tool, ['buys one', 'reads one']])
  }
  const { out } = await run('bonker', folder, '--list', '-g', 'reads')
  write('all.txt', out)
  expect((await run('bonker', folder, '--test-list', 'all.txt')).out).toContain('2 passed')
})
test('a flaky test can fail the run, and the last failures can live elsewhere', async () => {
  write('e2e/buy.spec.ts', "import { expect, test } from '@playwright/test'\ntest('buys one', ({}, info) => { expect(info.retry).toBe(1) })\ntest('buys two', () => { expect(1).toBe(2) })\n")
  for (const tool of ['bonker', 'playwright'] as const) {
    expect((await run(tool, folder, 'buy', '--retries', '1', '-g', 'one')).code).toBe(0)
    expect((await run(tool, folder, 'buy', '--retries', '1', '-g', 'one', '--fail-on-flaky-tests')).code).toBe(1)
    await run(tool, folder, 'buy', '--retries', '1', '--last-failed-file', 'last.json')
    expect([tool, (await run(tool, folder, '--last-failed', '--last-failed-file', 'last.json')).ran]).toEqual([tool, ['buys two']])
  }
})
test('a snapshot can be ignored, a run can have a limit, and a reporter can be added', async () => {
  write('e2e/buy.spec.ts', "import { expect, test } from '@playwright/test'\ntest('buys one', () => { expect('a').toMatchSnapshot('a.txt') })\n")
  write('e2e/slow.spec.ts', "import { test } from '@playwright/test'\ntest('waits long', async () => { await new Promise((done) => setTimeout(done, 15_000)) })\n")
  for (const tool of ['bonker', 'playwright'] as const) {
    expect((await run(tool, folder, 'buy', '--update-snapshots=none')).code).toBe(1)
    expect((await run(tool, folder, 'buy', '--update-snapshots=none', '--ignore-snapshots')).code).toBe(0)
    const late = await run(tool, folder, 'slow', '--global-timeout', '1500')
    expect(late.code).not.toBe(0)
    expect(late.out).toMatch(/Timed out waiting 1.5s/)
    const { out } = await run(tool, folder, 'read', '--add-reporter', 'json')
    expect(out).toContain('"suites"')
    expect(out).toContain('2 passed')
  }
})
test('a web server can say that it is up, and where', async () => {
  write('server.mjs', "import { createServer } from 'node:http'\nconst server = createServer((_, response) => response.end('hello')).listen(0, '127.0.0.1', () => setTimeout(() => console.log('Listening on port ' + server.address().port), 200))\n")
  write('playwright.config.ts', "export default { testDir: 'e2e', webServer: { command: 'node server.mjs', wait: { stdout: /port (?<shop_port>\\d+)/ } } }\n")
  write('e2e/buy.spec.ts', "import { expect, test } from '@playwright/test'\ntest('buys one', async () => { expect(await (await fetch('http://127.0.0.1:' + process.env.SHOP_PORT)).text()).toBe('hello') })\n")
  for (const tool of ['bonker', 'playwright'] as const) expect([tool, (await run(tool, folder, 'buy')).code]).toEqual([tool, 0])
})

// Each test writes down when it starts and ends, so the order and the overlaps can be read afterwards.
const diary = "import { appendFileSync } from 'node:fs'\nexport const note = (line: string) => appendFileSync(process.env.DIARY!, line + '\\n')\nexport const work = async (name: string) => { note('+' + name); await new Promise((done) => setTimeout(done, 400)); note('-' + name) }\n"
const read = (name: string) => readFileSync(join(folder, name), 'utf8').trim().split('\n')
/** The most tests out of `names` that ran at the same time. */
const most = (lines: string[], names: string[]) => { let now = 0; let top = 0; for (const line of lines) if (names.includes(line.slice(1))) { now += line[0] === '+' ? 1 : -1; top = Math.max(top, now) } return top }

test('two tests with one lock never run at the same time', async () => {
  write('e2e/diary.ts', diary)
  write('playwright.config.ts', "export default { testDir: 'e2e', workers: 4, fullyParallel: true }\n")
  write('e2e/locks.spec.ts', "import { test } from '@playwright/test'\nimport { work } from './diary'\nfor (const name of ['a', 'b', 'c']) test('locks ' + name, { lock: 'mail' }, () => work(name))\ntest('free d', () => work('d'))\ntest('free e', () => work('e'))\ntest('alone f', { lock: '-exclusive-' }, () => work('f'))\n")
  write('e2e/more.spec.ts', "import { test } from '@playwright/test'\nimport { work } from './diary'\ntest.describe.configure({ lock: 'mail' })\ntest('locks g', () => work('g'))\ntest('locks h', () => work('h'))\n")
  for (const tool of ['bonker', 'playwright'] as const) {
    process.env.DIARY = join(folder, `${tool}.txt`)
    const { code } = await run(tool, folder, 'locks', 'more')
    expect([tool, code]).toEqual([tool, 0])
    const lines = read(`${tool}.txt`)
    expect([tool, lines.length]).toEqual([tool, 16])
    expect([tool, most(lines, ['a', 'b', 'c', 'g', 'h'])]).toEqual([tool, 1])
    expect(most(lines, ['a', 'b', 'c', 'd', 'e', 'g', 'h'])).toBeGreaterThan(1)
    expect([tool, lines[lines.indexOf('+f') + 1]]).toEqual([tool, '-f'])
  }
})
test('a retry can wait for the other tests, or for them to be over', async () => {
  write('e2e/diary.ts', diary)
  write('e2e/again.spec.ts', "import { expect, test } from '@playwright/test'\nimport { note, work } from './diary'\ntest.describe.configure({ mode: 'parallel' })\nfor (const name of ['a', 'b']) test('again ' + name, async ({}, info) => { if (!info.retry) { note('x' + name); expect(1).toBe(2) } await work(name) })\nfor (const name of ['c', 'd', 'e', 'f']) test('again ' + name, () => work(name))\n")
  for (const tool of ['bonker', 'playwright'] as const) for (const strategy of ['deferred', 'isolated']) {
    write('playwright.config.ts', `export default { testDir: 'e2e', workers: 2, retries: 1, retryStrategy: '${strategy}' }\n`)
    process.env.DIARY = join(folder, `${tool}-${strategy}.txt`)
    expect([tool, strategy, (await run(tool, folder, 'again')).code]).toEqual([tool, strategy, 0])
    const lines = read(`${tool}-${strategy}.txt`)
    const first = Math.min(lines.indexOf('+a'), lines.indexOf('+b'))
    expect([tool, strategy, ['c', 'd', 'e', 'f'].every((name) => lines.indexOf(`+${name}`) < first)]).toEqual([tool, strategy, true])
    if (strategy === 'isolated') expect([tool, most(lines.slice(first), ['a', 'b', 'c', 'd', 'e', 'f'])]).toEqual([tool, 1])
  }
})
test('a project can sit out until it is named, and a passing test can leave nothing behind', async () => {
  write('playwright.config.ts', "export default { testDir: 'e2e', preserveOutput: 'failures-only', projects: [{ name: 'usual' }, { name: 'slow', default: false }] }\n")
  write('e2e/keep.spec.ts', "import { writeFileSync } from 'node:fs'\nimport { expect, test } from '@playwright/test'\ntest('keep one', ({}, info) => { writeFileSync(info.outputPath('a.txt'), 'a') })\ntest('keep two', ({}, info) => { writeFileSync(info.outputPath('b.txt'), 'b'); expect(1).toBe(2) })\n")
  for (const tool of ['bonker', 'playwright'] as const) {
    const usual = await run(tool, folder, 'keep')
    expect(usual.out).not.toContain('[slow]')
    const kept = readdirSync(join(folder, 'test-results'), { recursive: true }).map(String).filter((name) => name.endsWith('.txt'))
    expect([tool, kept.length, kept[0]?.endsWith('b.txt')]).toEqual([tool, 1, true])
    expect((await run(tool, folder, 'keep', '--project', 'slow')).out).toContain('[slow]')
  }
})
