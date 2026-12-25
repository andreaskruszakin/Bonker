import { execFileSync, spawn } from 'node:child_process'
import { chmod, readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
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
    await expect.poll(async () => (pid = Number(await readFile(note, 'utf8').catch(() => 0)))).toBeGreaterThan(0)
    expect(alive(pid)).toBe(true)
    // Nothing runs after SIGKILL, so what ends the browser then is set up once it has been silent for a second.
    if (signal === 'SIGKILL') await new Promise((resolve) => setTimeout(resolve, 1300))
    if (signal !== 'exit') program.kill(signal)
    await ended
    await expect.poll(() => alive(pid)).toBe(false)
  })
}
