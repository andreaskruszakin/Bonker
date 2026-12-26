import { spawnSync } from 'node:child_process'
for (let i = 0; i < 4; i++) for (const engine of ['chromium', 'webkit', 'firefox']) for (const tool of ['bonker', 'playwright']) { const { status, stdout, stderr } = spawnSync(process.execPath, ['scripts/time.mjs', tool, engine, '8'], { encoding: 'utf8' }); console.log(stdout, stderr.slice(0, 2000), status) }
