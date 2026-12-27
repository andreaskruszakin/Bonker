// Times whole jobs, from starting Node to its exit, with the tools taking turns.
//   node bench/jobs.mjs [rounds]     needs `npm i --prefix bench` and a systemd user session
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { loadavg, tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { chromium, firefox, webkit } from '@playwright/test'
import { flows } from './flows.mjs'

const rounds = Number(process.argv[2] ?? 10)
const once = fileURLToPath(new URL('once.mjs', import.meta.url))
const file = fileURLToPath(new URL('jobs.jsonl', import.meta.url))
const kinds = ['chromium', 'webkit', 'firefox'].flatMap((engine) => ['bonker', 'playwright'].map((tool) => ({ tool, engine })))
const browsers = { chromium: chromium.executablePath().replace(/chromium-(\d+)\/chrome-linux64\/chrome$/, 'chromium_headless_shell-$1/chrome-headless-shell-linux64/chrome-headless-shell'), webkit: webkit.executablePath(), firefox: firefox.executablePath() }
rmSync(file, { force: true })
for (let round = 0; round < rounds; round++) {
  for (const flow of Object.keys(flows)) {
    for (let i = 0; i < kinds.length; i++) {
      const { tool, engine } = kinds[(i + round) % kinds.length]
      const folder = mkdtempSync(`${tmpdir()}/bonker-bench-`)
      const start = performance.now()
      const run = spawnSync('systemd-run', [
        '--user', '--scope', '--quiet', '--collect',
        // Without a session bus Chromium stays in this cgroup, so all of its processes count.
        'env', 'DBUS_SESSION_BUS_ADDRESS=disabled:', `BROWSER=${browsers[engine]}`, process.execPath, once, tool, engine, flow, folder,
      ], { encoding: 'utf8' })
      const ms = performance.now() - start
      rmSync(folder, { recursive: true })
      if (run.status !== 0) throw new Error(`${tool} ${engine} ${flow}: ${run.stderr}`)
      appendFileSync(file, `${JSON.stringify({ flow, tool, engine, round, ms: Math.round(ms), ...JSON.parse(run.stdout), load: Math.round(loadavg()[0]) })}\n`)
    }
  }
}
