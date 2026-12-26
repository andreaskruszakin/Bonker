// Which source files each test loaded, so a change to the app can pick its tests. A dev server that sends
// every file on its own, as Vite does, puts the file's name in the address a page asks for.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/** Tests by `project:id`. Most tests of a page load the same files, so a set is written once. */
type Saved = { files: string[]; sets: number[][]; tests: Record<string, number> }

const local = /^https?:\/\/(?:localhost|127\.\d+\.\d+\.\d+|\[::1\]|[\w-]+\.localhost)(?::\d+)?(\/[^?#]*)/
const paths = new Map<string, string | undefined>()
function pathOf(url: string): string | undefined {
  if (paths.has(url)) return paths.get(url)
  let path = local.exec(url)?.[1]
  try { path = path && decodeURI(path) } catch { path = undefined }
  paths.set(url, path)
  return path
}
/** The files behind the addresses pages asked for, as the server names them: `/src/cart.tsx`, or a full path for one outside its folder. */
export function sourcePaths(asked: Iterable<string>[]): string[] {
  const found = new Set<string>()
  for (const some of asked) for (const url of some) { const path = pathOf(url); if (path) found.add(path) }
  // A server can put the whole app under a folder. Its own client gives that away.
  const client = '/@vite/client'
  const bases = [...found].filter((path) => path.endsWith(client) && path !== client).map((path) => path.slice(0, -client.length))
  const files = new Set<string>()
  for (let path of found) {
    const base = bases.find((prefix) => path.startsWith(`${prefix}/`))
    if (base) path = path.slice(base.length)
    if (path.startsWith('/@fs/')) path = path.slice(4).replace(/^\/(?=[a-z]:)/i, '')
    if (path.startsWith('/@') || path.includes('/node_modules/') || !/\.\w+$/.test(path)) continue
    files.add(path)
  }
  return [...files]
}

export const loadsFile = '.loaded.json'
const read = (folder: string): Saved | undefined => { try { return JSON.parse(readFileSync(join(folder, loadsFile), 'utf8')) } catch { return undefined } }

/** What the last run of each test loaded, asked the other way round: which of these changed files did it load? */
export function readLoads(folder: string, changed: Set<string>) {
  const saved = read(folder)
  if (!saved) return undefined
  const slashed = [...changed].map((path) => ({ path, name: path.replaceAll('\\', '/') }))
  const hits = saved.files.map((file) => slashed.filter(({ name }) => name.endsWith(file)).map(({ path }) => path))
  const perSet = saved.sets.map((set) => [...new Set(set.flatMap((index) => hits[index]!))])
  return (test: string): string[] | undefined => { const set = saved.tests[test]; return set === undefined ? undefined : perSet[set] }
}

/** Keeps what this run saw. A test that failed stopped early, so what it loaded before still counts. */
export function saveLoads(folder: string, seen: Map<string, { loaded: string[]; whole: boolean }>) {
  if (![...seen.values()].some(({ loaded }) => loaded.length)) return
  const before = read(folder)
  const files = new Map<string, number>()
  const sets = new Map<string, number>()
  const out: Saved = { files: [], sets: [], tests: {} }
  const indexOf = (file: string) => { let at = files.get(file); if (at === undefined) { files.set(file, at = out.files.length); out.files.push(file) } return at }
  const add = (test: string, loaded: string[]) => {
    const set = loaded.map(indexOf).sort((a, b) => a - b)
    const key = set.join()
    let at = sets.get(key)
    if (at === undefined) { sets.set(key, at = out.sets.length); out.sets.push(set) }
    out.tests[test] = at
  }
  const old = before?.sets.map((set) => set.map((index) => before.files[index]!))
  for (const [test, set] of Object.entries(before?.tests ?? {})) if (!seen.has(test)) add(test, old![set]!)
  for (const [test, { loaded, whole }] of seen) add(test, whole || !before || !(test in before.tests) ? loaded : [...new Set([...loaded, ...old![before.tests[test]!]!])])
  try { mkdirSync(dirname(join(folder, loadsFile)), { recursive: true }); writeFileSync(join(folder, loadsFile), JSON.stringify(out)) } catch { /* the next run just knows less */ }
}
