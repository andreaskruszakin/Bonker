// Compares Bonker's API with Playwright's own type files, so the list of what is missing is counted
// and never remembered. Writes the list people read (docs/PLAYWRIGHT.md) and the table Bonker reads
// (src/api/missing.json), which turns every gap into an error that names it.
//
//   node scripts/compare-playwright.mjs           writes both files
//   node scripts/compare-playwright.mjs --check   fails when either file no longer tells the truth
//   node scripts/compare-playwright.mjs --claims  prints the methods Bonker says it has, as JSON
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const fromTest = createRequire(realpathSync(join(root, 'node_modules/@playwright/test/package.json')))
const runnerFolder = dirname(fromTest.resolve('playwright/package.json'))
const coreFolder = dirname(createRequire(join(runnerFolder, 'package.json')).resolve('playwright-core/package.json'))
const files = { core: join(coreFolder, 'types/types.d.ts'), test: join(runnerFolder, 'types/test.d.ts'), index: join(root, 'src/index.ts'), parts: join(root, 'src/runner/fixtures.ts'), context: join(root, 'src/api/context.ts'), page: join(root, 'src/api/page.ts'), config: join(root, 'src/runner/config.ts'), info: join(root, 'src/runner/info.ts'), expect: join(root, 'src/runner/expect.ts'), network: join(root, 'src/api/network.ts'), input: join(root, 'src/api/input.ts'), clock: join(root, 'src/api/clock.ts'), video: join(root, 'src/api/video.ts') }
const { version } = JSON.parse(readFileSync(join(coreFolder, 'package.json'), 'utf8'))

const { config } = ts.readConfigFile(join(root, 'tsconfig.json'), ts.sys.readFile)
const { options } = ts.parseJsonConfigFileContent(config, ts.sys, root)
const program = ts.createProgram(Object.values(files), { ...options, noEmit: true })
const checker = program.getTypeChecker()
const named = (file, name) => {
  const source = program.getSourceFile(file)
  const symbol = checker.getExportsOfModule(checker.getSymbolAtLocation(source)).find((entry) => entry.name === name) ?? source.locals?.get(name)
  if (!symbol) return undefined
  const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
  return target.flags & (ts.SymbolFlags.Class | ts.SymbolFlags.Interface | ts.SymbolFlags.TypeAlias) ? checker.getDeclaredTypeOfSymbol(target) : checker.getTypeOfSymbolAtLocation(target, source)
}
const hidden = (symbol) => symbol.name.startsWith('_') || symbol.name.startsWith('#') || (symbol.declarations ?? []).some((entry) => ts.getCombinedModifierFlags(entry) & (ts.ModifierFlags.Private | ts.ModifierFlags.Protected))
const members = (type) => new Map(checker.getPropertiesOfType(type).filter((symbol) => !hidden(symbol)).map((symbol) => [symbol.name, symbol]))

/** The names inside an options object. Undefined when the parameter takes no such object, 'any' when it is not typed. */
function optionNames(type) {
  type = checker.getNonNullableType(type)
  if (type.flags & ts.TypeFlags.Any) return 'any'
  const names = new Set()
  for (const part of type.isUnion() ? type.types : [type]) {
    if (!(part.flags & ts.TypeFlags.Object) && !part.isIntersection()) continue
    if (part.getCallSignatures().length || checker.isArrayType(part) || checker.isTupleType(part)) continue
    // A locator, a function or a date is a value, not a bag of options.
    if (part.symbol && part.symbol.flags & (ts.SymbolFlags.Interface | ts.SymbolFlags.Class) && !/Options/.test(part.symbol.name)) continue
    for (const symbol of checker.getPropertiesOfType(part)) names.add(symbol.name)
  }
  return names.size ? names : undefined
}
/** By place, what an options object there may hold, over every signature. */
function parameters(symbol) {
  const type = checker.getNonNullableType(checker.getTypeOfSymbol(symbol))
  const places = []
  for (const signature of type.getCallSignatures()) for (const [index, parameter] of signature.getParameters().entries()) {
    const names = optionNames(checker.getTypeOfSymbol(parameter))
    const place = (places[index] ??= { names: undefined })
    if (names === 'any') place.names ??= 'any'
    else if (names) place.names = new Set([...(place.names instanceof Set ? place.names : []), ...names])
  }
  return places
}

// Playwright's name, where its type lives, and what answers to it in Bonker.
const pairs = [
  ['Page', 'core', 'index', 'Page'], ['Frame', 'core', 'index', 'Frame'], ['Locator', 'core', 'index', 'Locator'], ['FrameLocator', 'core', 'index', 'FrameLocator'],
  ['ElementHandle', 'core', 'index', 'ElementHandle'], ['JSHandle', 'core', 'index', 'JSHandle'], ['BrowserContext', 'core', 'index', 'BrowserContext'], ['Browser', 'core', 'index', 'Browser'], ['BrowserType', 'core', 'index', 'BrowserType'],
  ['Request', 'core', 'index', 'Request'], ['Response', 'core', 'index', 'Response'], ['Route', 'core', 'index', 'Route'], ['WebSocket', 'core', 'index', 'WebSocket'], ['WebSocketRoute', 'core', 'index', 'WebSocketRoute'],
  ['APIRequest', 'core', 'index', 'request'], ['APIRequestContext', 'core', 'index', 'APIRequestContext'], ['APIResponse', 'core', 'index', 'APIResponse'], ['Keyboard', 'core', 'input', 'Keyboard'], ['Mouse', 'core', 'input', 'Mouse'], ['Touchscreen', 'core', 'input', 'Touchscreen'],
  ['Clock', 'core', 'clock', 'Clock'], ['ConsoleMessage', 'core', 'index', 'ConsoleMessage'], ['Dialog', 'core', 'index', 'Dialog'], ['Download', 'core', 'index', 'Download'], ['FileChooser', 'core', 'index', 'FileChooser'], ['Video', 'core', 'video', 'Video'],
  ['Worker', 'core', 'index', 'Worker'], ['CDPSession', 'core', 'index', 'CDPSession'], ['Tracing', 'core', 'context', 'BrowserContext.tracing'], ['Selectors', 'core', 'index', 'selectors'], ['Coverage', 'core', 'index', 'Coverage'], ['WebError', 'core', 'index', 'WebError'],
  ['Screencast', 'core', 'index', 'Screencast'], ['WebStorage', 'core', 'index', 'WebStorage'], ['Credentials', 'core', 'index', 'Credentials'], ['Debugger', 'core', 'index', 'Debugger'], ['BrowserServer', 'core', 'index', 'BrowserServer'],
  ['TestInfo', 'test', 'info', 'TestInfoImpl'], ['TestStepInfo', 'test', 'index', 'TestStepInfo'], ['TestType', 'test', 'index', 'test'], ['Expect', 'test', 'expect', 'Expect'],
  ['LocatorAssertions', 'test', 'expect', 'LocatorAssertions'], ['PageAssertions', 'test', 'expect', 'PageAssertions'], ['GenericAssertions', 'test', 'expect', 'GenericAssertions'], ['AsymmetricMatchers', 'test', 'expect', 'Expect'],
  ['TestConfig', 'test', 'config', 'Config'], ['TestProject', 'test', 'config', 'ProjectConfig'], ['TestConfigWebServer', 'test', 'config', 'WebServer'],
  ['PlaywrightTestOptions', 'test', 'index', 'Fixtures'], ['PlaywrightWorkerOptions', 'test', 'index', 'Fixtures'], ['PlaywrightTestArgs', 'test', 'index', 'Fixtures'], ['PlaywrightWorkerArgs', 'test', 'index', 'Fixtures'],
]
const missing = {}
/** The methods Bonker says it has, by class, for a test that looks for them on the running thing. */
const claims = {}
const untyped = []
let methods = 0
let given = 0
let optionCount = 0
let optionGiven = 0
for (const [name, theirs, ours, path] of pairs) {
  const wanted = named(files[theirs], name)
  if (!wanted) throw new Error(`Playwright ${version} has no ${name}`)
  let own = named(files[ours], path.split('.')[0])
  for (const step of path.split('.').slice(1)) own = own && checker.getTypeOfSymbol(checker.getPropertyOfType(own, step))
  const has = own ? members(own) : new Map()
  const entry = { members: [], properties: [], options: {} }
  for (const [member, symbol] of members(wanted)) {
    methods++
    const mine = has.get(member)
    if (!mine) { (checker.getNonNullableType(checker.getTypeOfSymbol(symbol)).getCallSignatures().length ? entry.members : entry.properties).push(member); continue }
    given++
    if (checker.getNonNullableType(checker.getTypeOfSymbol(symbol)).getCallSignatures().length) (claims[name] ??= []).push(member)
    const places = parameters(mine)
    for (const [index, place] of parameters(symbol).entries()) {
      if (!(place?.names instanceof Set)) continue
      const known = places[index]?.names
      optionCount += place.names.size
      if (known === 'any') { untyped.push(`${name}.${member}`); continue }
      const lacking = [...place.names].filter((option) => !known?.has(option))
      optionGiven += place.names.size - lacking.length
      if (lacking.length) (entry.options[member] ??= {})[index] = lacking.sort()
    }
  }
  entry.members.sort()
  entry.properties.sort()
  if (entry.members.length || entry.properties.length || Object.keys(entry.options).length) missing[name] = { ...(!own && { whole: true }), ...entry }
}

const lines = [
  '# What Bonker has of Playwright', '',
  `Written by \`node scripts/compare-playwright.mjs\`, which reads the type files of Playwright ${version}. Don't edit it by hand: a test fails when it stops being true.`, '',
  `Bonker has ${given} of ${methods} methods and properties, and ${optionGiven} of the ${optionCount} options those methods take. Everything below is missing. Using it throws an error that names it.`, '',
]
for (const [name, entry] of Object.entries(missing)) {
  lines.push(`## ${name}`, '')
  if (entry.whole) lines.push('None of it.', '')
  else {
    const gone = [...entry.members, ...entry.properties].sort()
    if (gone.length) lines.push(`Missing: ${gone.map((member) => `\`${member}\``).join(', ')}.`, '')
    for (const [member, places] of Object.entries(entry.options)) lines.push(`- \`${member}\` without ${[...new Set(Object.values(places).flat())].map((option) => `\`${option}\``).join(', ')}`)
    if (Object.keys(entry.options).length) lines.push('')
  }
}
const outputs = [[join(root, 'docs/PLAYWRIGHT.md'), `${lines.join('\n').trimEnd()}\n`], [join(root, 'src/api/missing.json'), `${JSON.stringify(missing, null, 1)}\n`]]
if (untyped.length) process.stderr.write(`Options typed as any, so nobody can say what they take: ${[...new Set(untyped)].join(', ')}\n`)
if (process.argv.includes('--claims')) {
  process.stdout.write(JSON.stringify(claims))
  process.exit()
}
if (process.argv.includes('--check')) {
  const stale = outputs.filter(([file, text]) => { try { return readFileSync(file, 'utf8') !== text } catch { return true } })
  for (const [file] of stale) process.stderr.write(`${relative(root, file)} no longer matches the code. Run: node scripts/compare-playwright.mjs, and read the difference.\n`)
  process.exitCode = stale.length || untyped.length ? 1 : 0
} else for (const [file, text] of outputs) writeFileSync(file, text)
process.stdout.write(`${given}/${methods} methods, ${optionGiven}/${optionCount} options\n`)
