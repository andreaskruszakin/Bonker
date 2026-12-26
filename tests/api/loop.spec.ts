import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises'
import { connect, createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'bonker-browser'

// What an agent does all day: run a test, read why it failed, change something, run it again.

const page = (body: string) => `<title>Settings</title><h1>Settings</h1><a href="#b">Billing</a>
<form class="card profile-card"><label>Email address <input id="email-input"></label><button data-testid="save-profile">Save changes</button><button disabled>Delete account</button></form>
<input placeholder="Search invoices">
<ul><li>One</li><li>Two</li></ul>${body}`
const failure = (work: Promise<unknown>) => work.then(() => { throw new Error('It should have failed') }, (error: Error) => error.message)

test.describe('an element that is not there', () => {
  const cases: [string, (page: any) => any, string[]][] = [
    ['another name', (page) => page.getByRole('button', { name: 'Save profile changes' }), ['2 elements have the role button, none with that name', "getByRole('button', { name: 'Save changes', exact: true })"]],
    ['another role', (page) => page.getByRole('button', { name: 'Billing' }), ["getByRole('link', { name: 'Billing', exact: true })"]],
    ['a misspelt test id', (page) => page.getByTestId('save-profil'), ['data-testid="save-profile"']],
    ['a misspelt label', (page) => page.getByLabel('E-mail adress'), ["getByRole('textbox', { name: 'Email address', exact: true })"]],
    ['a placeholder taken for a label', (page) => page.getByLabel('Search invoices'), ["getByRole('textbox', { name: 'Search invoices', exact: true }) (that is its placeholder, not a label)"]],
    ['a label taken for a placeholder', (page) => page.getByPlaceholder('Email address'), ["getByRole('textbox', { name: 'Email address', exact: true }) (that is its label, not a placeholder)"]],
    ['a part of the selector', (page) => page.locator('.card .profile-cards #email'), ['Nothing on the page matches .profile-cards or #email', "locator('.profile-card')", "locator('#email-input')"]],
    ['too few', (page) => page.getByRole('listitem').nth(4), ['Only 2 elements match before the position is counted']],
    ['a filter', (page) => page.getByRole('listitem').filter({ hasText: 'Three' }), ['2 elements match before the filter, none after it']],
    ['inside a frame', (page) => page.getByRole('button', { name: 'Pay now' }), [`frameLocator('[name="pay"]')`]],
  ]
  for (const [name, locate, says] of cases) test(`${name}: the error names what comes closest`, async ({ page: tab }) => {
    await tab.setContent(page('<iframe name="pay" srcdoc="<button>Pay now</button>"></iframe>'))
    await tab.frameLocator('iframe').getByRole('button').waitFor()
    const message = await failure(locate(tab).click({ timeout: 1000 }))
    for (const part of says) expect(message).toContain(part)
  })
  test('a renamed button is on the list, before the ones that cannot be clicked', async ({ page: tab }) => {
    await tab.setContent(`<div inert>${['Add ink', 'Add paper', 'Add ruler', 'Add stamp', 'Add tape'].map((name) => `<button>${name}</button>`).join('')}</div><dialog><button>Pay now</button></dialog><script>document.querySelector('dialog').showModal()</script>`)
    const message = await failure(tab.getByRole('button', { name: 'Submit' }).click({ timeout: 1000 }))
    expect(message.split('Closest:')[1]!.trim().split('\n').slice(0, 2).map((line) => line.trim())).toEqual(["- getByRole('button', { name: 'Pay now', exact: true })", "- getByRole('button', { name: 'Add ink', exact: true }) (inert)"])
  })
  test('a click that goes through the element says why', async ({ page: tab }) => {
    await tab.setContent('<div id="app" inert><button>One</button></div><div id="veil" style="pointer-events: none"><p><button>Two</button></p></div>')
    expect(await failure(tab.getByRole('button', { name: 'One' }).click({ timeout: 1000 }))).toMatch(/intercepts pointer events, because <div inert id="app">.* is inert/)
    expect(await failure(tab.getByRole('button', { name: 'Two' }).click({ timeout: 1000 }))).toMatch(/intercepts pointer events, because <div id="veil".*> has pointer-events: none/)
  })
  test('an assertion says the same, and several matches each get their own locator', async ({ page: tab }) => {
    await tab.setContent(page(''))
    expect(await failure(expect(tab.getByText('Save changess')).toBeVisible({ timeout: 1000 }))).toContain("getByRole('button', { name: 'Save changes', exact: true })")
    expect(await failure(tab.getByRole('listitem').click())).toContain("2) <li>Two</li> aka getByText('Two', { exact: true })")
  })
})

test.describe('waiting without a limit of its own', () => {
  test('ends once the page is still and nothing loads', async ({ page: tab }) => {
    await tab.setContent(page(''))
    // With this set, nobody can be sure that nothing changes, and only the stillness counts.
    await tab.evaluate(() => { setInterval(() => {}, 10_000) })
    const start = Date.now()
    expect(await failure(tab.getByRole('button', { name: 'Nope' }).click())).toMatch(/Timeout after \d\.\d s of \d+ s, because the page had stopped changing/)
    expect(await failure(tab.getByRole('button', { name: 'Delete account' }).click())).toContain('element is not enabled')
    expect(Date.now() - start).toBeLessThan(15_000)
  })
  test('goes on while something moves or loads', async ({ page: tab }) => {
    await tab.route('**/slow', async (route) => { await new Promise((done) => setTimeout(done, 6500)); await route.fulfill({ body: 'late' }) })
    await tab.route('**/start', (route) => route.fulfill({ contentType: 'text/html', body: `<script>fetch('/slow').then((r) => r.text()).then((text) => { document.body.innerHTML = '<button>' + text + '</button>' })</script>` }))
    await tab.goto('http://bonker.test/start')
    await tab.getByRole('button', { name: 'late' }).click()
    await tab.setContent('<style>@keyframes turn{to{transform:rotate(1turn)}}</style><i style="display:block;width:9px;height:9px;animation:turn 1s linear infinite"></i><script>setTimeout(() => { document.body.innerHTML = "<button>done</button>" }, 6500)</script>')
    await tab.getByRole('button', { name: 'done' }).click()
  })
  test('counts a request that Firefox reports before the page that sent it', async ({ page: tab, browserName }) => {
    test.skip(browserName !== 'firefox', 'the other engines report both in order')
    // The browser's process reports requests and the page's process everything else. One page in 25 comes in this order
    // by itself, and here every one does, because the page's process is a little late with all of its news.
    const events = (tab as any).driver.events
    const emit = events.emit.bind(events)
    events.emit = (name: string, event: unknown) => { if (name.startsWith('Network.')) emit(name, event); else setTimeout(() => emit(name, event), 50) }
    let answer: (() => void) | undefined
    await tab.route('**/slow', async (route) => { await new Promise<void>((resolve) => { answer = resolve }); await route.fulfill({ body: 'late' }) })
    await tab.route('**/start', (route) => route.fulfill({ contentType: 'text/html', body: `<script>fetch('/slow')</script>` }))
    await tab.goto('http://bonker.test/start')
    await expect.poll(() => Boolean(answer)).toBe(true)
    let idle = false
    const done = tab.waitForLoadState('networkidle').then(() => { idle = true })
    await tab.waitForTimeout(1000)
    expect(idle).toBe(false)
    answer!()
    await done
  })
  test('keeps to a limit that was given', async ({ page: tab }) => {
    await tab.setContent('<script>setTimeout(() => { document.body.innerHTML = "<button>done</button>" }, 6500)</script>')
    await tab.getByRole('button', { name: 'done' }).click({ timeout: 9000 })
  })
})

// ---- the commands

const cli = fileURLToPath(new URL('../../dist/cli.js', import.meta.url))
const root = fileURLToPath(new URL('../..', import.meta.url))
let runtime = ''
const bonker = (cwd: string, ...args: string[]) => new Promise<{ code: number; text: string }>((resolve) => {
  execFile(process.execPath, [cli, ...args], { cwd, env: { ...process.env, XDG_RUNTIME_DIR: runtime, BONKER_SESSION: basename(cwd) } }, (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, text: stdout + stderr }))
})
const freePort = () => new Promise<number>((resolve) => { const server = createServer(); server.listen(0, '127.0.0.1', () => { const { port } = server.address() as AddressInfo; server.close(() => resolve(port)) }) })
/** A small project with a server that says when it was started. */
async function project(folder: string, files: Record<string, string>) {
  const port = await freePort()
  await mkdir(join(folder, 'node_modules'), { recursive: true })
  await symlink(root, join(folder, 'node_modules', 'bonker-browser'), 'junction')
  const all: Record<string, string> = {
    'package.json': '{ "type": "module" }',
    'server.mjs': `import { createServer } from 'node:http'; const born = Date.now(); createServer((request, response) => { response.setHeader('content-type', 'text/html'); response.end('<p>' + born + '</p><button>Pay</button>') }).listen(${port}, '127.0.0.1')`,
    'bonker.config.ts': `export default { use: { baseURL: 'http://127.0.0.1:${port}' }, webServer: { command: 'node server.mjs', url: 'http://127.0.0.1:${port}', reuseExistingServer: false } }`,
    ...files,
  }
  for (const [name, text] of Object.entries(all)) await writeFile(join(folder, name), text)
  return port
}

test.describe('the commands', () => {
  // Notes about sessions and servers go in a folder of the test's own. A socket's path has to be short.
  test.beforeAll(async () => { runtime = await mkdtemp(join(tmpdir(), 'bk-')) })
  test.afterAll(async () => { await rm(runtime, { recursive: true, force: true }) })
  test.beforeEach(({ browserName }) => { test.skip(browserName !== 'chromium', 'the commands pick their own browser'); test.setTimeout(60_000) })

  test('--warm finds the server of the run before, until its settings change', async ({}, info) => {
    const folder = info.outputPath('warm')
    const port = await project(folder, { 'born.spec.ts': `import { test } from 'bonker-browser/test'; test('born', async ({ page }) => { await page.goto('/'); console.log('born', await page.locator('p').textContent()) })` })
    const born = async (...flags: string[]) => /born (\d+)/.exec((await bonker(folder, 'test', ...flags)).text)?.[1]
    try {
      const first = await born('--warm')
      expect(first).toBeTruthy()
      expect(await born('--warm')).toBe(first)
      expect((await bonker(folder, 'servers')).text).toContain(`http://127.0.0.1:${port}  node server.mjs`)
      // Without the flag a server that is already there is a mistake, as the config says.
      expect((await bonker(folder, 'test')).text).toContain('is already used')
      await utimes(join(folder, 'package.json'), new Date(), new Date())
      expect(await born('--warm')).not.toBe(first)
    } finally { expect((await bonker(folder, 'servers', 'stop')).text).toContain('stopped') }
    await expect(fetch(`http://127.0.0.1:${port}`)).rejects.toThrow()
    // The process that keeps the server can be killed, and then the server must not stay behind.
    expect(await born('--warm')).toBeTruthy()
    const notes = join(runtime, 'bonker', 'servers')
    const [note] = (await readdir(notes)).filter((name) => name.endsWith('.json'))
    process.kill(JSON.parse(await readFile(join(notes, note!), 'utf8')).pid, 'SIGKILL')
    await expect.poll(() => fetch(`http://127.0.0.1:${port}`).then(() => 'up', () => 'gone')).toBe('gone')
  })

  test('a kept server stays for as long as somebody uses it', async ({}, info) => {
    const folder = info.outputPath('used')
    const port = await project(folder, { 'born.spec.ts': `import { test } from 'bonker-browser/test'; test('born', async ({ page }) => { await page.goto('/'); console.log('born', await page.locator('p').textContent()) })` })
    await writeFile(join(folder, 'bonker.config.ts'), (await readFile(join(folder, 'bonker.config.ts'), 'utf8')).replace('reuseExistingServer: false', 'reuseExistingServer: true'))
    const born = async (...flags: string[]) => /born (\d+)/.exec((await bonker(folder, 'test', ...flags)).text)?.[1]
    try {
      const first = await born('--warm')
      const notes = join(runtime, 'bonker', 'servers')
      const written = (await readdir(notes)).filter((name) => name.endsWith('.json')).map((name) => join(notes, name))
      const note = written[(await Promise.all(written.map((path) => readFile(path, 'utf8')))).findIndex((text) => text.includes(`:${port}`))]!
      const age = async () => (Date.now() - (await stat(note)).mtimeMs) / 60_000
      const makeOld = (minutes: number) => { const then = new Date(Date.now() - minutes * 60_000); return utimes(note, then, then) }
      // A run that only finds the server uses it as much as one that asked for it.
      await makeOld(9)
      expect(await born()).toBe(first)
      expect(await age()).toBeLessThan(1)
      // So does a page that is open on it, which no run knows about.
      const visitor = connect(port, '127.0.0.1')
      await once(visitor, 'connect')
      await makeOld(30)
      await expect.poll(age).toBeLessThan(1)
      visitor.destroy()
      expect((await fetch(`http://127.0.0.1:${port}`)).ok).toBe(true)
    } finally { await bonker(folder, 'servers', 'stop') }
  })

  test('--hold leaves the failed test open for the commands', async ({}, info) => {
    const folder = info.outputPath('hold')
    await project(folder, { 'pay.spec.ts': `import { expect, test } from 'bonker-browser/test'; test('pays', async ({ page }) => { await page.goto('/'); await page.evaluate(() => { document.querySelector('button').onclick = () => { document.querySelector('p').textContent = 'Paid' } }); await expect(page.getByText('Paid')).toBeVisible({ timeout: 300 }) })` })
    try {
      const run = await bonker(folder, 'test', '--hold')
      expect(run.code).toBe(1)
      expect(run.text).toContain('"pays" is still open where it failed')
      expect((await bonker(folder, 'look')).text).toContain('button "Pay"')
      expect((await bonker(folder, 'click', 'Pay')).text).toContain('Paid')
      expect((await bonker(folder, 'expect', 'Paid')).code).toBe(0)
    } finally { await bonker(folder, 'close'); await bonker(folder, 'servers', 'stop') }
    expect((await bonker(folder, 'sessions')).text).toContain('no session is open')
  })

  test('flaky tells a shared file from bad luck', async ({}, info) => {
    test.setTimeout(120_000)
    const folder = info.outputPath('flaky')
    // The file stays once it is written, so the two tests need not overlap to the millisecond.
    const lock = JSON.stringify(join(folder, 'lock'))
    await project(folder, { 'bonker.config.ts': 'export default {}', 'two.spec.ts': `import { existsSync, writeFileSync } from 'node:fs'
import { expect, test } from 'bonker-browser/test'
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
test('reads', async () => { for (let i = 0; i < 8; i++) { expect(existsSync(${lock})).toBe(false); await pause(50) } })
test('writes', async () => { writeFileSync(${lock}, '') })
test('never', async () => { expect(1).toBe(2) })` })
    const { text, code } = await bonker(folder, 'flaky', 'two.spec.ts:4', 'two.spec.ts:6', '--times', '6')
    expect(code).toBe(1)
    expect(text).toMatch(/reads\n  by itself +failed 0 of \d/)
    expect(text).toContain('It only fails next to other tests')
    expect(text).toMatch(/It failed all \d times, so it is broken/)
  })
  test('flaky stops once it knows, names the wait to blame and leaves the last run alone', async ({}, info) => {
    const folder = info.outputPath('sleeps')
    await project(folder, { 'bonker.config.ts': 'export default {}', 'three.spec.ts': `import { expect, test } from 'bonker-browser/test'
test('is broken', async () => { expect(1).toBe(2) })
test('sleeps', async ({ page }, info) => {
  await page.waitForTimeout(20)
  expect(info.repeatEachIndex % 2).toBe(0)
})` })
    await bonker(folder, 'test', '-g', 'is broken')
    const { text } = await bonker(folder, 'flaky', 'three.spec.ts:3', '--times', '4')
    expect(text).toMatch(/by itself +failed 2 of 4/)
    expect(text).not.toContain('on a slow machine')
    expect(text).toMatch(/This line waits for a length of time.*\n +three\.spec\.ts:4  await page\.waitForTimeout\(20\)/)
    expect((await bonker(folder, 'test', '--last-failed')).text).toMatch(/1 failed\n.*is broken/)
  })
  test('the same failure in another browser is told once', async ({}, info) => {
    const folder = info.outputPath('twice')
    await project(folder, { 'bonker.config.ts': `export default { projects: [{ name: 'one' }, { name: 'two' }] }`, 'same.spec.ts': `import { expect, test } from 'bonker-browser/test'
test('adds up', async () => { expect(1).toBe(2) })
test('differs', async ({}, info) => { expect(info.project.name).toBe('three') })` })
    const { text } = await bonker(folder, 'test')
    expect(text.match(/Fails the same way as \d/g)).toHaveLength(1)
    expect(text).toMatch(/\[two\] › same\.spec\.ts:2:1 › adds up\n\n    Fails the same way as 1\./)
    expect(text).toContain('Received: "two"')
  })
  test('the answers say what blocks the page and what has come and gone', async ({}, info) => {
    const folder = info.outputPath('blocked')
    await mkdir(folder, { recursive: true })
    await writeFile(join(folder, 'page.html'), `<title>Shop</title><div id="app"><button onclick="document.querySelector('dialog').showModal(); app.inert = true">Cart</button><button>Add</button></div><dialog aria-label="Checkout"><button onclick="this.parentElement.close(); const box = document.createElement('p'); box.textContent = 'Thank you'; document.body.append(box); setTimeout(() => box.remove(), 700)">Pay</button></dialog>`)
    try {
      await bonker(folder, 'open', 'page.html')
      expect((await bonker(folder, 'click', 'Cart')).text).toContain('only the dialog "Checkout" can be used now, not the page behind it')
      expect((await bonker(folder, 'click', 'Pay')).text).toContain('nothing in <div inert id="app"> can be used now, because it is inert')
      await new Promise((done) => setTimeout(done, 800))
      const { text, code } = await bonker(folder, 'expect', 'Thank you', '--timeout', '200')
      expect(code).toBe(1)
      expect(text).toMatch(/"Thank you" was there \d+ s ago, right after this: clicked button "Pay"\. It has gone since\./)
    } finally { await bonker(folder, 'close') }
    expect((await bonker(folder, 'flaky', '--help')).text).toMatch(/^ {2}bonker flaky <file:line>.*\n +--times 30/)
    expect((await bonker(folder, 'dblclick', '--help')).text).toContain('also dblclick')
    expect((await bonker(folder, 'help', 'dblclick')).text).toBe((await bonker(folder, 'dblclick', '--help')).text)
  })

  test('a repeated test runs beside its neighbours, however long it takes', async ({}, info) => {
    const folder = info.outputPath('repeats')
    const log = join(folder, 'order.txt')
    await project(folder, { 'bonker.config.ts': 'export default {}', 'three.spec.ts': `import { appendFileSync } from 'node:fs'
import { test } from 'bonker-browser/test'
for (const [name, ms] of [['long', 300], ['short', 0], ['tiny', 0]]) test(name, async () => { appendFileSync(${JSON.stringify(log)}, name + ' '); await new Promise((done) => setTimeout(done, ms)) })` })
    // The first run is where Bonker learns which test takes longest.
    await bonker(folder, 'test')
    await writeFile(log, '')
    await bonker(folder, 'test', '--repeat-each', '3', '--workers', '3', '--fully-parallel')
    const order = (await readFile(log, 'utf8')).trim().split(' ')
    expect(order).toHaveLength(9)
    expect(order.indexOf('short')).toBeLessThan(order.lastIndexOf('long'))
  })

  test('open waits for a server that is still starting', async ({}, info) => {
    const folder = info.outputPath('late')
    const port = await project(folder, {})
    const child = execFile(process.execPath, ['-e', `setTimeout(() => import('./server.mjs'), 4000)`], { cwd: folder })
    try {
      const opened = await bonker(folder, 'open', `127.0.0.1:${port}`)
      expect(opened.text).toContain('button "Pay"')
      expect(opened.text).toMatch(/waited [\d.]+ s for the server/)
    } finally { child.kill(); await bonker(folder, 'close') }
  })
})
