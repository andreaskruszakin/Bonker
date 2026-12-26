// The browser stays open between commands: `open` starts a small background process, and every later
// command is a few words over a socket only this user can reach. On Linux and macOS a small program in C
// says them (`starter/bonker.c`), because Node takes 40 ms to start. This is the same thing for the rest.
import { createConnection } from 'node:net'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { runtimeFolder } from './folder.ts'

const windows = process.platform === 'win32'
export type Answer = { failed: boolean; text: string }
export const home = () => runtimeFolder()
/** FNV-1a, which is a few lines in both languages. It keeps names apart and guards nothing. */
const hash = (text: string) => { let value = 0xcbf29ce484222325n; for (const byte of Buffer.from(text)) value = BigInt.asUintN(64, (value ^ BigInt(byte)) * 0x100000001b3n); return value.toString(16).padStart(16, '0') }
/** Each agent conversation gets a browser of its own. Without one to go by, each folder does. */
export const sessionName = (given?: string) => given ?? process.env.BONKER_SESSION ?? hash(process.env.CLAUDE_CODE_SESSION_ID ?? process.env.CODEX_SESSION_ID ?? process.env.T3CODE_THREAD_ID ?? process.cwd())
/** Not `.sock`: that was 0.3.0's, which waits for JSON and would never answer. */
export const socketOf = (name: string) => { if (!/^[\w.-]{1,60}$/.test(name)) throw new Error(`A session name is letters, digits, dots and dashes: ${name}`); return windows ? `\\\\.\\pipe\\bonker-2-${hash(home())}-${name}` : join(home(), `${name}.socket`) }

// What goes over the socket: how many words, the folder they were typed in and the words, each ending with
// a zero byte. Back comes a 0 when it worked or a 1 when it didn't, the text to print, and a zero byte. That last one
// is what ends an answer: about one time in 100 a Mac doesn't pass on that the other side has hung up. A session
// that 0.4.0 opened says no zero byte and only hangs up.
/** The words and their folder, once all of them have arrived. */
export function heard(text: string): { words: string[]; cwd: string } | undefined {
  const parts = text.split('\0')
  const count = Number(parts[0])
  return parts.length < count + 3 ? undefined : { cwd: parts[1]!, words: parts.slice(2, count + 2) }
}
export const said = ({ failed, text }: Answer) => `${failed ? 1 : 0}${text.replaceAll('\0', '\ufffd')}\n\0`

export function ask(name: string, words: string[]): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(socketOf(name))
    let text = ''
    socket.on('connect', () => socket.write([words.length, process.cwd(), ...words, ''].join('\0')))
    socket.on('data', (data) => { text += data; if (text.endsWith('\0')) { resolve({ failed: text[0] !== '0', text: text.slice(1, -2) }); socket.destroy() } })
    socket.on('error', reject)
    socket.on('close', () => { if (text) resolve({ failed: text[0] !== '0', text: text.slice(1, -1) }); else reject(new Error('The session ended before it answered')) })
    socket.setEncoding('utf8')
  })
}
const absent = (error: any) => error?.code === 'ENOENT' || error?.code === 'ECONNREFUSED'
/** Sends a command, starting the session first when the command is one that opens a page. */
export async function send(name: string, words: string[], entry: string): Promise<Answer> {
  try { return await ask(name, words) } catch (error) {
    if (!absent(error)) throw error
    if (words[0] !== 'open') return { failed: true, text: 'No page is open. Start with: bonker open <url>' }
  }
  const { spawn } = await import('node:child_process')
  const child = spawn(process.execPath, [entry, '__serve', name, ...words], { detached: true, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], cwd: homedir() || '/' })
  await new Promise<void>((resolve, reject) => { child.stdout!.once('data', () => resolve()); child.once('exit', (code) => reject(new Error(`The session could not start (exit ${code})`))) })
  child.stdout!.destroy()
  child.unref()
  return ask(name, words)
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
