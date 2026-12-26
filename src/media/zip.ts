// The little of the zip format a HAR archive needs: whole files, stored or deflated.
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib'

export function writeZip(files: Map<string, Buffer>): Buffer {
  const parts: Buffer[] = []
  const index: Buffer[] = []
  let at = 0
  for (const [name, data] of files) {
    const path = Buffer.from(name)
    const packed = deflateRawSync(data)
    const shared = Buffer.alloc(26)
    shared.writeUInt16LE(20, 0)
    shared.writeUInt16LE(0x800, 2) // names are UTF-8
    shared.writeUInt16LE(8, 4)
    shared.writeUInt16LE(0x21, 8) // 1 January 1980, so the same files make the same archive
    shared.writeUInt32LE(crc32(data), 10)
    shared.writeUInt32LE(packed.length, 14)
    shared.writeUInt32LE(data.length, 18)
    shared.writeUInt16LE(path.length, 22)
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), shared, path, packed)
    const tail = Buffer.alloc(14)
    tail.writeUInt32LE(at, 10)
    index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), shared, tail, path)
    at += 30 + path.length + packed.length
  }
  const directory = Buffer.concat(index)
  const end = Buffer.alloc(22)
  end.write('PK\x05\x06', 0, 'latin1')
  end.writeUInt16LE(files.size, 8)
  end.writeUInt16LE(files.size, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, directory, end])
}

/** Reads the directory at once and unpacks a file when it is asked for. */
export function readZip(zip: Buffer): Map<string, () => Buffer> {
  const end = zip.lastIndexOf('PK\x05\x06', undefined, 'latin1')
  if (end < 0) throw new Error('This is not a zip archive')
  const files = new Map<string, () => Buffer>()
  for (let at = zip.readUInt32LE(end + 16), left = zip.readUInt16LE(end + 10); left > 0; left--) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error('The zip archive is damaged')
    const method = zip.readUInt16LE(at + 10)
    const size = zip.readUInt32LE(at + 20)
    const length = zip.readUInt16LE(at + 28)
    const start = zip.readUInt32LE(at + 42)
    files.set(zip.toString('utf8', at + 46, at + 46 + length), () => {
      const from = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28)
      const data = zip.subarray(from, from + size)
      if (method === 0) return data
      if (method === 8) return inflateRawSync(data)
      throw new Error(`The zip archive uses compression ${method}, and only deflate is read`)
    })
    at += 46 + length + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
  }
  return files
}
