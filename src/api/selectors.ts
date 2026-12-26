import { readFile } from 'node:fs/promises'
import { registerEngine, setTestIdAttribute } from './locator.ts'
import { gapsOf, refuse } from './refuse.ts'

type Script = Function | string | { path?: string; content?: string }

/** Ways to find elements that a test adds to the built-in ones. They belong to the whole process. */
export class Selectors {
  /** `script` builds an object with `query` and `queryAll`. Register it before the page opens; `name=body` then calls it. */
  async register(name: string, script: Script, options?: { contentScript?: boolean }) {
    refuse('selectors.register', gapsOf('Selectors', 'register'), [name, script, options])
    if (typeof script === 'function') return registerEngine(name, `(${script})()`)
    const text = typeof script === 'string' ? script : script.content ?? (script.path !== undefined ? await readFile(script.path, 'utf8') : undefined)
    if (text === undefined) throw new Error('Either path or content property must be present')
    registerEngine(name, `(0, eval)(${JSON.stringify(text)})`)
  }
  setTestIdAttribute(name: string) { setTestIdAttribute(name) }
}
export const selectors = new Selectors()
