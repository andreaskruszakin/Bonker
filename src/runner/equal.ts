// Deep equality and readable diffs for assertions.
import { inspect } from 'node:util'

export class Asymmetric { constructor(readonly matches: (value: unknown) => boolean, readonly label: string) {} [inspect.custom]() { return this.label } toString() { return this.label } }

const kind = (value: unknown) => Object.prototype.toString.call(value)
export function equals(a: any, b: any, strict = false, subset = false, seen = new Map<object, object>()): boolean {
  if (b instanceof Asymmetric) return b.matches(a)
  if (a instanceof Asymmetric) return a.matches(b)
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (kind(a) !== kind(b)) return false
  if (seen.get(a) === b) return true
  seen.set(a, b)
  if (a instanceof Date) return Object.is(a.getTime(), b.getTime())
  if (a instanceof RegExp) return a.source === b.source && a.flags === b.flags
  if (a instanceof Error) return a.message === b.message && a.name === b.name
  if (a instanceof Boolean || a instanceof Number || a instanceof String) return Object.is(a.valueOf(), b.valueOf())
  if (strict && a.constructor !== b.constructor && Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false
  if (a instanceof URL) return a.href === b.href
  if (ArrayBuffer.isView(a) || a instanceof ArrayBuffer) return Buffer.compare(Buffer.from(a as any), Buffer.from(b)) === 0
  if (a instanceof Set) { if (a.size !== b.size) return false; for (const item of a) if (!b.has(item) && ![...b].some((other) => equals(item, other, strict, false, new Map(seen)))) return false; return true }
  if (a instanceof Map) { if (a.size !== b.size) return false; for (const [key, value] of a) { if (b.has(key) ? !equals(value, b.get(key), strict, false, seen) : ![...b].some(([k, v]) => equals(key, k, strict) && equals(value, v, strict))) return false } return true }
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false
    return a.every((item, index) => (strict && index in a !== index in b ? false : equals(item, b[index], strict, subset, seen)))
  }
  const keys = (value: object) => [...Object.keys(value), ...Object.getOwnPropertySymbols(value).filter((symbol) => Object.prototype.propertyIsEnumerable.call(value, symbol))].filter((key) => strict || (value as any)[key] !== undefined)
  const left = keys(a)
  const right = keys(b)
  if (!subset && left.length !== right.length) return false
  return right.every((key) => (key in a || (!strict && b[key] === undefined)) && equals(a[key], b[key], strict, subset, seen)) && (subset || left.every((key) => key in b || a[key] === undefined))
}

const pretty = (value: unknown) => (typeof value === 'string' ? value : inspect(value, { depth: 12, sorted: true, compact: false, maxArrayLength: 500, maxStringLength: 5000, breakLength: 80 }))
/** A value on one line where it fits. A text keeps its line breaks, so it reads the way it was printed. */
export const show = (value: unknown) => (typeof value === 'string'
  ? `"${value.length > 2000 ? `${value.slice(0, 2000)}... ${value.length - 2000} more characters` : value.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`
  : inspect(value, { depth: 6, breakLength: 100, compact: 3, maxStringLength: 2000, maxArrayLength: 100 }))

/** Line by line difference, or undefined when one line of each says it all. */
export function diff(expected: unknown, received: unknown): string | undefined {
  const left = pretty(expected).split('\n')
  const right = pretty(received).split('\n')
  if (left.length < 2 && right.length < 2) return
  if (left.length * right.length > 4e6) return
  const table = Array.from({ length: left.length + 1 }, () => new Uint32Array(right.length + 1))
  for (let i = left.length - 1; i >= 0; i--) for (let j = right.length - 1; j >= 0; j--) table[i]![j] = left[i] === right[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
  const lines: string[] = []
  let i = 0
  let j = 0
  while (i < left.length || j < right.length) {
    if (i < left.length && j < right.length && left[i] === right[j]) { lines.push(`  ${left[i++]}`); j++ } else if (j >= right.length || (i < left.length && table[i + 1]![j]! >= table[i]![j + 1]!)) lines.push(`- ${left[i++]}`)
    else lines.push(`+ ${right[j++]}`)
  }
  // Long equal stretches say nothing, so only their edges stay.
  const near = lines.map((_, index) => lines.slice(Math.max(0, index - 3), index + 4).some((line) => !line.startsWith('  ')))
  const kept: string[] = []
  lines.forEach((line, index) => { if (near[index]) kept.push(line); else if (kept.at(-1) !== '  …') kept.push('  …') })
  return `- Expected\n+ Received\n\n${kept.join('\n')}`
}
