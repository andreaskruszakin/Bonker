import { crc32, deflateSync, inflateSync } from 'node:zlib'

export type Picture = { width: number; height: number; data: Uint8Array }

export function decodePng(file: Buffer): Picture {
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
  const raw = inflateSync(Buffer.concat(parts))
  const stride = width * channels
  const out = new Uint8Array(width * height * 4)
  let before = new Uint8Array(stride)
  let line = new Uint8Array(stride)
  for (let y = 0; y < height; y++) {
    const from = y * (stride + 1)
    const filter = raw[from]!
    for (let i = 0; i < stride; i++) {
      const value = raw[from + 1 + i]!
      const a = i >= channels ? line[i - channels]! : 0
      const b = before[i]!
      const c = i >= channels ? before[i - channels]! : 0
      let guess = 0
      if (filter === 1) guess = a
      else if (filter === 2) guess = b
      else if (filter === 3) guess = (a + b) >> 1
      else if (filter === 4) { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); guess = pa <= pb && pa <= pc ? a : pb <= pc ? b : c }
      line[i] = value + guess
    }
    for (let x = 0; x < width; x++) {
      const to = (y * width + x) * 4
      const i = x * channels
      if (channels >= 3) { out[to] = line[i]!; out[to + 1] = line[i + 1]!; out[to + 2] = line[i + 2]!; out[to + 3] = channels === 4 ? line[i + 3]! : 255 } else { out[to] = out[to + 1] = out[to + 2] = line[i]!; out[to + 3] = channels === 2 ? line[i + 1]! : 255 }
    }
    ;[before, line] = [line, before]
  }
  return { width, height, data: out }
}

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

/** Colour distance as the eye weighs it (YIQ), against white where a pixel is see-through. */
function distance(a: Uint8Array, b: Uint8Array, i: number) {
  const over = (value: number, alpha: number) => 255 + (value - 255) * (alpha / 255)
  const r = over(a[i]!, a[i + 3]!) - over(b[i]!, b[i + 3]!)
  const g = over(a[i + 1]!, a[i + 3]!) - over(b[i + 1]!, b[i + 3]!)
  const u = over(a[i + 2]!, a[i + 3]!) - over(b[i + 2]!, b[i + 3]!)
  const y = r * 0.29889531 + g * 0.58662247 + u * 0.11448223
  const k = r * 0.59597799 - g * 0.2741761 - u * 0.32180189
  const q = r * 0.21147017 - g * 0.52261711 + u * 0.31114694
  return 0.5053 * y * y + 0.299 * k * k + 0.1957 * q * q
}
export function comparePng(expected: Picture, actual: Picture, { threshold = 0.2, maxDiffPixels, maxDiffPixelRatio }: { threshold?: number; maxDiffPixels?: number; maxDiffPixelRatio?: number } = {}): { pass: boolean; reason: string; count: number; diff?: Picture } {
  if (expected.width !== actual.width || expected.height !== actual.height) return { pass: false, count: -1, reason: `Expected an image ${expected.width}px by ${expected.height}px, received ${actual.width}px by ${actual.height}px.` }
  const limit = 35215 * threshold * threshold
  const out = new Uint8Array(expected.data.length)
  let count = 0
  for (let i = 0; i < out.length; i += 4) {
    const same = expected.data[i] === actual.data[i] && expected.data[i + 1] === actual.data[i + 1] && expected.data[i + 2] === actual.data[i + 2] && expected.data[i + 3] === actual.data[i + 3]
    if (!same && distance(expected.data, actual.data, i) > limit) { count++; out.set([255, 0, 0, 255], i) } else { const gray = 255 - (255 - (actual.data[i]! * 0.3 + actual.data[i + 1]! * 0.59 + actual.data[i + 2]! * 0.11)) * 0.1; out.set([gray, gray, gray, 255], i) }
  }
  const total = expected.width * expected.height
  const allowed = Math.min(maxDiffPixels ?? Infinity, maxDiffPixelRatio === undefined ? Infinity : maxDiffPixelRatio * total)
  const pass = count <= (allowed === Infinity ? 0 : allowed)
  return { pass, count, reason: `${count} pixels (ratio ${(count / total).toFixed(2)} of all image pixels) are different.`, diff: { width: expected.width, height: expected.height, data: out } }
}
