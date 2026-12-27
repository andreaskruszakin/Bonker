// Everything a site keeps in the browser, out and back in. The shape is the one Playwright writes,
// so a saved state file means the same to both tools.
type Tagged = any
type StoredRecord = { key?: any; keyEncoded?: Tagged; value?: any; valueEncoded?: Tagged }
type StoredIndex = { name: string; keyPath?: string; keyPathArray?: string[]; multiEntry: boolean; unique: boolean }
type StoredStore = { name: string; autoIncrement: boolean; keyPath?: string; keyPathArray?: string[]; indexes: StoredIndex[]; records: StoredRecord[] }
export type StoredDatabase = { name: string; version: number; stores: StoredStore[] }
export type StoredFile = { path: string; type: 'directory' } | { path: string; type: 'file'; base64: string }
export type Kept = { localStorage: { name: string; value: string }[]; indexedDB?: StoredDatabase[]; opfs?: StoredFile[] }

const arrays: Record<string, any> = { i8: Int8Array, ui8: Uint8Array, ui8c: Uint8ClampedArray, i16: Int16Array, ui16: Uint16Array, i32: Int32Array, ui32: Uint32Array, f32: Float32Array, f64: Float64Array, bi64: BigInt64Array, bui64: BigUint64Array }
const toText = (bytes: Uint8Array) => { let text = ''; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(text) }
const toBytes = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0))
const answer = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error) })

/** Plain JSON values stay readable in the file. Anything else goes under a tag. */
function store(input: any): { plain: any } | { tagged: Tagged } {
  let plain = true
  const seen = new Map<object, number>()
  const write = (value: any): Tagged => {
    if (typeof value === 'string' || typeof value === 'boolean') return value
    if (value === null) return { v: 'null' }
    if (typeof value === 'number' && Number.isFinite(value) && !Object.is(value, -0)) return value
    const simple = Array.isArray(value) || (typeof value === 'object' && value.constructor === Object)
    if (!simple) plain = false
    if (typeof value === 'number') return { v: Object.is(value, -0) ? '-0' : String(value) }
    if (typeof value === 'bigint') return { bi: String(value) }
    if (value instanceof Date) return { d: value.toJSON() }
    if (value instanceof RegExp) return { r: { p: value.source, f: value.flags } }
    if (value instanceof Error) return { e: { n: value.name, m: value.message, s: String(value.stack ?? '') } }
    for (const k in arrays) if (value instanceof arrays[k]) return { ta: { b: toText(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)), k } }
    if (value instanceof ArrayBuffer) return { ab: { b: toText(new Uint8Array(value)) } }
    if (typeof value !== 'object') return { v: 'undefined' }
    // What a file can't hold, such as a key made by the browser, is left as an object with nothing in it, as Playwright does.
    const known = seen.get(value)
    if (known) { plain = false; return { ref: known } }
    const id = seen.size + 1
    seen.set(value, id)
    return Array.isArray(value) ? { a: value.map(write), id } : { o: Object.keys(value).map((k) => ({ k, v: write(value[k]) })), id }
  }
  const tagged = write(input)
  return plain ? { plain: input } : { tagged }
}
function revive(value: Tagged, seen = new Map<number, any>()): any {
  if (value === null || typeof value !== 'object') return value
  if ('ref' in value) return seen.get(value.ref)
  if ('v' in value) return value.v === 'undefined' ? undefined : value.v === 'null' ? null : value.v === '-0' ? -0 : Number(value.v)
  if ('d' in value) return new Date(value.d)
  if ('u' in value) return new URL(value.u)
  if ('bi' in value) return BigInt(value.bi)
  if ('r' in value) return new RegExp(value.r.p, value.r.f)
  if ('e' in value) return Object.assign(new Error(value.e.m), { name: value.e.n, stack: value.e.s })
  if ('ta' in value) return new arrays[value.ta.k](toBytes(value.ta.b).buffer)
  if ('ab' in value) return toBytes(value.ab.b).buffer
  if ('a' in value) { const list: any[] = []; seen.set(value.id, list); for (const item of value.a) list.push(revive(item, seen)); return list }
  const object: any = {}
  seen.set(value.id, object)
  for (const { k, v } of value.o ?? []) if (k !== '__proto__') object[k] = revive(v, seen)
  return object
}
const pathOf = ({ keyPath }: { keyPath: string | string[] | null }) => (Array.isArray(keyPath) ? { keyPathArray: keyPath } : typeof keyPath === 'string' ? { keyPath } : {})

async function readDatabase({ name, version }: IDBDatabaseInfo): Promise<StoredDatabase> {
  const database = await answer(indexedDB.open(name!))
  try {
    const names = [...database.objectStoreNames]
    if (!names.length) return { name: name!, version: version!, stores: [] }
    const work = database.transaction(names)
    return {
      name: name!, version: version!, stores: await Promise.all(names.map(async (name) => {
        const from = work.objectStore(name)
        const [keys, values] = await Promise.all([answer(from.getAllKeys()), answer(from.getAll())])
        const records = keys.map((key, index) => {
          const record: StoredRecord = {}
          if (from.keyPath === null) { const kept = store(key); if ('plain' in kept) record.key = kept.plain; else record.keyEncoded = kept.tagged }
          const kept = store(values[index])
          if ('plain' in kept) record.value = kept.plain
          else record.valueEncoded = kept.tagged
          return record
        })
        const indexes = [...from.indexNames].map((name) => { const index = from.index(name); return { name, ...pathOf(index), multiEntry: index.multiEntry, unique: index.unique } })
        return { name, records, indexes, autoIncrement: from.autoIncrement, ...pathOf(from) }
      })),
    }
  } finally { database.close() }
}
async function writeDatabase({ name, version, stores }: StoredDatabase) {
  const opening = indexedDB.open(name, version)
  opening.onupgradeneeded = () => {
    for (const { name, autoIncrement, keyPath, keyPathArray, indexes } of stores) {
      const made = opening.result.createObjectStore(name, { autoIncrement, keyPath: keyPathArray ?? keyPath })
      for (const index of indexes) made.createIndex(index.name, index.keyPathArray ?? index.keyPath!, { unique: index.unique, multiEntry: index.multiEntry })
    }
  }
  const database = await answer(opening)
  try {
    if (!stores.length) return
    const work = database.transaction(stores.map(({ name }) => name), 'readwrite')
    const done = new Promise<void>((resolve, reject) => { work.oncomplete = () => resolve(); work.onerror = work.onabort = () => reject(work.error) })
    for (const { name, keyPath, keyPathArray, records } of stores) {
      const into = work.objectStore(name)
      for (const { key, keyEncoded, value, valueEncoded } of records) {
        const thing = valueEncoded === undefined ? value : revive(valueEncoded)
        if (keyPath === undefined && keyPathArray === undefined) into.put(thing, keyEncoded === undefined ? key : revive(keyEncoded))
        else into.put(thing)
      }
    }
    await done
  } finally { database.close() }
}
const drop = (name: string) => new Promise<void>((resolve, reject) => {
  const request = indexedDB.deleteDatabase(name)
  request.onsuccess = () => resolve()
  request.onerror = () => reject(request.error)
  request.onblocked = () => setTimeout(() => reject(new Error(`the database "${name}" is still open in a page, so it can't be replaced`)), 2000)
})

async function readFiles(folder: any, above = ''): Promise<StoredFile[]> {
  const out: StoredFile[] = []
  const entries: [string, any][] = []
  for await (const entry of folder.entries()) entries.push(entry)
  for (const [name, handle] of entries.sort(([a], [b]) => (a < b ? -1 : 1))) {
    const path = above + name
    if (handle.kind === 'directory') out.push({ path, type: 'directory' }, ...await readFiles(handle, `${path}/`))
    else out.push({ path, type: 'file', base64: toText(new Uint8Array(await (await handle.getFile()).arrayBuffer())) })
  }
  return out
}
async function writeFiles(root: any, files: StoredFile[]) {
  for (const file of files) {
    const parts = file.path.split('/')
    const name = parts.pop()!
    let folder = root
    for (const part of parts) folder = await folder.getDirectoryHandle(part, { create: true })
    if (file.type === 'directory') { await folder.getDirectoryHandle(name, { create: true }); continue }
    const writer = await (await folder.getFileHandle(name, { create: true })).createWritable()
    await writer.write(toBytes(file.base64))
    await writer.close()
  }
}

export async function collect(databases: boolean, files: boolean): Promise<Kept> {
  const kept: Kept = { localStorage: Object.keys(localStorage).map((name) => ({ name, value: localStorage.getItem(name)! })) }
  if (databases) kept.indexedDB = await Promise.all((await indexedDB.databases()).map(readDatabase)).catch((error) => { throw new Error(`IndexedDB of ${location.origin}: ${error.message}`) })
  if (files) kept.opfs = await readFiles(await (navigator.storage as any).getDirectory())
  return kept
}
const filesOf = () => (navigator.storage as any)?.getDirectory?.()
/** Gives a site that has kept nothing yet what it kept elsewhere. */
export async function fill({ localStorage: items = [], indexedDB: databases = [], opfs = [] }: Partial<Kept>) {
  for (const { name, value } of items) localStorage.setItem(name, value)
  await Promise.all(databases.map(writeDatabase))
  if (opfs.length) await writeFiles(await filesOf(), opfs)
}
/** Makes the site forget everything. Fails when that can't be done for certain. */
export async function forget() {
  // A worker of the site may answer for it at any time, also after it is told to go.
  if ((await navigator.serviceWorker?.getRegistrations())?.length) throw new Error('The site has a service worker')
  sessionStorage.clear()
  await Promise.all([restore(), (async () => { for (const name of await globalThis.caches?.keys() ?? []) await caches.delete(name) })()])
}
/** Leaves the site with this and nothing else. */
export async function restore(kept: Partial<Kept> = {}) {
  localStorage.clear()
  await Promise.all((await indexedDB.databases()).map(({ name }) => drop(name!)))
  const root = await filesOf()?.catch(() => undefined)
  if (root) for await (const [name] of root.entries()) await root.removeEntry(name, { recursive: true })
  await fill(kept)
}
