import { execSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const order = process.argv[2]
const log = join(tmpdir(), 'steps.log')
const env = { ...process.env, BONKER_SESSION: 'hang', BONKER_STEPS: log }
const run = (...args) => { const from = Date.now(); const { stdout, stderr, error, status } = spawnSync(process.execPath, ['dist/cli.js', ...args], { env, encoding: 'utf8', timeout: 45_000 }); return { ms: Date.now() - from, hung: Boolean(error), status, text: (stdout + stderr).slice(0, 300) } }
if (order === 'tests-first') try { execSync('node dist/cli.js test tests/api/shell.spec.ts tests/api/basics.spec.ts --reporter=dot', { stdio: 'inherit' }) } catch {}
let bad = 0
for (let i = 0; i < 40 && bad < 3; i++) {
  rmSync(log, { force: true })
  for (const browser of order === 'firefox-only' ? ['firefox'] : ['webkit', 'firefox']) {
    const open = run('open', 'examples/checkout.html', '--browser', browser)
    console.log(i, browser, open.ms, open.status, open.hung ? 'HUNG' : '')
    if (open.hung || open.status) { bad++; console.log(open.text); console.log(existsSync(log) ? readFileSync(log, 'utf8') : 'no log'); console.log(execSync('powershell -c "Get-CimInstance Win32_Process | Where-Object { $_.Name -match \'node|firefox|Playwright|WebKit\' } | ForEach-Object { \'{0} parent {1} {2} {3}\' -f $_.ProcessId, $_.ParentProcessId, $_.CreationDate, $_.CommandLine }"', { encoding: 'utf8' }).slice(0, 5000)) }
    else for (const args of [['fill', 'Name', 'Alex'], ['shot', 'x.png']]) { const one = run(...args); if (one.hung || one.status) { bad++; console.log('  ', args[0], one.ms, one.hung ? 'HUNG' : one.text, readFileSync(log, 'utf8')) } }
    const close = run('close'); if (close.hung || close.status) console.log('  close', close.ms, close.text)
  }
}
console.log(`${bad} bad`); process.exit(bad ? 1 : 0)
