// Pictures and outlines compared with a saved copy.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { decodeJpeg, isJpeg } from '../media/jpeg.ts'
import { comparePng, comparePngFiles, encodePng, type Verdict } from '../media/png.ts'
import { Locator } from '../api/locator.ts'
import type { Page, ScreenshotOptions } from '../api/page.ts'
import { sleep } from '../api/util.ts'
import { diff } from './equal.ts'
import type { TestInfoImpl } from './info.ts'
import { state } from './state.ts'

type Result = { pass: boolean; message: () => string }
const clean = (name: string) => name.replace(/[\x00-\x2C\x2E-\x2F\x3A-\x40\x5B-\x60\x7B-\x7F]+/g, '-')

function place(args: any[], extension: string) {
  const { info } = state
  if (!info) throw new Error('Snapshots can only be compared inside a test')
  const named = typeof args[0] === 'string' || Array.isArray(args[0])
  const options = (named ? args[1] : args[0]) ?? {}
  const given = named ? args[0] : options.name
  const count = ++info._snapshotCount
  const parts = given === undefined ? [`${clean(info.titlePath.slice(1).join(' '))}-${count}${extension}`] : Array.isArray(given) ? given : [given]
  const last = parts.at(-1)!
  const ext = extname(last) || extension
  const bare = [...parts.slice(0, -1), basename(last, extname(last))]
  // The pictures of a failure carry the name the test gave, and a number from the second time on.
  const label = bare.join('/')
  const uses = info._snapshotUses
  const used = uses.get(label) ?? 0
  uses.set(label, used + 1)
  return { options, path: info.snapshotPath(...bare.slice(0, -1), `${bare.at(-1)}${ext}`), label: used ? `${label}-${used}` : label, info }
}
function store(path: string, data: Buffer) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, data) }

/** What a failure leaves: the saved picture, the new one, and where they differ. */
function leave(info: TestInfoImpl, label: string, saved: Buffer, picture: Buffer, { diff }: Verdict) {
  for (const [kind, data] of [['expected', saved], ['actual', picture], ['diff', diff && encodePng(diff)]] as const) if (data) {
    const [extension, contentType] = isJpeg(data) ? ['.jpg', 'image/jpeg'] : ['.png', 'image/png']
    const path = info.outputPath(`${label}-${kind}${extension}`)
    store(path, data)
    info.attachments.push({ name: `${label}-${kind}${extension}`, path, contentType })
  }
}

export async function matchScreenshot(target: Page | Locator, args: any[], isNot: boolean, timeout: number): Promise<Result> {
  if (state.expect.ignoreSnapshots) return { pass: !isNot, message: () => '' }
  const { options, path, label, info } = place(args, '.png')
  const settings: Record<string, any> = { animations: 'disabled', caret: 'hide', scale: 'css', ...state.expect.toHaveScreenshot, ...options }
  delete settings.path
  if (settings.stylePath) settings.style = [settings.stylePath].flat().map((file: string) => readFileSync(file, 'utf8')).join('\n')
  const end = performance.now() + (timeout || 5000)
  const saved = existsSync(path) ? readFileSync(path) : undefined
  // A picture that is only looked at is packed for speed. One that is kept is packed small, as Playwright does it.
  const keeps = !saved || info._updateSnapshots === 'all'
  const shoot = (compact = keeps) => (target as Page).screenshot({ ...settings, compact } as ScreenshotOptions)
  // The picture counts once two in a row agree, so a page that is still settling is never judged.
  let before: Buffer | undefined
  let picture = await shoot()
  const judge = (data: Buffer) => (saved ? comparePngFiles(saved, data, settings) : undefined)
  let verdict = judge(picture)
  while (!verdict?.pass) {
    if (before && Buffer.compare(before, picture) === 0) break
    if (performance.now() > end) return { pass: isNot, message: () => `Timeout ${timeout}ms exceeded: the page never held still for two pictures in a row` }
    before = picture
    await sleep(30)
    picture = await shoot()
    verdict = judge(picture)
  }
  if (!keeps && !verdict!.pass && !isNot) {
    const small = await shoot(true).catch(() => picture)
    if (comparePngFiles(picture, small, { threshold: 0 }).pass) picture = small
  }
  if (!saved || (info._updateSnapshots === 'all' || (info._updateSnapshots === 'changed' && !verdict!.pass))) {
    if (info._updateSnapshots === 'none') return { pass: isNot, message: () => `A snapshot doesn't exist at ${path}.` }
    store(path, picture)
    if (!saved && info._updateSnapshots === 'missing') { info._softErrors.push(new Error(`A snapshot doesn't exist at ${path}, writing actual.`)) }
    return { pass: !isNot, message: () => '' }
  }
  if (!verdict!.pass && !isNot) leave(info, label, saved, picture, verdict!)
  return { pass: verdict!.pass, message: () => `expect(${target instanceof Locator ? 'locator' : 'page'})${isNot ? '.not' : ''}.toHaveScreenshot(expected) failed\n\n${verdict!.reason}\n\nExpected: ${path}` }
}

/** Compares a file with the saved one: a picture by its pixels, text by its lines, anything else byte by byte. */
function compareFiles(saved: Buffer, data: Buffer, text: boolean, options: object): Verdict | { pass: boolean; reason: string } {
  if (saved.equals(data)) return { pass: true, reason: '' }
  if (isPng(data)) return comparePngFiles(saved, data, options)
  if (isJpeg(data)) return comparePng(decodeJpeg(saved), decodeJpeg(data), options)
  if (!text) return { pass: false, reason: `The files differ. The saved one has ${saved.length} bytes, the new one ${data.length}.` }
  return { pass: false, reason: diff(saved.toString(), data.toString()) ?? `Expected: ${saved}\nReceived: ${data}` }
}
const isPng = (file: Buffer) => file.toString('latin1', 1, 4) === 'PNG'

export function matchSnapshot(received: Buffer | string, args: any[], isNot: boolean): Result {
  if (state.expect.ignoreSnapshots) return { pass: !isNot, message: () => '' }
  const data = Buffer.from(received as string)
  const text = typeof received === 'string'
  const { options, path, label, info } = place(args, text ? '.txt' : isPng(data) ? '.png' : isJpeg(data) ? '.jpg' : '.dat')
  if (!existsSync(path) || info._updateSnapshots === 'all') {
    if (info._updateSnapshots === 'none') return { pass: isNot, message: () => `A snapshot doesn't exist at ${path}.` }
    const missing = !existsSync(path)
    store(path, data)
    if (missing && info._updateSnapshots === 'missing') info._softErrors.push(new Error(`A snapshot doesn't exist at ${path}, writing actual.`))
    return { pass: !isNot, message: () => '' }
  }
  const saved = readFileSync(path)
  const verdict = compareFiles(saved, data, text || extname(path) === '.txt', { ...state.expect.toMatchSnapshot, ...options })
  if (!verdict.pass && info._updateSnapshots === 'changed') { store(path, data); return { pass: !isNot, message: () => '' } }
  if ('count' in verdict && !verdict.pass && !isNot) leave(info, label, saved, data, verdict)
  return { pass: verdict.pass, message: () => `expect(value)${isNot ? '.not' : ''}.toMatchSnapshot(expected) failed\n\n${verdict.reason}\n\nExpected: ${path}` }
}

// ---- outlines

type Node = { role: string; name?: string | RegExp; states: Map<string, string>; text?: string | RegExp; children: Node[] }
const value = (raw: string): string | RegExp => { const text = raw.trim(); const pattern = /^\/(.*)\/$/.exec(text); if (pattern) return new RegExp(pattern[1]!); if (/^".*"$/s.test(text)) { try { return JSON.parse(text) } catch { return text.slice(1, -1) } } return text.replace(/^'(.*)'$/s, '$1') }
/** Reads the indented outline that `ariaSnapshot` prints. */
export function parseAria(source: string): Node[] {
  const lines = source.split('\n').filter((line) => line.trim())
  const root: Node = { role: 'fragment', states: new Map(), children: [] }
  const stack: { indent: number; node: Node }[] = [{ indent: -1, node: root }]
  for (const line of lines) {
    const match = /^(\s*)- (.*)$/.exec(line)
    if (!match) continue
    const indent = match[1]!.length
    while (stack.at(-1)!.indent >= indent) stack.pop()
    let body = match[2]!.trim()
    if (/^'.*':?$/.test(body)) body = body.replace(/^'(.*)'(:?)$/, '$1$2')
    const head = /^([\w-]+)(?:\s+("(?:[^"\\]|\\.)*"|\/(?:[^/\\]|\\.)*\/))?((?:\s*\[[^\]]*\])*)\s*(?::\s*(.*))?$/s.exec(body)
    if (!head) continue
    const node: Node = { role: head[1]!, states: new Map(), children: [] }
    if (head[2]) node.name = value(head[2])
    for (const mark of head[3]!.matchAll(/\[([\w-]+)(?:=([^\]]*))?\]/g)) if (!['ref', 'box', 'focused', 'cursor'].includes(mark[1]!)) node.states.set(mark[1]!, mark[2] ?? 'true')
    if (head[4]) node.text = value(head[4])
    if (node.role === 'text') { node.name = node.text; node.text = undefined }
    stack.at(-1)!.node.children.push(node)
    stack.push({ indent, node })
  }
  return root.children
}
const said = (actual: string | RegExp | undefined, wanted: string | RegExp | undefined) => wanted === undefined || (wanted instanceof RegExp ? wanted.test(String(actual ?? '')) : String(actual ?? '').replace(/\s+/g, ' ').trim() === wanted.replace(/\s+/g, ' ').trim())
const words = (node: Node): string => [node.role === 'text' ? node.name : node.text, ...node.children.map(words)].filter(Boolean).join(' ')
function fits(actual: Node, wanted: Node): boolean {
  if (actual.role !== wanted.role || !said(actual.name, wanted.name)) return false
  for (const [key, mark] of wanted.states) if ((actual.states.get(key) ?? 'false') !== mark) return false
  if (wanted.text !== undefined && !said(words(actual), wanted.text) && !said(actual.text, wanted.text) && !said(actual.name, wanted.text)) return false
  return contains(actual.children.length ? actual.children : actual.text !== undefined ? [{ role: 'text', name: actual.text, states: new Map(), children: [] }] : [], wanted.children)
}
/** Every wanted line appears, in order. Lines in between are fine. */
const contains = (actual: Node[], wanted: Node[]) => { let at = 0; for (const node of actual) if (at < wanted.length && fits(node, wanted[at]!)) at++; return at === wanted.length }
const anywhere = (actual: Node[], wanted: Node[]): boolean => contains(actual, wanted) || actual.some((node) => anywhere(node.children, wanted))
export async function matchAria(target: Page | Locator, expected: string, isNot: boolean, timeout: number): Promise<Result> {
  const end = performance.now() + timeout
  const wanted = parseAria(expected)
  let outline = ''
  for (;;) {
    outline = await target.ariaSnapshot({ timeout: timeout || 1 }).catch(() => '')
    const pass = anywhere(parseAria(outline), wanted)
    if (pass !== isNot || performance.now() >= end) return { pass, message: () => `expect(${target instanceof Locator ? 'locator' : 'page'})${isNot ? '.not' : ''}.toMatchAriaSnapshot(expected) failed\n\n${diff(expected.trim(), outline) ?? outline}` }
    await sleep(50)
  }
}
export { join }
