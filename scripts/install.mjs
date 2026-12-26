// Runs after an install. Every command an agent types starts `bin/bonker`, and Node needs 40 ms to start, so
// on Linux and macOS the small program from `starter/bonker.c` takes that file's place. It ships in dist/ and
// nothing is downloaded. Without this step, or on Windows, the file stays what it was and works the same.
import { chmodSync, copyFileSync, existsSync, renameSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url))
const program = at(`dist/bonker-${process.platform}-${process.arch}`)
const bin = at('bin/bonker')
// Yarn runs a `bin` with Node whatever is in it, and in Bonker's own repository the file is under git.
const leave = /\byarn\//.test(process.env.npm_config_user_agent ?? '') || existsSync(at('src/cli.ts'))
if (!leave && existsSync(program)) try {
  copyFileSync(program, `${bin}.new`)
  chmodSync(`${bin}.new`, 0o755)
  // One that can't run here, on a disk that forbids it for example, must not take the place of one that can.
  if (spawnSync(`${bin}.new`, ['--version']).status !== 0) throw new Error('It does not run here')
  renameSync(`${bin}.new`, bin)
} catch { rmSync(`${bin}.new`, { force: true }) }
