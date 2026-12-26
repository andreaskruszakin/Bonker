import { appendFileSync } from 'node:fs'
export const step = (text: string) => { if (process.env.BONKER_STEPS) appendFileSync(process.env.BONKER_STEPS, `${new Date().toISOString()} ${process.pid} ${text}\n`) }
;(globalThis as any).__step = step
// The background process that keeps the browser open between commands.
import { createServer } from 'node:net'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { windows } from '../engine/tree.ts'
import type { Call } from './parse.ts'
import { home, socketOf, type Answer } from './remote.ts'
import { Session } from './session.ts'

const idle = 20 * 60_000
/** Windows removes a named pipe by itself, with the process that made it. */
const forget = (path: string) => { if (!windows) rmSync(path, { force: true }) }

/** `session` is one that is already open, such as the page of a test that failed. */
export async function serve(name: string, session = new Session()) {
  Session.commands()
  const path = socketOf(name)
  const note = join(home(), `${name}.json`)
  forget(path)
  let last = Date.now()
  let queue: Promise<unknown> = Promise.resolve()
  const stop = async () => { step('stop'); server.close(); forget(path); rmSync(note, { force: true }); await Promise.race([session.close(), new Promise((resolve) => setTimeout(resolve, 3000))]); step('exit'); process.exit(0) }
  const server = createServer((socket) => {
    step('connected')
    let text = ''
    socket.setEncoding('utf8')
    socket.on('error', () => {})
    socket.on('data', (data) => {
      text += data
      if (!text.endsWith('\n')) return
      const call: Call = JSON.parse(text); step('got ' + call.name)
      last = Date.now()
      // Commands run one at a time, in the order they came.
      queue = queue.then(async () => {
        let answer: Answer
        if (call.name === 'close') { socket.end(JSON.stringify({ text: 'closed' })); await stop(); return }
        try { answer = await session.run(call) } catch (error) { answer = { failed: true, text: (error as Error).message } }
        last = Date.now()
        writeFileSync(note, JSON.stringify({ pid: process.pid, cwd: call.cwd, last: call.name, at: new Date().toISOString() }))
        socket.end(JSON.stringify(answer)); step('answered')
        await session.ready(); step('ready')
      })
    })
  })
  process.umask(0o077)
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(path, resolve) }); step('listening')
  setInterval(() => { if (Date.now() - last > idle) void stop() }, 30_000)
  process.on('SIGTERM', () => void stop())
  process.on('unhandledRejection', () => {})
  process.stdout.on('error', () => {})
}
