// One HTTP request from Node, through a proxy and with a client certificate when it needs them.
import { request as httpRequest, type ClientRequest, type IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { Socket } from 'node:net'
import { connect as secure, type TLSSocket } from 'node:tls'
import { brotliDecompressSync, gunzipSync, inflateRawSync, inflateSync } from 'node:zlib'
import type { Certificate, Header } from '../engine/driver.ts'

export type Proxy = { server: string; bypass?: string; username?: string; password?: string }
export type Identity = { cert?: Buffer; key?: Buffer; pfx?: Buffer; passphrase?: string }
export type Sending = { method: string; headers: Record<string, string>; body?: Buffer; insecure?: boolean; proxy?: Proxy; identity?: Identity; signal?: AbortSignal }
/** Milliseconds from the start of the request, with -1 for a step that did not happen. */
export type Timing = { startTime: number; domainLookupStart: number; domainLookupEnd: number; connectStart: number; secureConnectionStart: number; connectEnd: number; requestStart: number; responseStart: number; responseEnd: number }
export type Answer = { status: number; statusText: string; version: string; headers: Header[]; body: Buffer; /** Bytes on the wire, before unpacking. */ size: number; address?: { ipAddress: string; port: number }; certificate?: Certificate; timing: Timing }

const passes = (host: string, bypass: string | undefined) => (bypass ?? '').split(',').map((entry) => entry.trim()).filter(Boolean).some((entry) => {
  const name = entry.replace(/^\*(?=\.)/, '')
  return entry === '*' || host === name || (name.startsWith('.') ? host.endsWith(name) : false)
})
const login = ({ username, password }: Proxy): Record<string, string> => (username ? { 'proxy-authorization': `Basic ${Buffer.from(`${username}:${password ?? ''}`).toString('base64')}` } : {})

/** An open line to an https host on the far side of a proxy. */
function tunnel(url: URL, proxy: URL, headers: Record<string, string>, signal: AbortSignal | undefined) {
  return new Promise<Socket>((resolve, reject) => {
    const host = `${url.hostname}:${url.port || 443}`
    const ask = (proxy.protocol === 'https:' ? httpsRequest : httpRequest)({ host: proxy.hostname, port: proxy.port || (proxy.protocol === 'https:' ? 443 : 80), method: 'CONNECT', path: host, headers: { host, ...headers }, signal })
    ask.on('connect', ({ statusCode }, socket) => { if (statusCode === 200) resolve(socket); else { socket.destroy(); reject(new Error(`The proxy answered ${statusCode} for ${host}`)) } })
    ask.on('error', reject)
    ask.end()
  })
}

export function certificateOf(socket: Socket | TLSSocket): Certificate | undefined {
  if (!('getPeerCertificate' in socket)) return
  const { subject, issuer, valid_from: from, valid_to: to } = socket.getPeerCertificate()
  const one = (name: string | string[] | undefined) => (Array.isArray(name) ? name[0] : name)
  return { protocol: socket.getProtocol() ?? undefined, subjectName: one(subject?.CN), issuer: one(issuer?.CN), ...(from && { validFrom: Date.parse(from) / 1000 }), ...(to && { validTo: Date.parse(to) / 1000 }) }
}

function unpackBody(raw: Buffer, encoding: string | undefined) {
  if (!raw.length) return raw
  if (encoding === 'gzip' || encoding === 'x-gzip') return gunzipSync(raw)
  if (encoding === 'br') return brotliDecompressSync(raw)
  if (encoding === 'deflate') return (raw[0]! & 0x0f) === 8 ? inflateSync(raw) : inflateRawSync(raw)
  return raw
}

export async function send(url: URL, { method, headers, body, insecure, proxy, identity, signal }: Sending): Promise<Answer> {
  const began = performance.now()
  const at = () => Math.round((performance.now() - began) * 1000) / 1000
  const timing: Timing = { startTime: Date.now(), domainLookupStart: -1, domainLookupEnd: -1, connectStart: -1, secureConnectionStart: -1, connectEnd: -1, requestStart: -1, responseStart: -1, responseEnd: -1 }
  const encrypted = url.protocol === 'https:'
  const through = proxy && !passes(url.hostname, proxy.bypass) ? new URL(/^[a-z\d]+:\/\//i.test(proxy.server) ? proxy.server : `http://${proxy.server}`) : undefined
  if (through && !/^https?:$/.test(through.protocol)) throw new Error(`Requests from a test can go through an http or https proxy, and ${proxy!.server} is neither`)
  const trust = { ...(insecure && { rejectUnauthorized: false }), ...identity }
  const line = through && encrypted ? await tunnel(url, through, login(proxy!), signal) : undefined
  return new Promise<Answer>((resolve, reject) => {
    const answer = (response: IncomingMessage) => {
      timing.responseStart = at()
      const { socket } = response
      const address = socket.remoteAddress ? { ipAddress: socket.remoteAddress, port: socket.remotePort! } : undefined
      const certificate = encrypted ? certificateOf(socket) : undefined
      const parts: Buffer[] = []
      response.on('data', (part: Buffer) => parts.push(part))
      response.on('error', reject)
      response.on('end', () => {
        timing.responseEnd = at()
        const raw = Buffer.concat(parts)
        const pairs: Header[] = []
        for (let i = 0; i < response.rawHeaders.length; i += 2) pairs.push({ name: response.rawHeaders[i]!, value: response.rawHeaders[i + 1]! })
        try { resolve({ status: response.statusCode!, statusText: response.statusMessage ?? '', version: `HTTP/${response.httpVersion}`, headers: pairs, body: unpackBody(raw, response.headers['content-encoding']), size: raw.length, address, certificate, timing }) } catch (error) { reject(error) }
      })
    }
    let request: ClientRequest
    if (line) request = httpsRequest(url, { method, headers, signal, agent: false, createConnection: () => secure({ socket: line, servername: url.hostname, ...trust }) }, answer)
    else if (through) request = (through.protocol === 'https:' ? httpsRequest : httpRequest)({ host: through.hostname, port: through.port || (through.protocol === 'https:' ? 443 : 80), method, path: url.href, headers: { host: url.host, ...headers, ...login(proxy!) }, signal }, answer)
    else request = (encrypted ? httpsRequest : httpRequest)(url, { method, headers, signal, ...trust }, answer)
    request.on('socket', (socket) => {
      const ready = () => { timing.requestStart = at() }
      if (!socket.connecting) return ready()
      timing.connectStart = 0
      socket.once('lookup', () => { timing.domainLookupStart = 0; timing.domainLookupEnd = timing.connectStart = at() })
      socket.once('connect', () => { timing.connectEnd = at(); if (encrypted) timing.secureConnectionStart = timing.connectEnd; else ready() })
      socket.once('secureConnect', () => { timing.connectEnd = at(); ready() })
    })
    request.on('error', reject)
    if (body) request.write(body)
    request.end()
  })
}
