// A zip file with nothing but Node: what a trace needs to be written and read, and no more.
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib'

/** Pictures and fonts are compressed already, and squeezing them again only costs time. */
const packed = /\.(jpe?g|png|webp|avif|gif|woff2?|mp4|webm|zip)$/i
const LOCAL = 0x04034b50
const CENTRAL = 0x02014b50
const END = 0x06054b50
/** Sizes and offsets are 32 bits. Past that a zip needs a second format that this writer leaves out. */
const MOST = 0xffffffff

export function writeZip(files: Iterable<[string, Buffer]>): Buffer {
  const out: Buffer[] = []
  const index: Buffer[] = []
  let at = 0
  for (const [name, data] of files) {
    const store = packed.test(name) || data.length < 64
    const body = store ? data : deflateRawSync(data, { level: 1 })
    const title = Buffer.from(name)
    // Version 2.0, names in UTF-8, dated 1 January 1980: the time of writing tells a reader nothing the trace doesn't.
    const facts = Buffer.alloc(26)
    facts.writeUInt16LE(20, 0)
    facts.writeUInt16LE(0x0800, 2)
    facts.writeUInt16LE(store ? 0 : 8, 4)
    facts.writeUInt16LE(0x21, 8)
    facts.writeUInt32LE(crc32(data), 10)
    facts.writeUInt32LE(body.length, 14)
    facts.writeUInt32LE(data.length, 18)
    facts.writeUInt16LE(title.length, 22)
    const head = Buffer.alloc(4)
    head.writeUInt32LE(LOCAL)
    out.push(head, facts, title, body)
    const entry = Buffer.alloc(6)
    entry.writeUInt32LE(CENTRAL)
    entry.writeUInt16LE(20, 4)
    const place = Buffer.alloc(14)
    place.writeUInt32LE(at, 10)
    index.push(entry, facts, place, title)
    at += 30 + title.length + body.length
    if (at > MOST) throw new Error('This trace is larger than 4 GB, which a zip file cannot hold')
  }
  const size = index.reduce((sum, part) => sum + part.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(END)
  end.writeUInt16LE(index.length / 4, 8)
  end.writeUInt16LE(index.length / 4, 10)
  end.writeUInt32LE(size, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...out, ...index, end])
}

/** Every file in a zip, unpacked when it is asked for. Reads what Playwright writes as well. */
export function readZip(data: Buffer): Map<string, () => Buffer> {
  let end = data.length - 22
  while (end >= 0 && data.readUInt32LE(end) !== END) end--
  if (end < 0) throw new Error('This is not a zip file')
  const files = new Map<string, () => Buffer>()
  let at = data.readUInt32LE(end + 16)
  for (let left = data.readUInt16LE(end + 10); left > 0; left--) {
    if (data.readUInt32LE(at) !== CENTRAL) throw new Error('This zip file is damaged')
    const method = data.readUInt16LE(at + 10)
    const size = data.readUInt32LE(at + 20)
    const named = data.readUInt16LE(at + 28)
    const place = data.readUInt32LE(at + 42)
    files.set(data.toString('utf8', at + 46, at + 46 + named), () => {
      const from = place + 30 + data.readUInt16LE(place + 26) + data.readUInt16LE(place + 28)
      const body = data.subarray(from, from + size)
      return method === 8 ? inflateRawSync(body) : body
    })
    at += 46 + named + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32)
  }
  return files
}
