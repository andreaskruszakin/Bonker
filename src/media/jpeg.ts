// Reads a JPEG into pixels, so a saved one can be compared by what it shows. Two encoders, or two versions of
// one, pack the same picture into different bytes. Baseline and progressive files, gray or in colour.
import type { Picture } from './png.ts'

const zigzag = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63]
const waves = new Float64Array(64)
for (let x = 0; x < 8; x++) for (let u = 0; u < 8; u++) waves[x * 8 + u] = (u ? 0.5 : Math.SQRT1_2 / 2) * Math.cos(((2 * x + 1) * u * Math.PI) / 16)

/** One of the picture's planes: brightness, or one of the two colours. `h` and `v` are its blocks per unit. */
type Plane = { id: number; h: number; v: number; table: number; wide: number; high: number; across: number; blocks: Int16Array; dc: Uint16Array; ac: Uint16Array; last: number }

/** Every 16 bits that can follow, with the length of the code they start with and the value it stands for. */
function codes(counts: Uint8Array, values: Uint8Array) {
  const table = new Uint16Array(1 << 16)
  let at = 0
  let next = 0
  for (let length = 1; length <= 16; length++) for (let i = 0; i < counts[length - 1]!; i++) { const size = 1 << (16 - length); table.fill((length << 8) | values[next++]!, at, at + size); at += size }
  return table
}

/** The bits between two markers, where a 0 follows every 255 that is data. */
class Bits {
  private at = 0
  private held = 0
  private count = 0
  private readonly data: Uint8Array
  constructor(packed: Uint8Array) {
    this.data = new Uint8Array(packed.length)
    let to = 0
    for (let i = 0; i < packed.length; i++) { this.data[to++] = packed[i]!; if (packed[i] === 255) i++ }
  }
  private need(count: number) { while (this.count < count) { this.held = (this.held << 8) | (this.data[this.at++] ?? 0); this.count += 8 } }
  symbol(table: Uint16Array) { this.need(16); const found = table[(this.held >>> (this.count - 16)) & 65535]!; this.count -= found >> 8; return found & 255 }
  read(count: number) { if (!count) return 0; this.need(count); this.count -= count; return (this.held >>> this.count) & ((1 << count) - 1) }
  signed(count: number) { const value = this.read(count); return count && value < 1 << (count - 1) ? value - (1 << count) + 1 : value }
}

export const isJpeg = (file: Buffer) => file[0] === 0xff && file[1] === 0xd8 && file[2] === 0xff

export function decodeJpeg(file: Buffer): Picture {
  const quantities: Uint16Array[] = []
  const dc: Uint16Array[] = []
  const ac: Uint16Array[] = []
  let planes: Plane[] = []
  let [width, height, most, tallest, interval] = [0, 0, 1, 1, 0]
  let progressive = false
  let mixed = true

  /** One pass over the picture. A baseline file has one, a progressive file about ten that each add detail. */
  const scan = (head: Buffer, body: Buffer) => {
    const parts = Array.from({ length: head[0]! }, (_, i) => {
      const plane = planes.find(({ id }) => id === head[1 + i * 2])
      if (!plane) throw new Error('This JPEG names a plane it does not have')
      plane.dc = dc[head[2 + i * 2]! >> 4]!
      plane.ac = ac[head[2 + i * 2]! & 15]!
      return plane
    })
    const [first, end, both] = head.subarray(1 + parts.length * 2) as unknown as [number, number, number]
    const [high, low] = [both >> 4, both & 15]
    let run = 0
    let bits!: Bits
    const whole = ({ blocks, dc, ac }: Plane, at: number, plane: Plane) => {
      blocks[at] = plane.last += bits.signed(bits.symbol(dc))
      for (let k = 1; k < 64; k++) { const code = bits.symbol(ac); const size = code & 15; if (!size && code < 240) break; k += code >> 4; if (size) blocks[at + zigzag[k]!] = bits.signed(size) }
    }
    const start = ({ blocks, dc, ac }: Plane, at: number, plane: Plane) => {
      if (!first) { blocks[at] = (plane.last += bits.signed(bits.symbol(dc))) << low; return }
      if (run) { run--; return }
      for (let k = first; k <= end; k++) {
        const code = bits.symbol(ac)
        const [skip, size] = [code >> 4, code & 15]
        if (!size && skip < 15) { run = (1 << skip) + bits.read(skip) - 1; break }
        k += skip
        if (size) blocks[at + zigzag[k]!] = bits.signed(size) << low
      }
    }
    const refine = ({ blocks, ac }: Plane, at: number) => {
      const one = 1 << low
      if (!first) { if (bits.read(1)) blocks[at] = blocks[at]! | one; return }
      const sharpen = (place: number) => { const value = blocks[place]!; if (bits.read(1) && !(value & one)) blocks[place] = value + (value < 0 ? -one : one) }
      let k = first
      if (!run) for (; k <= end; k++) {
        const code = bits.symbol(ac)
        let skip = code >> 4
        if (!(code & 15) && skip < 15) { run = (1 << skip) + bits.read(skip); break }
        const value = code & 15 ? (bits.read(1) ? one : -one) : 0
        for (; k <= end; k++) { const place = at + zigzag[k]!; if (blocks[place]) sharpen(place); else if (--skip < 0) { if (value) blocks[place] = value; break } }
      }
      if (run) { for (; k <= end; k++) { const place = at + zigzag[k]!; if (blocks[place]) sharpen(place) } run-- }
    }
    const block = !progressive ? whole : high ? refine : start
    const single = parts.length === 1 ? parts[0] : undefined
    const across = single ? single.wide : Math.ceil(width / 8 / most)
    const units = across * (single ? single.high : Math.ceil(height / 8 / tallest))
    let from = 0
    for (let unit = 0; unit < units; unit++) {
      if (!unit || (interval && unit % interval === 0)) {
        let to = from
        while (to < body.length && !(body[to] === 255 && body[to + 1]! >= 0xd0 && body[to + 1]! <= 0xd7)) to++
        bits = new Bits(body.subarray(from, to))
        from = to + 2
        run = 0
        for (const plane of parts) plane.last = 0
      }
      const [x, y] = [unit % across, Math.floor(unit / across)]
      if (single) block(single, (y * single.across + x) * 64, single)
      else for (const plane of parts) for (let v = 0; v < plane.v; v++) for (let h = 0; h < plane.h; h++) block(plane, ((y * plane.v + v) * plane.across + x * plane.h + h) * 64, plane)
    }
  }

  for (let at = 2; at < file.length;) {
    if (file[at] !== 255) { at++; continue }
    const kind = file[at + 1]!
    if (kind === 0xd9) break
    if (kind === 255 || kind === 0 || (kind >= 0xd0 && kind <= 0xd7)) { at += kind === 255 ? 1 : 2; continue }
    const body = file.subarray(at + 4, at + 2 + file.readUInt16BE(at + 2))
    at += 4 + body.length
    if (kind === 0xdb) for (let i = 0; i < body.length;) { const wide = body[i]! >> 4; const table = (quantities[body[i++]! & 15] = new Uint16Array(64)); for (const place of zigzag) { table[place] = wide ? body.readUInt16BE(i) : body[i]!; i += wide ? 2 : 1 } }
    else if (kind === 0xc4) for (let i = 0; i < body.length;) { const counts = body.subarray(i + 1, i + 17); const size = counts.reduce((sum, count) => sum + count, 0); (body[i]! >> 4 ? ac : dc)[body[i]! & 15] = codes(counts, body.subarray(i + 17, i + 17 + size)); i += 17 + size }
    else if (kind === 0xdd) interval = body.readUInt16BE(0)
    else if (kind === 0xee && body.toString('latin1', 0, 5) === 'Adobe') mixed = body[11] !== 0
    else if (kind >= 0xc0 && kind <= 0xcf && kind !== 0xc8 && kind !== 0xcc) {
      if (kind > 0xc2 || body[0] !== 8 || ![1, 3].includes(body[5]!)) throw new Error('Only plain 8-bit JPEG files, gray or in colour, can be compared')
      progressive = kind === 0xc2
      height = body.readUInt16BE(1)
      width = body.readUInt16BE(3)
      const parts = Array.from({ length: body[5]! }, (_, i) => ({ id: body[6 + i * 3]!, h: body[7 + i * 3]! >> 4, v: body[7 + i * 3]! & 15, table: body[8 + i * 3]! }))
      most = Math.max(...parts.map(({ h }) => h))
      tallest = Math.max(...parts.map(({ v }) => v))
      planes = parts.map((part) => {
        const across = Math.ceil(width / 8 / most) * part.h
        return { ...part, across, wide: Math.ceil(Math.ceil((width * part.h) / most) / 8), high: Math.ceil(Math.ceil((height * part.v) / tallest) / 8), blocks: new Int16Array(across * Math.ceil(height / 8 / tallest) * part.v * 64), dc: dc[0]!, ac: ac[0]!, last: 0 }
      })
    } else if (kind === 0xda) {
      let end = at
      while (end < file.length && !(file[end] === 255 && file[end + 1] !== 0 && !(file[end + 1]! >= 0xd0 && file[end + 1]! <= 0xd7))) end++
      scan(body, file.subarray(at, end))
      at = end
    }
  }
  if (!planes.length) throw new Error('This JPEG has no picture in it')

  const drawn = planes.map((plane) => draw(plane, quantities[plane.table]!))
  const data = new Uint8ClampedArray(width * height * 4)
  const columns = planes.map(({ h }) => Uint32Array.from({ length: width }, (_, x) => Math.floor((x * h) / most)))
  for (let y = 0, to = 0; y < height; y++) {
    const rows = planes.map(({ v, across }) => Math.floor((y * v) / tallest) * across * 8)
    for (let x = 0; x < width; x++, to += 4) {
      const light = drawn[0]![rows[0]! + columns[0]![x]!]!
      data[to + 3] = 255
      if (planes.length === 1) { data[to] = data[to + 1] = data[to + 2] = light; continue }
      const blue = drawn[1]![rows[1]! + columns[1]![x]!]!
      const red = drawn[2]![rows[2]! + columns[2]![x]!]!
      data[to] = mixed ? light + 1.402 * (red - 128) : light
      data[to + 1] = mixed ? light - 0.3441363 * (blue - 128) - 0.71413636 * (red - 128) : blue
      data[to + 2] = mixed ? light + 1.772 * (blue - 128) : red
    }
  }
  return { width, height, data: new Uint8Array(data.buffer) }
}

/** A plane's blocks as brightness, 0 to 255, by the inverse cosine transform. */
function draw({ blocks, across }: Plane, table: Uint16Array) {
  const line = across * 8
  const out = new Uint8ClampedArray(blocks.length)
  const half = new Float64Array(64)
  for (let at = 0, block = 0; at < blocks.length; at += 64, block++) {
    const corner = Math.floor(block / across) * line * 8 + (block % across) * 8
    let flat = true
    for (let i = 1; i < 64 && flat; i++) flat = !blocks[at + i]
    if (flat) { const level = 128 + (blocks[at]! * table[0]!) / 8; for (let y = 0; y < 8; y++) out.fill(level, corner + y * line, corner + y * line + 8); continue }
    for (let v = 0; v < 8; v++) for (let x = 0; x < 8; x++) {
      let sum = 0
      for (let u = 0; u < 8; u++) { const value = blocks[at + v * 8 + u]!; if (value) sum += value * table[v * 8 + u]! * waves[x * 8 + u]! }
      half[v * 8 + x] = sum
    }
    for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) {
      let sum = 128
      for (let v = 0; v < 8; v++) sum += half[v * 8 + x]! * waves[y * 8 + v]!
      out[corner + y * line + x] = sum
    }
  }
  return out
}
