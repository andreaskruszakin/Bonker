// How values travel between Node and the browser. Uses nothing a worker lacks, so the same code
// runs in pages, where the engine builds on it, and in workers, where it is all there is.
export class Values {
  parse(json: any, handles: any[]): any {
    const seen: any[] = []
    const read = (value: any): any => {
      if (value === null || typeof value !== 'object') return value
      if (Array.isArray(value)) { const list: any[] = []; seen.push(list); for (const item of value) list.push(read(item)); return list }
      if ('$b' in value) {
        const { $b: kind, v } = value
        switch (kind) {
          case 'u': return undefined
          case 'n': return v === '-0' ? -0 : Number(v)
          case 'i': return BigInt(v)
          case 'd': return new Date(v)
          case 'r': return new RegExp(v, value.f)
          case 'l': return new URL(v)
          case 'e': { const error = new Error(v); error.name = value.n; error.stack = value.s; return error }
          case 'h': return handles[v]
          case 't': { const bytes = Uint8Array.from(atob(v), (char) => char.charCodeAt(0)); return value.k === 'ArrayBuffer' ? bytes.buffer : new (globalThis as any)[value.k](bytes.buffer) }
          case 's': return seen[v]
        }
      }
      const object: any = {}
      seen.push(object)
      for (const key of Object.keys(value)) object[key] = read(value[key])
      return object
    }
    return read(json)
  }

  /** Values JSON would lose (undefined, NaN, dates, errors, cycles) travel under a `$b` tag. */
  pack(input: any): any {
    const seen = new Map<object, number>()
    const write = (value: any): any => {
      if (value === undefined || typeof value === 'function' || typeof value === 'symbol') return { $b: 'u' }
      if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
      if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0) ? value : { $b: 'n', v: Object.is(value, -0) ? '-0' : String(value) }
      if (typeof value === 'bigint') return { $b: 'i', v: String(value) }
      if (value === globalThis) return 'ref: <Window>'
      if (typeof Document === 'function' && value instanceof Document) return 'ref: <Document>'
      if (typeof Node === 'function' && value instanceof Node) return 'ref: <Node>'
      if (value instanceof Date) return { $b: 'd', v: Number.isNaN(Number(value)) ? NaN : value.toISOString() }
      if (value instanceof URL) return { $b: 'l', v: value.href }
      if (value instanceof RegExp) return { $b: 'r', v: value.source, f: value.flags }
      if (value instanceof Error) return { $b: 'e', n: value.name, v: value.message, s: String(value.stack ?? '') }
      const known = seen.get(value)
      if (known !== undefined) return { $b: 's', v: known }
      if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
        const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
        let text = ''
        for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
        return { $b: 't', k: value.constructor.name, v: btoa(text) }
      }
      seen.set(value, seen.size)
      if (Array.isArray(value)) return value.map(write)
      let keys: string[]
      try { keys = Object.keys(value) } catch { return { $b: 'u' } }
      // The window of a frame from another origin lets nobody ask what it has, so it ends up as an empty object.
      if (!keys.length) try { if (typeof value.toJSON === 'function') return write(value.toJSON()) } catch { /* an empty object */ }
      const out: any = {}
      for (const key of keys) { let item; try { item = value[key] } catch { continue } out[key] = write(item) }
      return out
    }
    return write(input)
  }

  protected async packed(work: () => any) {
    try { return { v: this.pack(await work()) } } catch (error) {
      return { e: error instanceof Error ? { name: error.name, message: error.message, stack: String(error.stack ?? '') } : { name: 'Error', message: typeof error === 'object' ? JSON.stringify(error) : String(error), stack: '' } }
    }
  }
  evaluate(fn: any, arg: any, handles: any[]) { return this.packed(() => fn(this.parse(arg, handles))) }
  evaluateText(text: string, arg: any, handles: any[]) {
    return this.packed(() => { const value = (0, eval)(text); return typeof value === 'function' ? value(this.parse(arg, handles)) : value })
  }
  handleText(text: string, arg: any, handles: any[]) { const value = (0, eval)(text); return typeof value === 'function' ? value(this.parse(arg, handles)) : value }
}

export const values = new Values()
