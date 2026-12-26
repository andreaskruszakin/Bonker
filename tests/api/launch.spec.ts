import { spawn } from 'node:child_process'
import { chmod, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'bonker-browser'

const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }

for (const signal of ['SIGTERM', 'SIGINT', 'exit'] as const) {
  test(`a browser that hangs while it starts goes away with its program (${signal})`, async ({ browserName }, info) => {
    test.skip(browserName !== 'chromium', 'no real browser takes part')
    const browser = info.outputPath('browser.sh')
    const note = info.outputPath('pid')
    await writeFile(browser, `#!/bin/bash\necho $$ > '${note}'\nsleep 600\n`)
    await chmod(browser, 0o755)
    const entry = fileURLToPath(new URL('../../dist/index.js', import.meta.url))
    const program = spawn(process.execPath, ['--input-type=module', '-e', `import { chromium } from ${JSON.stringify(entry)}; chromium.launch({ executablePath: ${JSON.stringify(browser)} }).catch(() => {}); ${signal === 'exit' ? 'setTimeout(() => process.exit(0), 700)' : ''}`])
    const ended = new Promise((resolve) => program.once('exit', resolve))
    let pid = 0
    await expect.poll(async () => (pid = Number(await readFile(note, 'utf8').catch(() => 0)))).toBeGreaterThan(0)
    expect(alive(pid)).toBe(true)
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
  await writeFile(join(folder, 'program.mjs'), `import { ${browserName} } from ${JSON.stringify(entry('index'))}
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
