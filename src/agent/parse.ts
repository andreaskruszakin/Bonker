// What an agent typed, taken apart. Every command loads this file, so it imports nothing.
export type Flags = Record<string, string | true>
export type Call = { name: string; args: string[]; flags: Flags; cwd: string }
export type Reply = { text: string; /** A picture that was saved, for clients that can show one. */ picture?: string }

/** Splits a line the way a shell does, quotes and backslashes included. */
export function words(line: string): string[] {
  const out: string[] = []
  let word: string | undefined
  let quote = ''
  for (let i = 0; i < line.length; i++) {
    const char = line[i]!
    if (quote) { if (char === quote) quote = ''; else if (char === '\\' && quote === '"' && /["\\]/.test(line[i + 1] ?? '')) word += line[++i]!; else word += char } else if (char === '"' || char === "'") { quote = char; word ??= '' } else if (char === '\\' && i + 1 < line.length) word = (word ?? '') + line[++i]!
    else if (/\s/.test(char)) { if (word !== undefined) out.push(word); word = undefined } else word = (word ?? '') + char
  }
  if (quote) throw new Error(`A quote is not closed in: ${line}`)
  if (word !== undefined) out.push(word)
  return out
}
const switches = new Set(['phone', 'dark', 'reduced-motion', 'headed', 'quiet', 'all', 'full', 'live', 'right', 'force', 'exact', 'hidden', 'gone', 'checked', 'focused', 'disabled', 'enabled', 'dismiss', 'lossless', 'both', 'help', 'version'])
const optional = new Set(['accept', 'json'])
export function parse(argv: string[]): { name: string; args: string[]; flags: Flags } {
  const args: string[] = []
  const flags: Flags = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!
    if (arg === '--') { args.push(...argv.slice(i + 1)); break }
    const match = /^--([\w-]+)(?:=([\s\S]*))?$/.exec(arg)
    if (!match) { args.push(arg); continue }
    const [, name, inline] = match
    if (inline !== undefined) flags[name!] = name === 'at' && typeof flags.at === 'string' ? `${flags.at}\n${inline}` : inline
    else if (switches.has(name!)) flags[name!] = true
    else if (argv[i + 1] === undefined || (optional.has(name!) && /^--/.test(argv[i + 1]!))) { if (!optional.has(name!)) throw new Error(`--${name} needs a value`); flags[name!] = true } else { const value = argv[++i]!; flags[name!] = name === 'at' && typeof flags.at === 'string' ? `${flags.at}\n${value}` : value }
  }
  return { name: args.shift() ?? '', args, flags }
}
/** Which browser a command asks for. Safari and Chrome are what people call two of them. */
export const engineOf = ({ browser }: Flags) => (browser === 'webkit' || browser === 'safari' ? 'webkit' : browser === 'firefox' ? 'firefox' : 'chromium')
