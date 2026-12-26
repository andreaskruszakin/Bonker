// Test servers that stay up between runs. Starting one often takes longer than the test it serves,
// so `bonker test --warm` leaves it to a small process of its own, which stops it after ten minutes
// without a run or a visitor. The next run in the same folder finds it by its command, folder, settings
// and lock file.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, openSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runtimeFolder } from '../agent/folder.ts'
import { sleep } from '../api/util.ts'
import { runCommand, windows } from '../engine/tree.ts'
import type { WebServer } from './config.ts'

const quiet = 10 * 60_000
type Note = { command: string; cwd: string; where: string; print: string; pid?: number; server?: number; started: string; ended?: number }
const files = (key: string) => { const base = join(runtimeFolder('servers'), key); return { note: `${base}.json`, log: `${base}.log` } }
const read = (path: string): Note | undefined => { try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return undefined } }
const alive = (pid: number | undefined) => { if (!pid) return false; try { process.kill(pid, 0); return true } catch { return false } }
const cwdOf = (server: WebServer) => server.cwd ?? process.cwd()
const where = (server: WebServer) => server.url ?? `http://localhost:${server.port}`
const keyOf = (server: WebServer) => createHash('sha256').update(JSON.stringify([server.command, cwdOf(server), where(server), server.env])).digest('hex').slice(0, 12)
/** What a running server has already read and will not read again. A dev server follows source files by itself. */
const printOf = (server: WebServer, configFile?: string) => {
  const cwd = cwdOf(server)
  const names = readdirSync(cwd).filter((name) => /^(package\.json|.*lock.*|\.env.*|(vite|next|astro|nuxt|svelte|webpack|rsbuild)\.config\..*)$/.test(name)).map((name) => join(cwd, name))
  const stamp = (path: string) => { try { return `${path}:${statSync(path).mtimeMs}` } catch { return '' } }
  return createHash('sha256').update([...names, join(cwd, '.next', 'BUILD_ID'), configFile ?? ''].map(stamp).join('\n')).digest('hex').slice(0, 12)
}
/** A command that builds first exists to serve what the source says now, so its server is never kept. */
export const canStay = (server: WebServer) => !/\bbuild\b/.test(server.command) && !server.wait && Boolean(server.url ?? server.port)
/** Whether `--warm` left this server up, so a run without the flag also knows whose it is. */
export const isKept = (server: WebServer) => { const note = read(files(keyOf(server)).note); return note?.ended === undefined && alive(note?.pid) }
/**
 * Whether anyone is connected to the server, or was within the last minute, since a closed connection
 * stays in the system's list for a while. A page left open or another test runner leaves no other mark.
 */
function visited({ where }: Note) {
  const { port, protocol } = new URL(where)
  const wanted = Number(port) || (protocol === 'https:' ? 443 : 80)
  const linux = process.platform === 'linux'
  const rows = linux
    ? ['tcp', 'tcp6'].map((name) => { try { return readFileSync(`/proc/net/${name}`, 'utf8') } catch { return '' } }).join('\n')
    : spawnSync('netstat', ['-an'], { encoding: 'utf8', windowsHide: true, timeout: 10_000 }).stdout ?? ''
  // A row names both ends of a connection. A server that only listens has no port at the other end.
  const ends = linux ? /:([0-9A-F]{4}) [0-9A-F]+:([0-9A-F]{4}) / : /[.:](\d+)\s+\S+[.:](\d+)\s/
  const listed = rows.split('\n').some((row) => {
    const [mine, theirs] = (ends.exec(row) ?? []).slice(1).map((text) => parseInt(text, linux ? 16 : 10))
    return Boolean(mine && theirs) && (mine === wanted || theirs === wanted)
  })
  if (listed || process.platform !== 'darwin') return listed
  // On macOS 27 `netstat` keeps every connection from a program that Node started. `lsof` still shows this user's own.
  return Boolean(spawnSync('/usr/sbin/lsof', ['-nP', `-iTCP:${wanted}`, '-Fn'], { encoding: 'utf8', timeout: 10_000 }).stdout?.includes('->'))
}

/** Finds this server from an earlier run, or starts it. The caller waits for it to answer. */
export async function warmServer(server: WebServer, configFile: string | undefined, isUp: () => Promise<boolean>): Promise<{ touch: () => void; ended: () => { code: number; tail: string } | undefined } | 'taken'> {
  const { note: path, log } = files(keyOf(server))
  const print = printOf(server, configFile)
  const handle = {
    touch: () => { try { utimesSync(path, new Date(), new Date()) } catch { /* it stopped by itself */ } },
    ended: () => { const note = read(path); return note?.ended === undefined ? undefined : { code: note.ended, tail: readFileSync(log, 'utf8').slice(-4000) } },
  }
  const known = read(path)
  if (known && known.ended === undefined && alive(known.pid)) {
    if (known.print === print) return handle
    await stopServer(path, known)
  }
  if (await isUp()) return 'taken'
  const note: Note = { command: server.command, cwd: cwdOf(server), where: where(server), print, started: new Date().toISOString() }
  writeFileSync(path, JSON.stringify(note), { mode: 0o600 })
  spawn(process.execPath, [fileURLToPath(new URL('./cli.js', import.meta.url)), '__keep', path, log], { detached: true, windowsHide: true, stdio: 'ignore', cwd: note.cwd, env: { ...process.env, PLAYWRIGHT_TEST: '1', ...server.env } as NodeJS.ProcessEnv }).unref()
  return handle
}
async function stopServer(path: string, note: Note) {
  rmSync(path, { force: true })
  for (let i = 0; i < 100 && alive(note.pid); i++) await sleep(50)
}

/** The process that owns one server. It ends the server when its note is gone, or when no run and no visitor used it for a while. */
export async function keep(path: string, log: string) {
  const note = read(path)
  if (!note) return
  const out = openSync(log, 'w', 0o600)
  const { child, end } = runCommand(note.command, { cwd: note.cwd, out })
  closeSync(out)
  let ended = false
  let stopping = false
  child.once('exit', (code) => { ended = true; if (!stopping && read(path)?.pid === process.pid) writeFileSync(path, JSON.stringify({ ...note, ended: code ?? 1 }), { mode: 0o600 }) })
  const mine = { ...note, pid: process.pid, server: child.pid }
  writeFileSync(path, JSON.stringify(mine), { mode: 0o600 })
  process.on('SIGTERM', () => { stopping = true })
  for (;;) {
    await sleep(500)
    if (ended) return
    let left = false
    try {
      left = read(path)?.pid !== process.pid
      if (!left && Date.now() - statSync(path).mtimeMs > quiet) { if (visited(note)) utimesSync(path, new Date(), new Date()); else left = true }
    } catch { left = true }
    if (left || stopping) break
  }
  stopping = true
  // Windows has no polite way to end a program without a window, so only the others are asked first.
  const patience = async () => { for (let i = 0; i < 20 && !ended; i++) await sleep(100) }
  if (!windows) { try { process.kill(-child.pid!, 'SIGTERM') } catch { /* it ended by itself */ } await patience() }
  if (!ended) { end(true); await patience() }
  if (read(path)?.pid === process.pid) rmSync(path, { force: true })
}

export function servers() {
  const folder = runtimeFolder('servers')
  return readdirSync(folder).filter((name) => name.endsWith('.json')).map((name) => ({ path: join(folder, name), ...read(join(folder, name))! })).filter((note) => alive(note.pid) && note.ended === undefined)
}
export async function stopServers() { const all = servers(); await Promise.all(all.map((note) => stopServer(note.path, note))); return all }
