import { mkdirSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

/** Where notes about running browsers and servers live. Only this user can read it. */
export function runtimeFolder(...parts: string[]) {
  const base = process.env.XDG_RUNTIME_DIR ? join(process.env.XDG_RUNTIME_DIR, 'bonker') : join(homedir() || tmpdir(), '.cache', 'bonker', 'sessions')
  const folder = join(base, ...parts)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  return folder
}
