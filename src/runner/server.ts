import { connect } from 'node:net'
import { get as httpGet } from 'node:http'
import { get as httpsGet } from 'node:https'
import { stripVTControlCharacters } from 'node:util'
import { sleep } from '../api/util.ts'
import { runCommand } from '../engine/tree.ts'
import type { WebServer } from './config.ts'
import { canStay, isKept, warmServer } from './warm.ts'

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
  private readonly kept: (() => void)[] = []
  /** With `warm`, servers stay up after the run and the next one finds them. */
  constructor(private readonly log: (text: string) => void, private readonly warm: boolean, private readonly configFile?: string) {}
  async start(servers: WebServer[]) {
    // Whatever stops the run also stops the servers it started, and only those.
    process.once('exit', () => { for (const { end } of this.running) end(true) })
    await Promise.all(servers.map((server) => this.one(server)))
  }
  private async one(server: WebServer) {
    const where = server.url ?? `http://localhost:${server.port}`
    if (this.warm && canStay(server)) return this.keep(server, where)
    const place = server.url !== undefined || server.port !== undefined
    if (place && (await isUp(server))) {
      const ours = isKept(server)
      if (server.reuseExistingServer) return ours ? this.keep(server, where) : undefined
      if (ours) throw new Error(`${where} is already used by the server that \`bonker test --warm\` left up. Run with --warm again, or stop it with \`bonker servers stop\`.`)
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
    let said = false
    for (const name of ['stdout', 'stderr'] as const) {
      const wanted = server.wait?.[name]
      let text = ''
      if (wanted) child[name]!.on('data', (data) => {
        if (said) return
        wanted.lastIndex = 0
        const found = wanted.exec(text += stripVTControlCharacters(String(data)))
        if (!found) return
        said = true
        for (const [key, value] of Object.entries(found.groups ?? {})) process.env[key.toUpperCase()] = value
      })
    }
    // Nobody said how to tell that it is up, so it is as soon as it runs.
    if (!place && !server.wait) return
    const limit = server.timeout ?? 60_000
    const start = performance.now()
    while (!said && !(place && (await isUp(server)))) {
      if (ended !== undefined) throw new Error(`Process from config.webServer was not able to start. Exit code: ${ended}\n${tail}`)
      if (performance.now() - start > limit) throw new Error(`Timed out waiting ${limit}ms from config.webServer${place ? ` at ${where}` : ''}.\n${tail}`)
      await sleep(40)
    }
  }
  /** Uses a server that stays up between runs, and marks it as used for as long as this run lasts. */
  private async keep(server: WebServer, where: string) {
    const start = performance.now()
    const found = await warmServer(server, this.configFile, () => isUp(server))
    if (found === 'taken') { if (server.reuseExistingServer) return; throw new Error(`${where} is already used by something Bonker did not start. Stop it, or set reuseExistingServer: true in config.webServer.`) }
    const limit = server.timeout ?? 60_000
    while (!(await isUp(server))) {
      const ended = found.ended()
      if (ended) throw new Error(`Process from config.webServer was not able to start. Exit code: ${ended.code}\n${ended.tail}`)
      if (performance.now() - start > limit) throw new Error(`Timed out waiting ${limit}ms from config.webServer at ${where}.`)
      await sleep(40)
    }
    found.touch()
    const timer = setInterval(found.touch, 60_000)
    timer.unref()
    this.kept.push(() => { clearInterval(timer); found.touch() })
  }
  async stop() { for (const done of this.kept.splice(0)) done(); await Promise.all(this.running.splice(0).map(({ child, end }) => new Promise<void>((done) => { if (child.exitCode !== null || child.signalCode) return done(); child.once('exit', () => done()); end(); setTimeout(done, 2000).unref() }))) }
}
