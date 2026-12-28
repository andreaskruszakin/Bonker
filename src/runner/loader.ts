// Lets Node read a project's test files the way Playwright does: TypeScript, extensionless imports,
// tsconfig paths, JSON, and `@playwright/test` answered by Bonker.
import * as module from 'node:module'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ours = new Set(['@playwright/test', 'playwright/test', 'playwright', 'playwright-core', 'bonker', 'bonker/test', 'bonker-browser', 'bonker-browser/test'])
// A script outside a project often names Playwright by where it is installed.
const byPath = /[\\/]node_modules[\\/](?:@playwright[\\/]test|playwright|playwright-core)(?:[\\/](?:(?:index|test)(?:\.m?js)?)?)?(?:\?.*)?$/
const extensions = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.cjs', '.cts', '.json']
const swaps: Record<string, string[]> = { '.js': ['.ts', '.tsx', '.jsx'], '.mjs': ['.mts'], '.cjs': ['.cts'], '.jsx': ['.tsx'] }
const isFile = (path: string) => { try { return statSync(path).isFile() } catch { return false } }

/** The file an import without an extension means. */
function complete(path: string): string | undefined {
  if (isFile(path)) return path
  const extension = extname(path)
  for (const other of swaps[extension] ?? []) { const swapped = path.slice(0, -extension.length) + other; if (isFile(swapped)) return swapped }
  for (const other of extensions) if (isFile(path + other)) return path + other
  for (const other of extensions) { const index = join(path, `index${other}`); if (isFile(index)) return index }
}

type Paths = { base: string; rules: [string, string[]][] }
const projects = new Map<string, Paths | undefined>()
const relaxed = (text: string) => JSON.parse(text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, string) => string ?? '').replace(/("(?:\\.|[^"\\])*")|,(\s*[}\]])/g, (_, string, tail) => string ?? tail))
function readPaths(file: string, depth = 0): Paths | undefined {
  try {
    const raw = relaxed(readFileSync(file, 'utf8'))
    const options = raw.compilerOptions ?? {}
    if (options.paths) return { base: resolve(dirname(file), options.baseUrl ?? '.'), rules: Object.entries(options.paths as Record<string, string[]>) }
    for (const parent of [raw.extends ?? []].flat()) if (parent.startsWith('.') && depth < 5) { const found = readPaths(complete(resolve(dirname(file), parent)) ?? resolve(dirname(file), parent), depth + 1); if (found) return found }
    for (const reference of raw.references ?? []) if (depth < 2) { let path = resolve(dirname(file), reference.path); if (!path.endsWith('.json')) path = join(path, 'tsconfig.json'); const found = readPaths(path, depth + 1); if (found) return found }
  } catch { /* a tsconfig that can't be read has no paths */ }
}
let only: { paths: Paths | undefined } | undefined
/** Reads import paths from this one file for everything, instead of the nearest tsconfig.json to each file. */
export function useTsconfig(file: string) {
  if (!existsSync(file)) throw new Error(`${file} does not exist. The tsconfig setting names it`)
  only = { paths: readPaths(file) }
}
function pathsFor(folder: string): Paths | undefined {
  if (only) return only.paths
  if (projects.has(folder)) return projects.get(folder)
  const file = [join(folder, 'tsconfig.json'), join(folder, 'jsconfig.json')].find((path) => existsSync(path))
  const found = file ? readPaths(file) : dirname(folder) === folder ? undefined : pathsFor(dirname(folder))
  projects.set(folder, found)
  return found
}
function mapped(specifier: string, from: string): string | undefined {
  const paths = pathsFor(dirname(from))
  if (!paths) return
  for (const [pattern, targets] of paths.rules) {
    const [head, tail] = pattern.split('*') as [string, string | undefined]
    if (tail === undefined ? specifier !== pattern : !(specifier.startsWith(head) && specifier.endsWith(tail))) continue
    const middle = tail === undefined ? '' : specifier.slice(head.length, specifier.length - tail.length)
    for (const target of targets) { const found = complete(resolve(paths.base, target.replace('*', middle))); if (found) return found }
  }
}

// Strings are read first, or the glob in route('**/api/**') would open a comment.
const withoutComments = (code: string) => code.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (text, string) => string ?? text.replace(/[^\n]/g, ' '))
/** Drops imports that only name types. Stripping leaves them behind and Node then looks for them. */
function dropTypeImports(code: string): string {
  if (!/^\s*import\b/m.test(code)) return code
  const statement = /^([ \t]*import\s+)(?:([\w$]+)\s*(,\s*)?)?(?:\{([^}]*)\})?(\s*from\s*(?:"[^"\n]+"|'[^'\n]+'))/gm
  const plain = withoutComments(code).replace(statement, (text) => text.replace(/[^\n]/g, ' '))
  const used = (name: string) => new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}(?![\\w$])`).test(plain) || new RegExp(`\\.\\.\\.${name.replace(/\$/g, '\\$')}(?![\\w$])`).test(plain)
  return code.replace(statement, (text, head: string, main: string | undefined, comma: string | undefined, names: string | undefined, tail: string) => {
    const kept = (names ?? '').split(',').filter((entry) => { const local = entry.trim().split(/\s+as\s+/).at(-1)!; return local && used(local) })
    const keepMain = main && used(main)
    if (main && !keepMain && !kept.length && names === undefined) return text.replace(/[^\n]/g, ' ')
    if (names !== undefined && !kept.length && !keepMain) return names.trim() || main ? text.replace(/[^\n]/g, ' ') : text
    if (names === undefined) return text
    const lines = '\n'.repeat((text.match(/\n/g) ?? []).length)
    return `${head}${keepMain ? main + (kept.length ? comma ?? ', ' : '') : ''}${kept.length ? `{${kept.map((entry) => entry.trim()).join(', ')}}` : ''}${tail.trimEnd().replace(/\n/g, ' ')}${lines}`
  })
}
type Transform = { transformSync: (code: string, options: object) => { code: string } }
let esbuild: Transform | undefined
function transform(code: string, file: string, loader: string): string {
  if (!esbuild) {
    for (const from of [file, import.meta.url.startsWith('file:') ? fileURLToPath(import.meta.url) : file]) {
      const find = module.createRequire(from)
      for (const path of [['esbuild'], ['vite', 'esbuild'], ['tsx', 'esbuild']]) {
        try { let next = find; for (const step of path.slice(0, -1)) next = module.createRequire(next.resolve(step)); esbuild = next(path.at(-1)!) as Transform; break } catch { /* try the next place */ }
      }
      if (esbuild) break
    }
  }
  if (!esbuild) throw new Error(`${file} needs esbuild to run (JSX, or TypeScript that has to be compiled). Install it in this project: pnpm add -D esbuild`)
  return esbuild.transformSync(code, { loader, format: 'esm', target: 'node22', sourcemap: 'inline', sourcefile: file, jsx: 'automatic', keepNames: false }).code
}
function compile(code: string, file: string): string {
  const extension = extname(file)
  if (extension === '.tsx' || extension === '.jsx') return transform(code, file, extension.slice(1))
  if (extension !== '.ts' && extension !== '.mts' && extension !== '.cts') return code
  try { return dropTypeImports(module.stripTypeScriptTypes(code)) } catch { return transform(code, file, 'ts') }
}
const looksCommon = (code: string) => /\b(module\.exports|exports\.[\w$]+\s*=)/.test(code) && !/^\s*(import\s|import\{|export\s)/m.test(code)

/** What each file of the project imports, as far as it has been read. Packages are left out. */
export const imports = new Map<string, Set<string>>()
function follow(from: string | undefined, url: string) {
  if (!from || !url.startsWith('file:') || url.includes('/node_modules/')) return
  const known = imports.get(from)
  const file = fileURLToPath(url.replace(/\?.*$/, ''))
  if (known) known.add(file); else imports.set(from, new Set([file]))
}

let installed = false
/** `entry` is the file that stands in for `@playwright/test`. */
export function installLoader(entry: string) {
  if (installed) return
  installed = true
  if (typeof module.registerHooks !== 'function') throw new Error(`Bonker needs Node 22.15 or newer to read test files. This is ${process.version}.`)
  const warn = process.emitWarning
  process.emitWarning = ((warning: any, ...rest: any[]) => { if (String(warning?.message ?? warning).includes('stripTypeScriptTypes') || rest[0] === 'ExperimentalWarning' || rest[0]?.type === 'ExperimentalWarning') return; warn.call(process, warning, ...rest) }) as typeof process.emitWarning
  try { module.enableCompileCache?.() } catch { /* only a speed-up */ }
  module.registerHooks({
    resolve(specifier, context, next) {
      if (ours.has(specifier) || byPath.test(specifier)) return { url: entry, shortCircuit: true }
      const from = context.parentURL?.startsWith('file:') ? fileURLToPath(context.parentURL.replace(/\?.*$/, '')) : undefined
      if (from && !context.parentURL!.includes('/node_modules/')) {
        const relative = specifier.startsWith('./') || specifier.startsWith('../') || specifier === '.' || specifier === '..'
        const [path, query] = specifier.split('?') as [string, string | undefined]
        const found = relative ? complete(resolve(dirname(from), path)) : isAbsolute(path) ? complete(path) : specifier.startsWith('file:') || specifier.startsWith('node:') ? undefined : mapped(path, from)
        if (found) { const { href } = pathToFileURL(found); follow(from, href); return { url: href + (query ? `?${query}` : ''), shortCircuit: true } }
        const result = next(specifier, context)
        follow(from, result.url)
        return result
      } else if (specifier.startsWith('file:')) { const [path, query] = specifier.split('?') as [string, string | undefined]; const found = complete(fileURLToPath(path)); if (found) return { url: pathToFileURL(found).href + (query ? `?${query}` : ''), shortCircuit: true } }
      return next(specifier, context)
    },
    load(url, context, next) {
      if (!url.startsWith('file:') || url.includes('/node_modules/')) return next(url, context)
      const [plain, query] = url.split('?') as [string, string | undefined]
      const file = fileURLToPath(plain)
      const extension = extname(file)
      if (extension === '.json' && (context.importAttributes as any)?.type !== 'json' && context.conditions?.includes('import')) return { format: 'module', source: `export default ${readFileSync(file, 'utf8')}`, shortCircuit: true }
      if (query === 'raw') return { format: 'module', source: `export default ${JSON.stringify(readFileSync(file, 'utf8'))}`, shortCircuit: true }
      if (['.css', '.scss', '.svg', '.png', '.jpg', '.webp', '.woff', '.woff2'].includes(extension)) return { format: 'module', source: `export default ${JSON.stringify(file)}`, shortCircuit: true }
      if (!['.ts', '.tsx', '.mts', '.cts', '.jsx', '.js', '.mjs'].includes(extension)) return next(url, context)
      if ((extension === '.js' || extension === '.mjs') && !/__dirname|__filename|\brequire\(/.test(readFileSync(file, 'utf8'))) return next(url, context)
      const code = compile(readFileSync(file, 'utf8'), file)
      if (looksCommon(code) || extension === '.cts' || context.conditions?.includes('require') && !/^\s*(import|export)\b/m.test(code)) return { format: 'commonjs', source: code, shortCircuit: true }
      // Files written for CommonJS keep the names it gave them.
      let head = ''
      if (/\b__dirname\b/.test(code) && !/(const|let|var)\s+__dirname\b/.test(code)) head += 'const __dirname = import.meta.dirname;'
      if (/\b__filename\b/.test(code) && !/(const|let|var)\s+__filename\b/.test(code)) head += 'const __filename = import.meta.filename;'
      if (/(?<![\w$.])require(\(|\.resolve)/.test(code) && !/(const|let|var)\s+require\b|createRequire\(import\.meta\.url\)/.test(code)) head += 'const require = process.getBuiltinModule("node:module").createRequire(import.meta.url);'
      return { format: 'module', source: head + code, shortCircuit: true }
    },
  })
}
