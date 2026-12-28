// Ending other programs together with the helpers they start. Linux and macOS have process groups for
// that. Windows has none, so there the tree is walked with `taskkill`.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'

export const windows = process.platform === 'win32'
/** Spawn options for a program `endTree` can end. Away from Windows it leads a group of its own. */
export const ownTree = { detached: !windows, windowsHide: true }

/** `now` is for a process on its way out, which can't wait for an answer. */
export function endTree(child: ChildProcess, now = false) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
  if (!windows) { try { process.kill(-child.pid, 'SIGKILL') } catch { child.kill('SIGKILL') } return }
  const command = ['/pid', String(child.pid), '/T', '/F']
  if (now) spawnSync('taskkill', command, { stdio: 'ignore', windowsHide: true })
  else spawn('taskkill', command, { stdio: 'ignore', windowsHide: true }).once('error', () => child.kill())
}

/** Ends a group whose leader another process of ours started, by the leader's number. */
export function endGroup(pid: number) { if (!windows) try { process.kill(-pid, 'SIGKILL') } catch { /* it has ended already */ } }

/**
 * Ends the group even when this process gets no chance to, after `kill -9` or a closed terminal. A
 * tiny shell waits on a pipe that only this process holds, and the pipe closes when this process does.
 */
export function endWithUs(child: ChildProcess) {
  if (!child.pid) return
  const guard = spawn('/bin/sh', ['-c', `read word; [ "$word" ] || kill -9 -${child.pid}`], { detached: true, stdio: ['pipe', 'ignore', 'ignore'] })
  const pipe = guard.stdin!
  guard.on('error', () => {})
  pipe.on('error', () => {})
  guard.unref()
  ;(pipe as unknown as { unref(): void }).unref()
  child.once('exit', () => pipe.end('done\n'))
}

// Windows ends a direct child with its parent and leaves the child's own children running, so there
// the guard stands between the two. It is a second Node, because Windows has no `/bin/sh`.
const guard = `const { spawn, spawnSync } = require('node:child_process')
const child = spawn(process.argv[1], { shell: true, windowsHide: true, stdio: ['ignore', 'inherit', 'inherit'] })
child.once('exit', (code) => process.exit(code ?? 1))
process.stdin.resume().once('close', () => { spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); process.exit(1) })`

/** A shell command, such as a web server, that never outlives this process. It writes to `out`, an open file, or to pipes. */
export function runCommand(command: string, { out = 'pipe', ...options }: { cwd?: string; env?: NodeJS.ProcessEnv; out?: 'pipe' | number }): { child: ChildProcess; end: (now?: boolean) => void } {
  if (windows) {
    const child = spawn(process.execPath, ['-e', guard, command], { ...options, detached: true, windowsHide: true, stdio: ['pipe', out, out] })
    child.stdin!.on('error', () => {})
    return { child, end: () => { child.stdin!.destroy() } }
  }
  const child = spawn(command, { ...options, ...ownTree, shell: true, stdio: ['ignore', out, out] })
  endWithUs(child)
  return { child, end: (now) => endTree(child, now) }
}
