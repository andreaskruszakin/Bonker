import { execFile, execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { join, resolve } from 'node:path'
import { expect, test } from 'bonker-browser'
import { below, processes } from '../../scripts/processes.mjs'

// What is left running after Bonker ends, however it ends. The answer comes from the system's own list
// of processes, and only from the ones that this test's Bonker started.
const cli = resolve(import.meta.dirname, '../../dist/cli.js')
const windows = process.platform === 'win32'
type Process = { pid: number; parent: number; command: string }
const left = (started: Process[]) => { const now = processes(); return started.filter(({ pid, command }) => now.some((one) => one.pid === pid && one.command === command)).map(({ command }) => command) }
const freePort = () => new Promise<number>((done) => { const server = createServer().listen(0, '127.0.0.1', () => { const { port } = server.address() as AddressInfo; server.close(() => done(port)) }) })

/** Ctrl+C goes to everything in the terminal at once. */
function pressCtrlC(pid: number) {
  if (!windows) { process.kill(-pid, 'SIGINT'); return }
  const calls = ['FreeConsole()', 'AttachConsole(uint id)', 'SetConsoleCtrlHandler(System.IntPtr handler, bool add)', 'GenerateConsoleCtrlEvent(uint type, uint group)'].map((call) => `[DllImport("kernel32.dll")] public static extern bool ${call};`).join(' ')
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$k = Add-Type -PassThru -Namespace W -Name K -MemberDefinition '${calls}'; [void]$k::FreeConsole(); if (-not $k::AttachConsole(${pid})) { exit 3 }; [void]$k::SetConsoleCtrlHandler([IntPtr]::Zero, $true); if (-not $k::GenerateConsoleCtrlEvent(0, 0)) { exit 4 }`])
}

for (const how of ['Ctrl+C', 'killed'] as const) {
  test(`a run stopped part-way leaves no browser and no web server (${how})`, async ({ browserName }, info) => {
    test.setTimeout(60_000)
    const folder = info.outputPath('project')
    const port = await freePort()
    await mkdir(folder, { recursive: true })
    // The server is a shell's child, as it is behind `npm run dev`.
    await writeFile(join(folder, 'bonker.config.mjs'), `export default { reporter: 'line', testMatch: '**/project/*.spec.mjs', use: { browserName: '${browserName}' }, webServer: { command: ${JSON.stringify(`"${process.execPath}" server.mjs && echo over`)}, port: ${port} } }`)
    await writeFile(join(folder, 'server.mjs'), `import { createServer } from 'node:http'\ncreateServer((_, response) => response.end('<h1>Up</h1>')).listen(${port}, '127.0.0.1')`)
    await writeFile(join(folder, 'waits.spec.mjs'), `import { writeFileSync } from 'node:fs'\nimport { test } from '@playwright/test'\ntest('waits', async ({ page }) => { test.setTimeout(0); await page.goto('http://127.0.0.1:${port}'); writeFileSync('ready', ''); await new Promise(() => {}) })`)
    let said = ''
    const run = spawn(process.execPath, [cli, 'test', 'project/waits'], { cwd: folder, detached: !windows, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    run.stdout.on('data', (data) => { said += data })
    run.stderr.on('data', (data) => { said += data })
    const ended = new Promise<number | null>((done) => run.once('exit', done))
    try {
      await expect.poll(() => existsSync(join(folder, 'ready')) || said, { timeout: 30_000 }).toBe(true)
      const started: Process[] = below(run.pid!)
      expect(started.some(({ command }) => command.includes('server.mjs'))).toBe(true)
      expect(started.some(({ command }) => command.includes('ms-playwright'))).toBe(true)
      if (how === 'Ctrl+C') { pressCtrlC(run.pid!); expect(await ended).toBe(130) } else { run.kill('SIGKILL'); await ended }
      await expect.poll(() => left(started), { timeout: 15_000 }).toEqual([])
    } finally { run.kill('SIGKILL') }
  })
}

test('a session answers separate commands, and closing it ends all it started', async ({ browserName }, info) => {
  test.setTimeout(60_000)
  const name = `stop-${browserName}-${process.pid}`
  await writeFile(info.outputPath('page.html'), '<title>Shop</title><h1>Order</h1><button onclick="this.textContent = \'Paid\'">Pay</button>')
  const bonker = (...args: string[]) => new Promise<string>((done) => { execFile(process.execPath, [cli, ...args], { cwd: info.outputDir, env: { ...process.env, BONKER_SESSION: name } }, (_, stdout, stderr) => done(stdout + stderr)) })
  try {
    expect(await bonker('open', 'page.html', '--browser', browserName)).toContain('heading "Order"')
    expect(await bonker('look')).toContain('button "Pay"')
    expect(await bonker('click', 'Pay')).toContain('button "Paid"')
    expect(await bonker('shot', 'page.png')).toContain('saved')
    expect(existsSync(info.outputPath('page.png'))).toBe(true)
    const all: Process[] = processes()
    const session = all.find(({ command }) => command.includes(`__serve ${name}`))!
    const started = [session, ...below(session.pid, all)]
    expect(started.some(({ command }) => command.includes('ms-playwright'))).toBe(true)
    expect(await bonker('close')).toContain('closed')
    await expect.poll(() => left(started), { timeout: 15_000 }).toEqual([])
    expect(await bonker('look')).toContain('No page is open')
  } finally { await bonker('close') }
})
