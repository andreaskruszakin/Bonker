// Stands between the tests and their tool in where.mjs, and notes how long each kind of step takes. All three tools
// have the same objects with the same names, so one stopwatch fits them all.
import { appendFileSync } from 'node:fs'
const real = await import(process.env.TOOL_PACKAGE)
export const defineConfig = real.defineConfig
const spent = { page: 0, open: 0, act: 0, check: 0 }
let tests = 0, ended = 0, inside = false, patched = false
/** Counts the outermost call only, because some of these call each other. */
const timed = (kind, run) => {
  if (inside) return run()
  inside = true
  const from = performance.now()
  const stop = () => { inside = false; spent[kind] += performance.now() - from }
  let answer
  try { answer = run() } catch (error) { stop(); throw error }
  if (!answer?.then) { stop(); return answer }
  return answer.finally(stop)
}
const patch = (object, names, kind) => {
  for (const name of names) {
    let owner = Object.getPrototypeOf(object)
    while (owner && !Object.hasOwn(owner, name)) owner = Object.getPrototypeOf(owner)
    const own = owner[name]
    owner[name] = function (...args) { return timed(kind, () => own.apply(this, args)) }
  }
}
export const test = real.test.extend({
  page: async ({ page }, use) => {
    if (!patched) {
      patched = true
      patch(page, ['goto'], 'open')
      patch(page.locator('body'), ['click', 'dblclick', 'fill', 'press', 'check', 'uncheck', 'hover', 'blur'], 'act')
    }
    // From the end of one test to the page of the next: closing the old one, and everything the runner does.
    if (ended) spent.page += performance.now() - ended
    tests++
    await use(page)
    ended = performance.now()
  },
})
const matchers = (all) => new Proxy(all, {
  get(target, name) {
    const own = Reflect.get(target, name)
    if (name === 'not') return matchers(own)
    return typeof own === 'function' ? (...args) => timed('check', () => own.apply(target, args)) : own
  },
})
export const expect = new Proxy(real.expect, { apply: (target, self, args) => matchers(Reflect.apply(target, self, args)) })
process.on('exit', () => {
  if (tests < 2) return
  const { page, ...rest } = spent
  appendFileSync(process.env.STOPWATCH, `${JSON.stringify({ tool: process.env.TOOL, tests, page: page / (tests - 1), ...Object.fromEntries(Object.entries(rest).map(([kind, ms]) => [kind, ms / tests])) })}\n`)
})
