import { crc32, deflateSync, inflateSync } from 'node:zlib'

export type Picture = { width: number; height: number; data: Uint8Array }

type Lines = { width: number; height: number; channels: number; /** Each line after one byte that is always 0. */ raw: Buffer }

/** The pixels as the file holds them, with the filter that packed each line taken off, in place. */
function unpack(file: Buffer): Lines {
  let at = 8
  let width = 0
  let height = 0
  let channels = 4
  const parts: Buffer[] = []
  while (at < file.length) {
    const size = file.readUInt32BE(at)
    const type = file.toString('latin1', at + 4, at + 8)
    const body = file.subarray(at + 8, at + 8 + size)
    if (type === 'IHDR') {
      width = body.readUInt32BE(0)
      height = body.readUInt32BE(4)
      const known = { 0: 1, 2: 3, 4: 2, 6: 4 }[body[9]!]
      if (body[8] !== 8 || !known || body[12]) throw new Error('Only plain 8-bit PNG files can be compared')
      channels = known
    } else if (type === 'IDAT') parts.push(body)
    at += size + 12
  }
  const line = width * channels + 1
  const raw = inflateSync(parts.length === 1 ? parts[0]! : Buffer.concat(parts), { chunkSize: Math.max(64, line * height + 1) })
  // One loop for each filter, because this runs for every byte of every picture that is compared.
  for (let y = 0; y < height; y++) {
    const from = y * line + 1
    const end = from + line - 1
    const first = Math.min(from + channels, end)
    const filter = raw[from - 1]!
    raw[from - 1] = 0
    if (filter === 1 || (filter === 4 && !y)) for (let i = first; i < end; i++) raw[i] = raw[i]! + raw[i - channels]!
    else if (filter === 2) { if (y) for (let i = from; i < end; i++) raw[i] = raw[i]! + raw[i - line]! }
    else if (filter === 3) {
      for (let i = from; i < first; i++) raw[i] = raw[i]! + ((y ? raw[i - line]! : 0) >> 1)
      for (let i = first; i < end; i++) raw[i] = raw[i]! + ((raw[i - channels]! + (y ? raw[i - line]! : 0)) >> 1)
    } else if (filter === 4) {
      for (let i = from; i < first; i++) raw[i] = raw[i]! + raw[i - line]!
      for (let i = first; i < end; i++) {
        const a = raw[i - channels]!
        const b = raw[i - line]!
        const c = raw[i - line - channels]!
        const pa = b > c ? b - c : c - b
        const pb = a > c ? a - c : c - a
        const both = a + b - c - c
        const pc = both < 0 ? -both : both
        raw[i] = raw[i]! + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)
      }
    }
  }
  return { width, height, channels, raw }
}
function expand({ width, height, channels, raw }: Lines): Picture {
  const line = width * channels + 1
  const data = new Uint8Array(width * height * 4)
  if (channels === 4) for (let y = 0; y < height; y++) data.set(raw.subarray(y * line + 1, (y + 1) * line), y * width * 4)
  else for (let y = 0, to = 0; y < height; y++) for (let i = y * line + 1, end = (y + 1) * line; i < end; i += channels, to += 4) {
    data[to] = raw[i]!
    data[to + 1] = raw[channels === 3 ? i + 1 : i]!
    data[to + 2] = raw[channels === 3 ? i + 2 : i]!
    data[to + 3] = channels === 2 ? raw[i + 1]! : 255
  }
  return { width, height, data }
}
export const decodePng = (file: Buffer): Picture => expand(unpack(file))

export function encodePng({ width, height, data }: Picture): Buffer {
  const raw = Buffer.alloc(height * (width * 4 + 1))
  for (let y = 0; y < height; y++) raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1)
  const chunk = (type: string, body: Buffer) => { const head = Buffer.alloc(8); head.writeUInt32BE(body.length); head.write(type, 4, 'latin1'); const tail = Buffer.alloc(4); tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])) >>> 0); return Buffer.concat([head, body, tail]) }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width)
  header.writeUInt32BE(height, 4)
  header.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))])
}

const over = (value: number, alpha: number) => 255 + (value - 255) * (alpha / 255)
const luma = (r: number, g: number, b: number) => r * 0.29889531 + g * 0.58662247 + b * 0.11448223
/** How much lighter the pixel at `i` is than the one at `j`. */
const brightness = (a: Uint8Array, b: Uint8Array, i: number, j: number) => luma(over(a[i]!, a[i + 3]!) - over(b[j]!, b[j + 3]!), over(a[i + 1]!, a[i + 3]!) - over(b[j + 1]!, b[j + 3]!), over(a[i + 2]!, a[i + 3]!) - over(b[j + 2]!, b[j + 3]!))
/** Colour distance as the eye weighs it (YIQ), against white where a pixel is see-through. */
function distance(a: Uint8Array, b: Uint8Array, i: number) {
  const r = over(a[i]!, a[i + 3]!) - over(b[i]!, b[i + 3]!)
  const g = over(a[i + 1]!, a[i + 3]!) - over(b[i + 1]!, b[i + 3]!)
  const u = over(a[i + 2]!, a[i + 3]!) - over(b[i + 2]!, b[i + 3]!)
  const y = luma(r, g, u)
  const k = r * 0.59597799 - g * 0.2741761 - u * 0.32180189
  const q = r * 0.21147017 - g * 0.52261711 + u * 0.31114694
  return 0.5053 * y * y + 0.299 * k * k + 0.1957 * q * q
}
/**
 * Whether a pixel is only the smoothed edge of a shape, which a font or a line gets drawn with a hair differently
 * from one run to the next. Such a pixel sits between a darker and a lighter one, and one of those two is part of a
 * plain area in both pictures. After "Anti-aliased Pixel and Intensity Slope Detector" by V. Vysniauskas (2009),
 * with the same rules as pixelmatch, so a picture passes here when it passes in Playwright.
 */
function smoothed(one: Picture, other: Picture, x: number, y: number) {
  const { width, height, data } = one
  const [left, right, top, bottom] = [Math.max(x - 1, 0), Math.min(x + 1, width - 1), Math.max(y - 1, 0), Math.min(y + 1, height - 1)]
  const at = (y * width + x) * 4
  let alike = x === left || x === right || y === top || y === bottom ? 1 : 0
  let [darkest, dark, lightest, light] = [0, -1, 0, -1]
  for (let i = left; i <= right; i++) for (let j = top; j <= bottom; j++) {
    if (i === x && j === y) continue
    const next = (j * width + i) * 4
    const change = brightness(data, data, at, next)
    if (change === 0) { if (++alike > 2) return false } else if (change < darkest) { darkest = change; dark = next } else if (change > lightest) { lightest = change; light = next }
  }
  if (dark < 0 || light < 0) return false
  return (plain(one, dark) && plain(other, dark)) || (plain(one, light) && plain(other, light))
}
/** At least three neighbours have the same colour. The edge of the picture counts as one. */
function plain({ width, height, data }: Picture, at: number) {
  const [x, y] = [(at >> 2) % width, Math.floor((at >> 2) / width)]
  const [left, right, top, bottom] = [Math.max(x - 1, 0), Math.min(x + 1, width - 1), Math.max(y - 1, 0), Math.min(y + 1, height - 1)]
  let alike = x === left || x === right || y === top || y === bottom ? 1 : 0
  for (let i = left; i <= right; i++) for (let j = top; j <= bottom; j++) {
    const next = (j * width + i) * 4
    if (next !== at && data[at] === data[next] && data[at + 1] === data[next + 1] && data[at + 2] === data[next + 2] && data[at + 3] === data[next + 3] && ++alike > 2) return true
  }
  return false
}

type Tolerance = { threshold?: number; maxDiffPixels?: number; maxDiffPixelRatio?: number }
export type Verdict = { pass: boolean; reason: string; count: number; diff?: Picture }
/** Compares two files. Pictures with the same pixels, which is nearly all of them, are done before any pixel is looked at alone. */
export function comparePngFiles(expected: Buffer, actual: Buffer, tolerance: Tolerance = {}): Verdict {
  const same = { pass: true, count: 0, reason: '' }
  if (expected.equals(actual)) return same
  const [a, b] = [unpack(expected), unpack(actual)]
  if (a.width === b.width && a.height === b.height && a.channels === b.channels && a.raw.equals(b.raw)) return same
  return comparePng(expand(a), expand(b), tolerance)
}
export function comparePng(expected: Picture, actual: Picture, { threshold = 0.2, maxDiffPixels, maxDiffPixelRatio }: Tolerance = {}): Verdict {
  if (expected.width !== actual.width || expected.height !== actual.height) return { pass: false, count: -1, reason: `Expected an image ${expected.width}px by ${expected.height}px, received ${actual.width}px by ${actual.height}px.` }
  const limit = 35215 * threshold * threshold
  const words = ({ data }: Picture) => new Uint32Array(data.buffer, data.byteOffset, data.length >> 2)
  const [before, after] = [words(expected), words(actual)]
  const different: number[] = []
  for (let i = 0; i < before.length; i++) {
    if (before[i] === after[i] || distance(expected.data, actual.data, i * 4) <= limit) continue
    const [x, y] = [i % expected.width, Math.floor(i / expected.width)]
    if (!smoothed(expected, actual, x, y) && !smoothed(actual, expected, x, y)) different.push(i * 4)
  }
  const count = different.length
  const total = expected.width * expected.height
  const allowed = Math.min(maxDiffPixels ?? Infinity, maxDiffPixelRatio === undefined ? Infinity : maxDiffPixelRatio * total)
  const pass = count <= (allowed === Infinity ? 0 : allowed)
  const reason = `${count} pixels (ratio ${(count / total).toFixed(2)} of all image pixels) are different.`
  if (pass) return { pass, count, reason }
  const out = new Uint8Array(expected.data.length)
  for (let i = 0; i < out.length; i += 4) { out[i] = out[i + 1] = out[i + 2] = 255 - (255 - (actual.data[i]! * 0.3 + actual.data[i + 1]! * 0.59 + actual.data[i + 2]! * 0.11)) * 0.1; out[i + 3] = 255 }
  for (const i of different) out.set([255, 0, 0], i)
  return { pass, count, reason, diff: { width: expected.width, height: expected.height, data: out } }
}
