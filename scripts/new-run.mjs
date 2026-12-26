import { spawnSync } from 'node:child_process'
for (let i = 0; i < 5; i++) for (const tool of ['bonker', 'bonker', 'bonker', 'playwright']) { const { status, stdout, stderr } = spawnSync(process.execPath, ['scripts/new.mjs', '12', tool], { encoding: 'utf8', maxBuffer: 1e8 }); console.log(stdout.slice(0, 40000), stderr.slice(0, 2000), status) }
