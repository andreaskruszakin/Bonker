import { spawn, spawnSync } from 'node:child_process'
const busy = process.argv[2] === 'busy' ? Array.from({ length: 6 }, () => spawn(process.execPath, ['-e', 'for (;;) {}'], { stdio: 'ignore' })) : []
const one = (label, n) => { console.log(`-- ${label}`); const { status, stdout, stderr } = spawnSync(process.execPath, ['scripts/ff.mjs', String(n)], { encoding: 'utf8', maxBuffer: 1e8 }); console.log(stdout.slice(0, 20000), stderr.slice(0, 2000), status) }
one('the first start on this machine', 1)
for (let i = 0; i < 12; i++) one(`round ${i}`, 15)
for (const child of busy) child.kill()
