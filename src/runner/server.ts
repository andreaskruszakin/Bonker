import { connect } from 'node:net'
import { get as httpGet } from 'node:http'
import { get as httpsGet } from 'node:https'
import { sleep } from '../api/util.ts'
import { runCommand } from '../engine/tree.ts'
import type { WebServer } from './config.ts'

const answers = (url: string, insecure?: boolean) => new Promise<boolean>((done) => {
  const request = (url.startsWith('https:') ? httpsGet : httpGet)(url, { headers: { accept: '*/*' }, ...(insecure && { rejectUnauthorized: false }) } as object, (response) => { response.resume(); const code = response.statusCode ?? 0; done((code >= 200 && code < 404)) })
  request.setTimeout(5000, () => request.destroy())
  request.on('error', () => done(false))
})
const listens = (port: number) => new Promise<boolean>((done) => {
  let open = 2
  for (const host of ['127.0.0.1', '::1']) { const socket = connect({ port, host }); socket.once('connect', () => { socket.destroy(); done(true) }); socket.once('error', () => { if (!--open) done(false) }) }
})
const isUp = async (server: WebServer) => (server.url ? (await answers(server.url, server.ignoreHTTPSErrors)) || (new URL(server.url).hostname === 'localhost' && await answers(server.url.replace('//localhost', '//127.0.0.1'), server.ignoreHTTPSErrors)) : server.port ? listens(server.port) : true)

export class ServerPool {
  private readonly running: ReturnType<typeof runCommand>[] = []
  constructor(private readonly log: (text: string) => void) {}
  async start(servers: WebServer[]) {
    // Whatever stops the run also stops the servers it started, and only those.
    process.once('exit', () => { for (const { end } of this.running) end(true) })
    await Promise.all(servers.map((server) => this.one(server)))
  }
  private async one(server: WebServer) {
    const where = server.url ?? `http://localhost:${server.port}`
    if (await isUp(server)) {
      if (server.reuseExistingServer) return
      throw new Error(`${where} is already used, make sure that nothing is running on the port/url or set reuseExistingServer:true in config.webServer.`)
    }
    const started = runCommand(server.command, { cwd: server.cwd, env: { ...process.env, PLAYWRIGHT_TEST: '1', ...server.env } as NodeJS.ProcessEnv })
    this.running.push(started)
    const { child } = started
    let tail = ''
    let ended: number | null | undefined
    const keep = (data: Buffer, show: boolean) => { tail = (tail + data).slice(-4000); if (show) this.log(`[WebServer] ${String(data).trimEnd()}\n`) }
    child.stdout!.on('data', (data) => keep(data, server.stdout === 'pipe'))
    child.stderr!.on('data', (data) => keep(data, server.stderr !== 'ignore'))
    child.once('exit', (code) => { ended = code })
    const limit = server.timeout ?? 60_000
    const start = performance.now()
    while (!(await isUp(server))) {
      if (ended !== undefined) throw new Error(`Process from config.webServer was not able to start. Exit code: ${ended}\n${tail}`)
      if (performance.now() - start > limit) throw new Error(`Timed out waiting ${limit}ms from config.webServer at ${where}.\n${tail}`)
      await sleep(40)
    }
  }
  async stop() { await Promise.all(this.running.splice(0).map(({ child, end }) => new Promise<void>((done) => { if (child.exitCode !== null || child.signalCode) return done(); child.once('exit', () => done()); end(); setTimeout(done, 2000).unref() }))) }
}
