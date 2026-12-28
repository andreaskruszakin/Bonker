// `bonker run script.mjs` runs a script written for Playwright, as it is, on Bonker.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { constants } from 'node:os'
import { resolve } from 'node:path'

/** Starts the script in a Node of its own, so it gets its arguments, its input and its exit code as if `node`
 *  had been typed. The loader in front answers its imports of Playwright. */
export async function runScript([script, ...rest]: string[]): Promise<number> {
  if (!script) throw new Error('bonker run needs a script: bonker run record.mjs')
  const file = resolve(script)
  if (!existsSync(file)) throw new Error(`${file} does not exist`)
  const child = spawn(process.execPath, ['--import', new URL('./register.js', import.meta.url).href, file, ...rest], { stdio: 'inherit' })
  // Ctrl+C reaches the script by itself. Waiting here lets it close its browser first.
  process.on('SIGINT', () => {})
  process.on('SIGTERM', () => child.kill('SIGTERM'))
  return new Promise((done, failed) => {
    child.on('error', failed)
    child.on('exit', (code, signal) => done(code ?? 128 + constants.signals[signal!]))
  })
}
