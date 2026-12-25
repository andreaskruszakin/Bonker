import table from './missing.json'

/** What one of Playwright's types has that ours doesn't. `options` is by method, then by the place of the argument. */
export type Gap = { whole?: boolean; members: string[]; properties: string[]; options: Record<string, Record<string, string[]>> }

const isBag = (value: unknown): value is Record<string, unknown> => { if (value === null || typeof value !== 'object') return false; const proto = Object.getPrototypeOf(value); return proto === null || Object.getPrototypeOf(proto) === null }
/** Off, empty or absent asks for nothing, so there is nothing to refuse. */
const asks = (value: unknown) => value !== undefined && value !== null && value !== false && !(Array.isArray(value) && !value.length)

/** Throws when an argument holds an option Bonker would otherwise leave unread. */
export function refuse(call: string, places: Record<string, string[]> | undefined, args: readonly unknown[]) {
  for (const place in places) {
    const bag = args[Number(place)]
    if (!isBag(bag)) continue
    const unknown = places[place]!.filter((name) => asks(bag[name]))
    if (unknown.length) throw new Error(`${call}: Bonker does not have the option${unknown.length > 1 ? 's' : ''} ${unknown.map((name) => `"${name}"`).join(', ')} yet`)
  }
}
export const gapsOf = (type: string, member: string) => (table as Record<string, Gap | undefined>)[type]?.options[member]
