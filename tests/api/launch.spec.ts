import { spawn } from 'node:child_process'
import { chmod, readFile, writeFile } from 'node:fs/promises'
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
