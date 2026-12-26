// The package step exactly as CI runs it, again and again, until an `open` waits too long.
import { execSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('..', import.meta.url))
const folder = mkdtempSync(join(tmpdir(), 'try bonker-'))
const log = join(tmpdir(), 'steps.log')
execSync(`npm pack --silent --ignore-scripts --pack-destination "${folder}"`, { cwd: root, stdio: 'inherit' })
writeFileSync(join(folder, 'package.json'), '{ "private": true, "type": "module" }')
execSync(`npm install --silent --no-audit --no-fund "./${readdirSync(folder).find((name) => name.endsWith('.tgz'))}"`, { cwd: folder, stdio: 'inherit' })
copyFileSync(join(root, 'examples/checkout.html'), join(folder, 'checkout.html'))
const processes = () => execSync('powershell -c "Get-CimInstance Win32_Process | Where-Object { $_.Name -match \'node|firefox|Playwright|WebKit|chrome|taskkill|cmd\' } | ForEach-Object { \'{0} parent {1} {2} {3} {4}\' -f $_.ProcessId, $_.ParentProcessId, $_.CreationDate, $_.Name, $_.CommandLine }"', { encoding: 'utf8' }).split('\n').map((line) => line.slice(0, 260)).join('\n')
const until = Date.now() + Number(process.argv[2]) * 60_000
let rounds = 0, bad = 0
while (Date.now() < until && !bad) {
  rounds++
  const env = { ...process.env, BONKER_SESSION: `try-${process.pid}`, BONKER_STEPS: log }
  for (const browser of ['chromium', 'webkit', 'firefox']) {
    rmSync(log, { force: true })
    for (const command of [`open checkout.html --browser ${browser}`, 'look', 'fill Name Alex', 'click "Place order"', 'expect "Paid by Alex"', `save tests/${browser}.spec.ts --force`, `shot ${browser}.png`, 'close']) {
      const from = Date.now()
      const child = spawnSync(`npx bonker ${command}`, { cwd: folder, env, shell: true, encoding: 'utf8', timeout: 70_000 })
      const ms = Date.now() - from
      if (command.startsWith('open')) console.log(rounds, browser, ms, 'ms')
      if (child.error || child.status) {
        bad++
        console.log(child.error ? 'HUNG' : 'FAILED', browser, command, ms, (child.stdout + child.stderr).slice(0, 400))
        console.log(existsSync(log) ? readFileSync(log, 'utf8') : 'no step log')
        console.log(processes())
        break
      }
    }
    if (bad) break
  }
}
console.log(`${rounds} rounds, ${bad} bad`)
process.exit(bad ? 1 : 0)
