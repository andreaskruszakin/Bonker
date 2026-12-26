// The browser stays open between commands: `open` starts a small background process, and every later
// command is one line over a socket only this user can reach.
import { createConnection, createServer } from 'node:net'
import { spawn } from 'node:child_process'
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { windows } from '../engine/tree.ts'
import { runtimeFolder } from './folder.ts'
import { Session, type Call, type Reply } from './session.ts'

type Answer = Reply & { failed?: boolean }
const idle = 20 * 60_000
const home = () => runtimeFolder()
/** Each agent conversation gets a browser of its own. Without one to go by, each folder does. */
export const sessionName = (given?: string) => given ?? process.env.BONKER_SESSION ?? createHash('sha256').update(process.env.CLAUDE_CODE_SESSION_ID ?? process.env.CODEX_SESSION_ID ?? process.env.T3CODE_THREAD_ID ?? process.cwd()).digest('hex').slice(0, 10)
const socketOf = (name: string) => { if (!/^[\w.-]{1,60}$/.test(name)) throw new Error(`A session name is letters, digits, dots and dashes: ${name}`); return windows ? `\\\\.\\pipe\\bonker-${createHash('sha256').update(home()).digest('hex').slice(0, 10)}-${name}` : join(home(), `${name}.sock`) }
/** Windows removes a named pipe by itself, with the process that made it. */
const forget = (path: string) => { if (!windows) rmSync(path, { force: true }) }

export function ask(name: string, call: Call): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(socketOf(name))
    let text = ''
    socket.on('connect', () => socket.write(`${JSON.stringify(call)}\n`))
    socket.on('data', (data) => { text += data })
    socket.on('error', reject)
    socket.on('close', () => { if (text) resolve(JSON.parse(text)); else reject(Object.assign(new Error('The session ended before it answered'), { code: 'EMPTY' })) })
    socket.setEncoding('utf8')
  })
}
const absent = (error: any) => error?.code === 'ENOENT' || error?.code === 'ECONNREFUSED'
/** Sends a command, starting the session first when the command is one that opens a page. */
export async function send(name: string, call: Call, entry: string): Promise<Answer> {
  try { return await ask(name, call) } catch (error) {
    if (!absent(error)) throw error
    if (call.name !== 'open') return { failed: true, text: 'No page is open. Start with: bonker open <url>' }
  }
  const log = join(home(), `${name}.log`)
  const child = spawn(process.execPath, [entry, '__serve', name], { detached: true, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], cwd: homedir() || '/' })
  await new Promise<void>((resolve, reject) => { child.stdout!.once('data', () => resolve()); child.once('exit', (code) => reject(new Error(`The session could not start (exit ${code}). See ${log}`))) })
  child.stdout!.destroy()
  child.unref()
  return ask(name, call)
}
/** `session` is one that is already open, such as the page of a test that failed. */
export async function serve(name: string, session = new Session()) {
  const path = socketOf(name)
  const note = join(home(), `${name}.json`)
  forget(path)
  let last = Date.now()
  let queue: Promise<unknown> = Promise.resolve()
  const stop = async () => { server.close(); forget(path); rmSync(note, { force: true }); await Promise.race([session.close(), new Promise((resolve) => setTimeout(resolve, 3000))]); process.exit(0) }
  const server = createServer((socket) => {
    let text = ''
    socket.setEncoding('utf8')
    socket.on('error', () => {})
    socket.on('data', (data) => {
      text += data
      if (!text.endsWith('\n')) return
      const call: Call = JSON.parse(text)
      last = Date.now()
      // Commands run one at a time, in the order they came.
      queue = queue.then(async () => {
        let answer: Answer
        if (call.name === 'close') { socket.end(JSON.stringify({ text: 'closed' })); await stop(); return }
        try { answer = await session.run(call) } catch (error) { answer = { failed: true, text: (error as Error).message } }
        last = Date.now()
        writeFileSync(note, JSON.stringify({ pid: process.pid, cwd: call.cwd, last: call.name, at: new Date().toISOString() }))
        socket.end(JSON.stringify(answer))
      })
    })
  })
  process.umask(0o077)
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(path, resolve) })
  setInterval(() => { if (Date.now() - last > idle) void stop() }, 30_000)
  process.on('SIGTERM', () => void stop())
  process.on('unhandledRejection', () => {})
  process.stdout.on('error', () => {})
}
/** A name nobody is using, close to the one the agent's commands go to anyway. */
export async function freeName(): Promise<string> {
  const own = sessionName()
  const used = (name: string) => new Promise<boolean>((resolve) => { const socket = createConnection(socketOf(name)); socket.once('connect', () => { socket.destroy(); resolve(true) }); socket.once('error', () => resolve(false)) })
  for (let i = 0; ; i++) { const name = i ? `${own}-test${i > 1 ? i : ''}` : own; if (!(await used(name))) return name }
}
export function sessions() {
  const folder = home()
  return readdirSync(folder).filter((file) => file.endsWith('.json')).map((file) => ({ name: file.slice(0, -5), ...JSON.parse(readFileSync(join(folder, file), 'utf8')) }))
}
