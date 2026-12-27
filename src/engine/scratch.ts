import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { windows } from './tree.ts'

const day = 24 * 60 * 60_000
// Read once and taken away, so a program a test starts never puts its own folder in the run's.
const given = process.env.BONKER_SCRATCH
delete process.env.BONKER_SCRATCH
let mine: string | undefined

/**
 * An empty folder for something that is only needed for now: a browser's profile, its downloads, the
 * files a test uploads. All of a process's folders sit in one, which goes when the process does. The
 * worker processes of a run use the run's, so nothing stays behind when one of them is killed.
 */
export function scratch(kind: string) {
  if (!mine) {
    const shared = given ?? join(tmpdir(), `bonker-scratch-${userInfo().username.replace(/\W/g, '_')}`)
    mkdirSync(shared, { recursive: true, mode: 0o700 })
    if (!given) sweep(shared)
    const folder = mine = mkdtempSync(join(shared, `${process.pid}-`))
    process.once('exit', () => leave(folder))
  }
  return mkdtempSync(join(mine, `${kind}-`))
}
/** Windows holds on to a file until the browser that had it open is really gone, so it gets longer. */
export function discard(folder: string) { try { rmSync(folder, { recursive: true, force: true, maxRetries: windows ? 5 : 3 }) } catch { /* the sweep of another day takes it */ } }

/** The last thing a process does. The browser of a worker that was killed ends by itself and may still be writing, so a
 *  folder that won't go is tried again for a moment. */
function leave(folder: string) {
  const end = performance.now() + 1500
  for (discard(folder); existsSync(folder) && performance.now() < end; discard(folder)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
}

/** What a process left that was ended with `kill -9`, once it is a day old. */
function sweep(shared: string) {
  for (const name of readdirSync(shared)) {
    const pid = Number(name.split('-')[0])
    try {
      if (!pid || Date.now() - statSync(join(shared, name)).mtimeMs < day) continue
      try { process.kill(pid, 0) } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ESRCH') discard(join(shared, name)) }
    } catch { /* someone else was faster */ }
  }
}
