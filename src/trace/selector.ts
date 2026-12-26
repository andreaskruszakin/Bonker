// A locator written the way Playwright's viewer reads one, so its Call tab and its locator picker
// show the line from the test.
import type { Locator } from '../api/locator.ts'
import type { RoleQuery, Step, TextMatch } from '../page/select.ts'

const text = (match: TextMatch) => ('source' in match ? `/${match.source}/${match.flags}` : `${JSON.stringify(match.text)}${match.exact ? 's' : 'i'}`)
const quoted = (match: TextMatch) => ('source' in match ? text(match).replace(/>>/g, '\\>\\>') : `"${match.text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"${match.exact ? 's' : 'i'}`)
const role = (name: string, query: RoleQuery) => `internal:role=${name}${Object.entries(query).filter(([, value]) => value !== undefined).map(([key, value]) => `[${key === 'includeHidden' ? 'include-hidden' : key}=${typeof value === 'object' ? quoted(value) : value}]`).join('')}`
const nested = (steps: Step[]) => JSON.stringify(chain(steps))

function one(step: Step): string {
  if ('css' in step) return `css=${step.css}`
  if ('xpath' in step) return `xpath=${step.xpath}`
  if ('text' in step) return `internal:text=${text(step.text)}`
  if ('label' in step) return `internal:label=${text(step.label)}`
  if ('attribute' in step) return `internal:${['placeholder', 'alt', 'title'].includes(step.attribute) ? 'attr' : 'testid'}=[${step.attribute}=${quoted(step.value)}]`
  if ('role' in step) return role(step.role, step.query)
  if ('nth' in step) return `nth=${step.nth}`
  if ('hasText' in step) return `internal:has-text=${text(step.hasText)}`
  if ('hasNotText' in step) return `internal:has-not-text=${text(step.hasNotText)}`
  if ('has' in step) return `internal:has=${nested(step.has)}`
  if ('hasNot' in step) return `internal:has-not=${nested(step.hasNot)}`
  if ('visible' in step) return `visible=${step.visible}`
  if ('inside' in step) return `internal:chain=${nested(step.inside)}`
  if ('and' in step) return `internal:and=${nested(step.and)}`
  if ('or' in step) return `internal:or=${nested(step.or)}`
  return 'ref' in step ? `aria-ref=${step.ref}` : 'css=:scope'
}
const chain = (steps: Step[]) => steps.map(one).join(' >> ')
/** The description at the end holds the exact words from the test, which is what the list of actions shows. */
export const selectorOf = (locator: Locator) => `${[...locator._path, locator._steps].map(chain).join(' >> internal:control=enter-frame >> ')} >> internal:describe=${JSON.stringify(String(locator))}`
