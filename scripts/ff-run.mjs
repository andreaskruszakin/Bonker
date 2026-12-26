import { spawnSync } from 'node:child_process'
const one = (tool, n) => { const { status, stdout, stderr } = spawnSync(process.execPath, ['scripts/ff.mjs', String(n), tool], { encoding: 'utf8', maxBuffer: 1e8 }); console.log(stdout.slice(0, 40000), stderr.slice(0, 2000), status) }
for (let i = 0; i < 5; i++) for (const tool of ['bonker', 'gently', 'stdout', 'rest']) one(tool, 12)
