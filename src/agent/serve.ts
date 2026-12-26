// The background process that keeps the browser open between commands.
import { createServer } from 'node:net'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { windows } from '../engine/tree.ts'
import { parse } from './parse.ts'
import { heard, home, said, socketOf, type Answer } from './remote.ts'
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
  const stop = async () => { server.close(); forget(path); rmSync(note, { force: true }); await Promise.race([session.close(), new Promise((resolve) => setTimeout(resolve, 3000))]); process.exit(0) }
  const server = createServer((socket) => {
    let text = ''
    socket.setEncoding('utf8')
    socket.on('error', () => {})
    socket.on('data', (data) => {
      text += data
      const typed = heard(text)
      if (!typed) return
      const { words, cwd } = typed
      last = Date.now()
      // Commands run one at a time, in the order they came.
      queue = queue.then(async () => {
        let answer: Answer
        try {
          const call = { ...parse(words), cwd }
          delete call.flags.session
          if (call.name === 'close') { socket.end(said({ failed: false, text: 'closed' })); await stop(); return }
          answer = { failed: false, text: (await session.run(call)).text }
        } catch (error) { answer = { failed: true, text: (error as Error).message } }
        last = Date.now()
        writeFileSync(note, JSON.stringify({ pid: process.pid, cwd, last: words[0], at: new Date().toISOString() }))
        socket.end(said(answer))
        await session.ready()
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
