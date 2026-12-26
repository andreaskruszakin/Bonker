// The parts every trace shares: its clock, its ids, where a call came from, and the zip it ends in.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { findSourceMap } from 'node:module'
import { fileURLToPath } from 'node:url'
import { writeZip } from './zip.ts'

/** The trace format Playwright 1.53 introduced. Its viewer reads every older version and refuses newer ones. */
export const VERSION = 8

const origin = Date.now() - performance.now()
/** Every time in a trace is milliseconds on this clock, which never runs backwards. */
export const now = () => performance.now()
export const wallTime = (at: number) => origin + at
export const fromWall = (ms: number) => ms - origin

let calls = 0
export const nextId = () => `call@${++calls}`
const ids = new WeakMap<object, string>()
let things = 0
/** A name for a page or a frame that is safe in a URL and never used twice in one process. */
export function idOf(thing: object, kind: 'page' | 'frame' | 'context') {
  let id = ids.get(thing)
  if (!id) ids.set(thing, id = `${kind}@${++things}`)
  return id
}

export type StackFrame = { file: string; line: number; column: number; function?: string }
const own = import.meta.url.slice(0, import.meta.url.lastIndexOf('/') + 1)
const ownFolder = fileURLToPath(own)
/** The user's own frames above this call, nearest first. */
export function callStack(): StackFrame[] {
  const { prepareStackTrace, stackTraceLimit } = Error
  Error.stackTraceLimit = 60
  Error.prepareStackTrace = (_, frames) => frames
  const frames = new Error().stack as unknown as NodeJS.CallSite[]
  Error.prepareStackTrace = prepareStackTrace
  Error.stackTraceLimit = stackTraceLimit
  const out: StackFrame[] = []
  for (const frame of frames) {
    const name = frame.getFileName() ?? ''
    if (!name || name.startsWith('node:') || name.startsWith(own)) continue
    let line = frame.getLineNumber() ?? 0
    let column = frame.getColumnNumber() ?? 0
    // A file that had to be compiled first knows where each line came from.
    const entry = findSourceMap(name)?.findEntry(line - 1, column - 1)
    if (entry && 'originalLine' in entry) { line = entry.originalLine + 1; column = entry.originalColumn + 1 }
    out.push({ file: name.startsWith('file:') ? fileURLToPath(name.replace(/\?.*$/, '')) : name, line, column, function: frame.getFunctionName() ?? '' })
  }
  return out
}
/** The same, read back from the text of an error. */
export function stackOf(text: string | undefined): StackFrame[] {
  const out: StackFrame[] = []
  for (const line of (text ?? '').split('\n')) {
    const match = /^\s+at (?:(?:async )?(.*?) \()?((?:file:\/\/\/?)?(?:\/|[A-Za-z]:[\\/]).*?):(\d+):(\d+)\)?$/.exec(line)
    const file = match?.[2]!.startsWith('file:') ? fileURLToPath(match[2]!.replace(/\?.*$/, '')) : match?.[2]
    if (match && file && !file.startsWith(ownFolder)) out.push({ file, line: Number(match[3]), column: Number(match[4]), function: match[1] ?? '' })
  }
  return out
}

const extensions: Record<string, string> = {
  'text/html': 'html', 'text/css': 'css', 'text/javascript': 'js', 'application/javascript': 'js', 'application/json': 'json', 'text/plain': 'txt', 'text/markdown': 'md', 'image/svg+xml': 'svg', 'image/png': 'png', 'image/jpeg': 'jpeg',
  'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/x-icon': 'ico', 'font/woff': 'woff', 'font/woff2': 'woff2', 'video/webm': 'webm', 'video/mp4': 'mp4', 'application/zip': 'zip',
}
export const sha1 = (data: Buffer | string) => createHash('sha1').update(data).digest('hex')

/** Everything a trace file will hold. It stays in memory, so a test that passed under `retain-on-failure` never touches the disk. */
export class Bundle {
  private readonly parts: { name: string; lines: string[] }[] = []
  private readonly resources = new Map<string, Buffer>()
  private readonly sources = new Set<string>()

  add(name: string, lines: string[]) { this.parts.push({ name, lines }) }
  /** Keeps a body once, however many times it was served. @returns the name the trace refers to it by */
  store(data: Buffer, type = 'application/octet-stream') { const name = `${sha1(data)}.${extensions[type.split(';')[0]!.trim().toLowerCase()] ?? 'dat'}`; this.resources.set(name, data); return name }
  keep(name: string, data: Buffer) { this.resources.set(name, data) }
  source(stack: StackFrame[]) { for (const { file } of stack) this.sources.add(file) }
  zip(): Buffer {
    const files: [string, Buffer][] = this.parts.map(({ name, lines }) => [name, Buffer.from(lines.length ? `${lines.join('\n')}\n` : '')])
    for (const file of this.sources) try { files.push([`resources/src@${sha1(file)}.txt`, readFileSync(file)]) } catch { /* a file that is gone has no source to show */ }
    for (const [name, data] of this.resources) files.push([`resources/${name}`, data])
    return writeZip(files)
  }
  clear() { this.parts.length = 0; this.resources.clear(); this.sources.clear() }
}
