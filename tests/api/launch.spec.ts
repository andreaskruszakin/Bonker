import { execFileSync, spawn } from 'node:child_process'
import { chmod, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { expect, test } from 'bonker-browser'

const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
/** A program that takes any argument, writes its process id to `note` and then does nothing. */
async function hanging(folder: (name: string) => string, note: string) {
  if (process.platform !== 'win32') {
    const path = folder('browser.sh')
    await writeFile(path, `#!/bin/bash\necho $$ > '${note}'\nsleep 600\n`)
    await chmod(path, 0o755)
    return path
  }
  // Windows only starts a real .exe, and its own PowerShell can make one.
  const path = folder('browser.exe')
  const code = `class Hang { static void Main() { System.IO.File.WriteAllText(@"${note}", System.Diagnostics.Process.GetCurrentProcess().Id.ToString()); System.Threading.Thread.Sleep(600000); } }`
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Add-Type -OutputType ConsoleApplication -OutputAssembly '${path}' -TypeDefinition '${code}'`])
  return path
}

// On Windows every one of these signals ends the program at once, the way SIGKILL does elsewhere.
for (const signal of ['SIGTERM', 'SIGINT', 'SIGKILL', 'exit'] as const) {
  test(`a browser that hangs while it starts goes away with its program (${signal})`, async ({ browserName }, info) => {
    test.skip(browserName !== 'chromium', 'no real browser takes part')
    const note = info.outputPath('pid')
    const browser = await hanging((name) => info.outputPath(name), note)
    const entry = pathToFileURL(resolve(import.meta.dirname, '../../dist/index.js')).href
    const program = spawn(process.execPath, ['--input-type=module', '-e', `import { chromium } from ${JSON.stringify(entry)}; chromium.launch({ executablePath: ${JSON.stringify(browser)} }).catch(() => {}); ${signal === 'exit' ? 'setTimeout(() => process.exit(0), 700)' : ''}`])
    const ended = new Promise((resolve) => program.once('exit', resolve))
    let pid = 0
    await expect.poll(async () => (pid = Number(await readFile(note, 'utf8').catch(() => 0))), { intervals: [50] }).toBeGreaterThan(0)
    expect(alive(pid)).toBe(true)
    // Nothing runs after SIGKILL, so what ends the browser then is set up once it has been silent for a second.
    if (signal === 'SIGKILL') await new Promise((resolve) => setTimeout(resolve, 1300))
    if (signal !== 'exit') program.kill(signal)
    await ended
    await expect.poll(() => alive(pid)).toBe(false)
  })
}

test('nothing stays in the temp folder, not even after a worker was killed', async ({ browserName }, info) => {
  test.setTimeout(60_000)
  const folder = info.outputPath('project')
  const temp = info.outputPath('temp')
  await mkdir(folder, { recursive: true })
  await mkdir(temp)
  const entry = (name: string) => fileURLToPath(new URL(`../../dist/${name}.js`, import.meta.url))
  await writeFile(join(folder, 'program.mjs'), `import { ${browserName} } from ${JSON.stringify(pathToFileURL(entry('index')).href)}
const page = await (await ${browserName}.launch()).newPage()
await page.setContent('<input type="file">')
await page.locator('input').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('a') })
process.exit(0)`)
  await writeFile(join(folder, 'page.spec.mjs'), `import { test } from '@playwright/test'
test('open', async ({ page }) => { await page.setContent('<h1>Hi</h1>') })
test('killed', async ({ page }) => { await page.setContent('<h1>Hi</h1>'); process.kill(process.pid, 'SIGKILL') })`)
  const run = (...args: string[]) => new Promise((resolve) => spawn(process.execPath, args, { cwd: folder, env: { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp } }).once('exit', resolve))
  const left = async () => (await Promise.all((await readdir(temp)).filter((name) => name.startsWith('bonker')).map(async (name) => (name.startsWith('bonker-scratch-') ? readdir(join(temp, name)) : [name])))).flat()
  expect(await run('program.mjs')).toBe(0)
  await expect.poll(left).toEqual([])
  expect(await run(entry('cli'), 'test', '--browser', browserName)).toBe(1)
  await expect.poll(left).toEqual([])
})

// A browser that has stopped answering stands in for a slow one, which goes on writing after its worker is gone.
test('the browser of a worker that was killed ends with it, one that hangs too', async ({ browserName, playwright }, info) => {
  test.skip(process.platform === 'win32', 'Windows ends it with the worker')
  const folder = info.outputPath('project')
  await mkdir(folder, { recursive: true })
  const note = join(folder, 'pid')
  const wrapped = join(folder, 'browser.sh')
  await writeFile(wrapped, `#!/bin/sh\necho $$ > '${note}'\nexec '${playwright[browserName].executablePath()}' "$@"\n`)
  await chmod(wrapped, 0o755)
  await writeFile(join(folder, 'page.spec.mjs'), `import { readFileSync } from 'node:fs'
import { test } from '@playwright/test'
test.use({ launchOptions: { executablePath: ${JSON.stringify(wrapped)} } })
test('killed', async ({ page }) => {
  await page.setContent('<h1>Hi</h1>')
  process.kill(-Number(readFileSync(${JSON.stringify(note)}, 'utf8')), 'SIGSTOP')
  process.kill(process.pid, 'SIGKILL')
})`)
  const cli = fileURLToPath(new URL('../../dist/cli.js', import.meta.url))
  await new Promise((resolve) => spawn(process.execPath, [cli, 'test', '--browser', browserName], { cwd: folder }).once('exit', resolve))
  const pid = Number(await readFile(note, 'utf8'))
  try { await expect.poll(() => alive(pid)).toBe(false) } finally { if (alive(pid)) process.kill(-pid, 'SIGKILL') }
})

// Here the real browser's own words are held back after a page is there, and the crash is ours.
test('a Firefox page that dies while it starts fails at once, and nobody waits for it', async ({ browserName, playwright }) => {
  test.skip(browserName !== 'firefox', 'only Firefox says so in this way')
  const browser = await playwright.firefox.launch()
  try {
    const { pipe } = (browser as any)._driver
    const { onmessage } = pipe
    let dead: string | undefined
    pipe.onmessage = (message: any) => {
      if (dead && message.sessionId === dead) return
      onmessage(message)
      if (dead || message.method !== 'Browser.attachedToTarget') return
      const sessionId = dead = message.params.sessionId
      setTimeout(() => onmessage({ method: 'Page.crashed', params: {}, sessionId }), 50)
    }
    const context = await browser.newContext()
    await expect(context.newPage()).rejects.toThrow('Page crashed')
    const page = await context.newPage()
    expect(context.pages()).toEqual([page])
  } finally { await browser.close() }
})
