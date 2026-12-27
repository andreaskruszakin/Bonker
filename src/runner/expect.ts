import { APIResponse } from '../api/network.ts'
import { Locator, overAndDone } from '../api/locator.ts'
import { Page } from '../api/page.ts'
import { deadline, isRegExp, sleep, urlMatches, resolveUrl } from '../api/util.ts'
import type { Expectation } from '../page/engine.ts'
import { Asymmetric, diff, equals, show } from './equal.ts'
import { matchAria, matchScreenshot, matchSnapshot } from './snapshots.ts'
import { state } from './state.ts'
import { gapsOf, refuse } from '../api/refuse.ts'
import type { ScreenshotOptions } from '../api/page.ts'

type Result = { pass: boolean; message: () => string }
type Config = { timeout?: number; soft?: boolean; message?: string }
type Meta = { isNot: boolean; name: string; config: Config }

export class ExpectError extends Error { matcherResult?: unknown }
const hint = (name: string, isNot: boolean, subject = 'received', argument = 'expected') => `expect(${subject})${isNot ? '.not' : ''}.${name}(${argument})`
const report = (title: string, expected: unknown, received: unknown, isNot: boolean, label = 'Expected') => {
  const lines = isNot ? undefined : diff(expected, received)
  return `${title}\n\n${lines ?? `${label}: ${isNot ? 'not ' : ''}${show(expected)}\nReceived: ${show(received)}`}`
}

// ---- values

type Plain = (this: Meta, received: any, ...args: any[]) => Result
const compare = (name: string, symbol: string, test: (a: any, b: any) => boolean): Plain => function (received, expected) {
  if (typeof received !== 'number' && typeof received !== 'bigint') return { pass: this.isNot, message: () => `${hint(name, this.isNot)}\n\nMatcher error: received value must be a number or bigint\n\nReceived: ${show(received)}` }
  return { pass: test(received, expected), message: () => `${hint(name, this.isNot)}\n\nExpected: ${this.isNot ? 'not ' : ''}${symbol} ${show(expected)}\nReceived: ${symbol.replace(/./g, ' ')} ${show(received)}` }
}
const simple = (name: string, test: (value: any) => boolean): Plain => function (received) { return { pass: test(received), message: () => `${hint(name, this.isNot, 'received', '')}\n\nReceived: ${show(received)}` } }
const plain: Record<string, Plain> = {
  toBe(received, expected) { return { pass: Object.is(received, expected), message: () => `${report(`${hint('toBe', this.isNot)} // Object.is equality`, expected, received, this.isNot)}${!this.isNot && equals(received, expected) ? '\n\nIf it should pass with deep equality, replace "toBe" with "toStrictEqual"' : ''}` } },
  toEqual(received, expected) { return { pass: equals(received, expected), message: () => report(`${hint('toEqual', this.isNot)} // deep equality`, expected, received, this.isNot) } },
  toStrictEqual(received, expected) { return { pass: equals(received, expected, true), message: () => report(`${hint('toStrictEqual', this.isNot)} // deep equality`, expected, received, this.isNot) } },
  toMatchObject(received, expected) { return { pass: equals(received, expected, false, true), message: () => report(hint('toMatchObject', this.isNot), expected, received, this.isNot) } },
  toBeGreaterThan: compare('toBeGreaterThan', '>', (a, b) => a > b), toBeGreaterThanOrEqual: compare('toBeGreaterThanOrEqual', '>=', (a, b) => a >= b),
  toBeLessThan: compare('toBeLessThan', '<', (a, b) => a < b), toBeLessThanOrEqual: compare('toBeLessThanOrEqual', '<=', (a, b) => a <= b),
  toBeTruthy: simple('toBeTruthy', Boolean), toBeFalsy: simple('toBeFalsy', (value) => !value), toBeNull: simple('toBeNull', (value) => value === null), toBeUndefined: simple('toBeUndefined', (value) => value === undefined),
  toBeDefined: simple('toBeDefined', (value) => value !== undefined), toBeNaN: simple('toBeNaN', Number.isNaN),
  toBeInstanceOf(received, expected) { return { pass: received instanceof expected, message: () => `${hint('toBeInstanceOf', this.isNot)}\n\nExpected constructor: ${expected?.name}\nReceived value: ${show(received)}` } },
  toBeCloseTo(received, expected, digits = 2) {
    const distance = Math.abs(expected - received)
    const pass = (received === Infinity && expected === Infinity) || (received === -Infinity && expected === -Infinity) || distance < 10 ** -digits / 2
    return { pass, message: () => `${hint('toBeCloseTo', this.isNot, 'received', 'expected, precision')}\n\nExpected: ${this.isNot ? 'not ' : ''}${show(expected)}\nReceived: ${show(received)}\n\nExpected precision:    ${digits}\nExpected difference: < ${10 ** -digits / 2}\nReceived difference:   ${distance}` }
  },
  toContain(received, expected) {
    const pass = typeof received === 'string' ? received.includes(String(expected)) : [...(received ?? [])].some((item) => Object.is(item, expected) || item === expected)
    return { pass, message: () => `${hint('toContain', this.isNot)} // indexOf\n\nExpected ${typeof received === 'string' ? 'substring' : 'value'}: ${this.isNot ? 'not ' : ''}${show(expected)}\nReceived ${typeof received === 'string' ? 'string' : 'array'}: ${show(received)}` }
  },
  toContainEqual(received, expected) { return { pass: [...(received ?? [])].some((item) => equals(item, expected)), message: () => `${hint('toContainEqual', this.isNot)} // deep equality\n\nExpected value: ${this.isNot ? 'not ' : ''}${show(expected)}\nReceived array: ${show(received)}` } },
  toHaveLength(received, expected) { return { pass: received?.length === expected, message: () => `${hint('toHaveLength', this.isNot)}\n\nExpected length: ${this.isNot ? 'not ' : ''}${expected}\nReceived length: ${received?.length}\nReceived ${Array.isArray(received) ? 'array' : typeof received}: ${show(received)}` } },
  toHaveProperty(received, path, ...rest) {
    const keys = Array.isArray(path) ? path : String(path).split(/[.[\]]+/).filter(Boolean)
    let value = received
    let found = true
    for (const key of keys) { if (value === null || value === undefined || !(key in Object(value))) { found = false; break } value = value[key] }
    return { pass: found && (!rest.length || equals(value, rest[0])), message: () => `${hint('toHaveProperty', this.isNot, 'received', 'path, value')}\n\nExpected path: ${this.isNot ? 'not ' : ''}${show(path)}${rest.length ? `\nExpected value: ${show(rest[0])}` : ''}\nReceived value: ${found ? show(value) : show(received)}` }
  },
  toMatch(received, expected) {
    if (typeof received !== 'string') return { pass: this.isNot, message: () => `${hint('toMatch', this.isNot)}\n\nMatcher error: received value must be a string\n\nReceived: ${show(received)}` }
    return { pass: typeof expected === 'string' ? received.includes(expected) : new RegExp(expected.source, expected.flags.replace(/[gy]/g, '')).test(received), message: () => `${hint('toMatch', this.isNot)}\n\nExpected ${typeof expected === 'string' ? 'substring' : 'pattern'}: ${this.isNot ? 'not ' : ''}${show(expected)}\nReceived string: ${show(received)}` }
  },
  toThrow(received, expected) {
    let thrown: any
    let threw = false
    if (typeof received === 'function') { try { received() } catch (error) { threw = true; thrown = error } } else { threw = true; thrown = received }
    const message = thrown?.message ?? String(thrown)
    const pass = threw && (expected === undefined || (typeof expected === 'string' ? message.includes(expected) : isRegExp(expected) ? expected.test(message) : typeof expected === 'function' ? thrown instanceof expected : expected instanceof Asymmetric ? expected.matches(thrown) : message === expected.message))
    return { pass, message: () => `${hint('toThrow', this.isNot)}\n\n${expected === undefined ? '' : `Expected: ${this.isNot ? 'not ' : ''}${show(typeof expected === 'function' ? expected.name : expected)}\n`}${threw ? `Received message: ${show(message)}` : 'Received function did not throw'}` }
  },
  toMatchSnapshot(received, ...args) { return matchSnapshot(received, args, this.isNot) },
}
plain.toThrowError = plain.toThrow!

// ---- pages and locators, which are given time to get there

const words: Record<string, string> = { visible: 'visible', hidden: 'hidden', attached: 'attached', detached: 'detached', enabled: 'enabled', disabled: 'disabled', editable: 'editable', readonly: 'readonly', checked: 'checked', unchecked: 'unchecked', indeterminate: 'indeterminate', focused: 'focused', empty: 'empty', inViewport: 'in viewport' }
const pattern = (value: unknown): any => (isRegExp(value) ? { source: value.source, flags: value.flags } : typeof value === 'string' ? value : Array.isArray(value) ? value.map(pattern) : String(value))
const timeoutOf = (meta: Meta, options?: { timeout?: number }) => options?.timeout ?? meta.config.timeout ?? state.expect.timeout

async function onLocator(meta: Meta, locator: Locator, name: string, query: Omit<Expectation, 'isNot' | 'timeout'>, options: { timeout?: number } | undefined, expected: unknown): Promise<Result> {
  if (!(locator instanceof Locator)) throw new Error(`${name} can be only used with Locator object`)
  const timeout = timeoutOf(meta, options)
  let answer: Awaited<ReturnType<Locator['_expect']>>
  try { answer = await locator._expect({ ...query, isNot: meta.isNot }, timeout) } catch (error) { if ((error as Error).message !== 'hung') throw error; answer = { failed: 'timeout', log: 'the page did not answer', spent: timeout } }
  if (answer.done) return { pass: !meta.isNot, message: () => '' }
  const last = answer.last
  const absent = !meta.isNot && (answer.failed === 'timeout' || answer.failed === 'idle') && !answer.log && (last?.missing || (last?.received === 0 && query.kind === 'count'))
  const near = absent && timeout >= 1000 ? await locator._nearest() : ''
  return {
    pass: meta.isNot,
    message: () => {
      const lines = [`expect(locator)${meta.isNot ? '.not' : ''}.${name}(${expected === undefined ? '' : 'expected'}) failed`, '', `Locator: ${locator}`]
      if (answer.failed === 'strict' || answer.failed === 'error') lines.push(`Expected: ${meta.isNot ? 'not ' : ''}${expected === undefined ? words[query.kind] ?? query.kind : show(expected)}`, '', `Error: ${String(answer.log).replace('%LOCATOR%', String(locator))}`)
      else {
        const received = last?.missing || !last ? '<element(s) not found>' : last.received
        const difference = !meta.isNot && expected !== undefined && !last?.missing && typeof expected === typeof received ? diff(expected, received) : undefined
        if (difference) lines.push(difference)
        else lines.push(`Expected: ${meta.isNot ? 'not ' : ''}${expected === undefined ? words[query.kind] ?? query.kind : show(expected)}`, `Received: ${typeof received === 'string' && (expected === undefined || last?.missing) ? received : show(received)}`)
        lines.push(`Timeout: ${timeout}ms`, '', 'Call log:', `  - Expect "${name}" with timeout ${timeout}ms`, `  - waiting for ${locator}`)
        if (answer.log) lines.push(...answer.log.split('\n').map((line) => `  - ${line}`))
        if (answer.failed === 'idle') lines.push(`  - cut short after ${Math.round(answer.spent)}ms. ${overAndDone}`)
        if (near) lines.push('', near)
      }
      return lines.join('\n')
    },
  }
}
type Web = (this: Meta, received: any, ...args: any[]) => Promise<Result>
const flag = (name: string, kind: string, opposite?: { option: string; kind: string }): Web => function (locator, options) {
  const flipped = opposite && options?.[opposite.option] === false
  return onLocator(this, locator, name, { kind: flipped ? opposite!.kind : kind }, options, undefined)
}
const web: Record<string, Web> = {
  toBeVisible: flag('toBeVisible', 'visible', { option: 'visible', kind: 'hidden' }), toBeHidden: flag('toBeHidden', 'hidden'), toBeAttached: flag('toBeAttached', 'attached', { option: 'attached', kind: 'detached' }), toBeEnabled: flag('toBeEnabled', 'enabled', { option: 'enabled', kind: 'disabled' }),
  toBeDisabled: flag('toBeDisabled', 'disabled'), toBeEditable: flag('toBeEditable', 'editable', { option: 'editable', kind: 'readonly' }), toBeFocused: flag('toBeFocused', 'focused'), toBeEmpty: flag('toBeEmpty', 'empty'),
  toBeChecked(locator, options) { return onLocator(this, locator, 'toBeChecked', { kind: options?.indeterminate ? 'indeterminate' : options?.checked === false ? 'unchecked' : 'checked' }, options, undefined) },
  toBeInViewport(locator, options) { return onLocator(this, locator, 'toBeInViewport', { kind: 'inViewport', ratio: options?.ratio }, options, undefined) },
  toHaveText(locator, expected, options) { return onLocator(this, locator, 'toHaveText', { kind: 'text', expected: pattern(expected), ignoreCase: options?.ignoreCase, useInnerText: options?.useInnerText }, options, expected) },
  toContainText(locator, expected, options) { return onLocator(this, locator, 'toContainText', { kind: 'containText', expected: pattern(expected), ignoreCase: options?.ignoreCase, useInnerText: options?.useInnerText }, options, expected) },
  toHaveCount(locator, expected, options) { return onLocator(this, locator, 'toHaveCount', { kind: 'count', expected }, options, expected) },
  toHaveAttribute(locator, attribute, expected, options) {
    const bare = expected === undefined || (typeof expected === 'object' && !isRegExp(expected))
    if (bare) options = expected
    return onLocator(this, locator, 'toHaveAttribute', { kind: 'attribute', attribute, expected: bare ? undefined : pattern(expected), ignoreCase: options?.ignoreCase }, options, bare ? `attribute ${attribute}` : expected)
  },
  toHaveClass(locator, expected, options) { return onLocator(this, locator, 'toHaveClass', { kind: 'class', expected: pattern(expected) }, options, expected) },
  toContainClass(locator, expected, options) { return onLocator(this, locator, 'toContainClass', { kind: 'containClass', expected }, options, expected) },
  toHaveCSS(locator, attribute, expected, options) { return onLocator(this, locator, 'toHaveCSS', { kind: 'css', attribute, expected: pattern(expected), pseudo: options?.pseudo }, options, expected) },
  toHaveId(locator, expected, options) { return onLocator(this, locator, 'toHaveId', { kind: 'id', expected: pattern(expected) }, options, expected) },
  toHaveValue(locator, expected, options) { return onLocator(this, locator, 'toHaveValue', { kind: 'value', expected: pattern(expected) }, options, expected) },
  toHaveValues(locator, expected, options) { return onLocator(this, locator, 'toHaveValues', { kind: 'values', expected: pattern(expected) }, options, expected) },
  toHaveJSProperty(locator, attribute, expected, options) { return onLocator(this, locator, 'toHaveJSProperty', { kind: 'property', attribute, expected: expected === undefined ? { $b: 'u' } : expected }, options, expected) },
  toHaveRole(locator, expected, options) { return onLocator(this, locator, 'toHaveRole', { kind: 'role', expected }, options, expected) },
  toHaveAccessibleName(locator, expected, options) { return onLocator(this, locator, 'toHaveAccessibleName', { kind: 'accessibleName', expected: pattern(expected), ignoreCase: options?.ignoreCase }, options, expected) },
  toHaveAccessibleDescription(locator, expected, options) { return onLocator(this, locator, 'toHaveAccessibleDescription', { kind: 'accessibleDescription', expected: pattern(expected), ignoreCase: options?.ignoreCase }, options, expected) },
  toHaveAccessibleErrorMessage(locator, expected, options) { return onLocator(this, locator, 'toHaveAccessibleErrorMessage', { kind: 'accessibleError', expected: pattern(expected), ignoreCase: options?.ignoreCase }, options, expected) },
  async toHaveURL(page: Page, expected, options) {
    const timeout = timeoutOf(this, options)
    const base = page._baseURL()
    const wanted = typeof expected === 'string' ? resolveUrl(base, expected) : expected
    if (this.isNot) await page.mainFrame()._arrived()
    const test = () => (typeof expected === 'string' ? (options?.ignoreCase ? page.url().toLowerCase() === (wanted as string).toLowerCase() || urlMatches(base, page.url(), expected) : page.url() === wanted || urlMatches(base, page.url(), expected)) : urlMatches(base, page.url(), options?.ignoreCase && isRegExp(expected) ? new RegExp(expected.source, `${expected.flags.replace('i', '')}i`) : expected))
    const pass = await page.mainFrame()._until(() => test() !== this.isNot, deadline(Math.max(1, timeout), 0), () => 'late').then(() => !this.isNot, (error) => { if (error.message !== 'late') throw error; return this.isNot })
    return { pass, message: () => `expect(page)${this.isNot ? '.not' : ''}.toHaveURL(expected) failed\n\nExpected: ${this.isNot ? 'not ' : ''}${show(typeof expected === 'string' ? wanted : expected)}\nReceived: ${show(page.url())}\nTimeout: ${timeout}ms` }
  },
  async toHaveTitle(page: Page, expected, options) {
    const timeout = timeoutOf(this, options)
    if (this.isNot) await page.mainFrame()._arrived()
    const answer = await page.mainFrame()._ask<any>('expect', [], () => [{ kind: 'title', expected: pattern(expected), isNot: this.isNot, timeout: timeout || 0.001 }], { now: true })
    return { pass: answer.done ? !this.isNot : this.isNot, message: () => `expect(page)${this.isNot ? '.not' : ''}.toHaveTitle(expected) failed\n\nExpected: ${this.isNot ? 'not ' : ''}${show(expected)}\nReceived: ${show(answer.last?.received)}\nTimeout: ${timeout}ms` }
  },
  async toBeOK(response: APIResponse) { return { pass: response.ok(), message: () => `expect(response)${this.isNot ? '.not' : ''}.toBeOK() failed\n\nReceived: ${response.status()} ${response.statusText()} from ${response.url()}` } },
  async toHaveScreenshot(target: Page | Locator, ...args) { return matchScreenshot(target, args, this.isNot, timeoutOf(this, args.at(-1))) },
  async toMatchAriaSnapshot(target: Page | Locator, expected, options) { return matchAria(target, expected, this.isNot, timeoutOf(this, options)) },
  async toPass(fn, options) {
    const outer = state.expect.toPass ?? {}
    const timeout = options?.timeout ?? outer.timeout ?? 0
    const intervals: number[] = options?.intervals ?? outer.intervals ?? steps
    const start = performance.now()
    for (let turn = 0; ; turn++) {
      let failure: Error | undefined
      const before = state.info?._softErrors.length
      try { await fn() } catch (error) { failure = error as Error }
      if (Boolean(failure) === this.isNot) return { pass: !this.isNot, message: () => '' }
      const wait = intervals[Math.min(turn, intervals.length - 1)]!
      if (timeout > 0 && performance.now() + wait - start >= timeout) return { pass: this.isNot, message: () => `${failure?.message ?? 'Expected the block to throw'}\n\nCall log:\n  - Timeout ${timeout}ms exceeded while waiting on the predicate` }
      if (before !== undefined && state.info) state.info._softErrors.length = before
      await sleep(wait)
    }
  },
}
// Playwright's own steps, and it documents them. Bonker looked after 10, 20 and 40 ms until 0.4.5, and a suite that
// polls until an animation is over then clicked within the third of a second in which its page ignores a second click.
const steps = [100, 250, 500, 1000]

// ---- the expect function

const custom: Record<string, (this: any, received: any, ...args: any[]) => Result | Promise<Result>> = {}

/** @returns the error of a soft assertion, which is kept for the end of the test */
function settle(result: Result, meta: Meta, trace: Error): Error | undefined {
  if (result.pass !== meta.isNot) return
  const text = result.message()
  const error = new ExpectError(meta.config.message ? `${meta.config.message}\n\n${text}` : text)
  error.stack = `Error: ${error.message}\n${(trace.stack ?? '').split('\n').filter((line) => line.startsWith('    at ')).join('\n')}`
  if (meta.config.soft && state.info) { state.info._softErrors.push(error); return error }
  throw error
}

function matchers(received: any, config: Config, isNot: boolean, poll?: { timeout?: number; intervals?: number[] }): any {
  const invoke = (name: string) => {
    const matcher = custom[name] ?? web[name] ?? plain[name]
    if (!matcher) return undefined
    const meta: Meta = { isNot, name, config }
    return function call(...args: any[]) {
      const trace = new Error()
      Error.captureStackTrace(trace, call)
      if (!custom[name]) { const kind = received instanceof Locator ? 'LocatorAssertions' : received instanceof Page ? 'PageAssertions' : 'GenericAssertions'; refuse(`expect.${name}`, gapsOf(kind, name), args) }
      if (poll) {
        const step = state.info?._startStep(`Expect "${isNot ? 'not ' : ''}poll ${name}"`, 'expect')
        const work = () => pollFor(received, name, matcher as Plain, args, meta, poll, trace)
        return step ? step.run(work).then((soft) => step(soft), (error: Error) => { step(error); throw error }) : work()
      }
      const self = custom[name] ? { ...meta, promise: '', timeout: config.timeout ?? state.expect.timeout, equals, utils: { printExpected: show, printReceived: show, matcherHint: (hinted: string) => hint(hinted, isNot), stringify: show, diff } } : meta
      const step = state.info?._startStep(`Expect "${isNot ? 'not ' : ''}${name}"`, 'expect')
      try {
        const work = () => (matcher as any).call(self, received, ...args)
        const result = step ? step.run(work) : work()
        if (result && typeof result.then === 'function') return result.then((value: Result) => { const soft = settle(value, meta, trace); step?.(soft) }).catch((error: Error) => { step?.(error); throw error })
        const soft = settle(result, meta, trace)
        step?.(soft)
      } catch (error) { step?.(error as Error); throw error }
    }
  }
  return new Proxy({}, {
    get(_target, name) {
      if (typeof name !== 'string' || name === 'then') return undefined
      if (name === 'not') return matchers(received, config, !isNot, poll)
      if (name === 'resolves' || name === 'rejects') {
        return new Proxy({}, { get: (_t, inner: string) => {
          const wrap = (flip: boolean, matcher: string) => async (...args: any[]) => {
            let value: unknown
            const promise = typeof received === 'function' ? received() : received
            if (name === 'resolves') { try { value = await promise } catch (error) { throw new ExpectError(`expect(received).resolves.${matcher}()\n\nReceived promise rejected instead of resolved\nRejected to value: ${show(error)}`) } } else {
              try { value = await promise } catch (error) { return matchers(error, config, flip)[matcher](...args) }
              throw new ExpectError(`expect(received).rejects.${matcher}()\n\nReceived promise resolved instead of rejected\nResolved to value: ${show(value)}`)
            }
            return matchers(value, config, flip)[matcher](...args)
          }
          return inner === 'not' ? new Proxy({}, { get: (_x, last: string) => wrap(!isNot, last) }) : wrap(isNot, inner)
        } })
      }
      const found = invoke(name)
      if (!found) throw new Error(`expect: Property '${name}' not found.`)
      return found
    },
  })
}
async function pollFor(fn: () => unknown, name: string, matcher: Plain, args: any[], meta: Meta, { timeout, intervals }: { timeout?: number; intervals?: number[] }, trace: Error) {
  const outer = state.expect.poll ?? {}
  const limit = timeout ?? outer.timeout ?? meta.config.timeout ?? state.expect.timeout
  const waits = intervals ?? outer.intervals ?? steps
  const start = performance.now()
  for (let turn = 0; ; turn++) {
    let result: Result | undefined
    let failure: Error | undefined
    try {
      result = await (matcher as any).call({ ...meta, equals, utils: {} }, await fn(), ...args)
    } catch (error) { failure = error as Error }
    if (failure) throw failure
    if (result!.pass !== meta.isNot) return
    const wait = waits[Math.min(turn, waits.length - 1)]!
    if (limit > 0 && performance.now() + wait - start >= limit) {
      const message = result!.message()
      return settle({ pass: meta.isNot, message: () => `${message}\n\nCall Log:\n- Timeout ${limit}ms exceeded while waiting on the predicate` }, meta, trace)
    }
    await sleep(wait)
  }
}

const asymmetric = (isNot: boolean) => ({
  anything: () => new Asymmetric((value) => (value !== null && value !== undefined) !== isNot, 'Anything'),
  any: (type: any) => new Asymmetric((value) => (type === String ? typeof value === 'string' || value instanceof String : type === Number ? typeof value === 'number' || value instanceof Number : type === Boolean ? typeof value === 'boolean' : type === Function ? typeof value === 'function' : type === Object ? typeof value === 'object' : type === BigInt ? typeof value === 'bigint' : type === Symbol ? typeof value === 'symbol' : value instanceof type) !== isNot, `Any<${type.name}>`),
  objectContaining: (sample: object) => new Asymmetric((value: any) => (value !== null && typeof value === 'object' && Object.entries(sample).every(([key, wanted]) => key in value && equals(value[key], wanted))) !== isNot, `${isNot ? 'Not' : ''}ObjectContaining ${show(sample)}`),
  arrayContaining: (sample: unknown[]) => new Asymmetric((value) => (Array.isArray(value) && sample.every((wanted) => value.some((item) => equals(item, wanted)))) !== isNot, `${isNot ? 'Not' : ''}ArrayContaining ${show(sample)}`),
  arrayOf: (sample: unknown) => new Asymmetric((value) => (Array.isArray(value) && value.every((item) => equals(item, sample))) !== isNot, `ArrayOf ${show(sample)}`),
  stringContaining: (sample: string) => new Asymmetric((value) => (typeof value === 'string' && value.includes(sample)) !== isNot, `${isNot ? 'Not' : ''}StringContaining ${show(sample)}`),
  stringMatching: (sample: string | RegExp) => new Asymmetric((value) => (typeof value === 'string' && new RegExp(sample).test(value)) !== isNot, `${isNot ? 'Not' : ''}StringMatching ${show(sample)}`),
  closeTo: (sample: number, digits = 2) => new Asymmetric((value) => (typeof value === 'number' && (value === sample || Math.abs(value - sample) < 10 ** -digits / 2)) !== isNot, `CloseTo ${sample}`),
})

type Message = string | { message?: string }
const messageOf = (message?: Message) => (typeof message === 'string' ? message : message?.message)
function create(base: Config): Expect {
  const expect = (received: any, message?: Message) => matchers(received, { ...base, message: messageOf(message) ?? base.message }, false)
  return Object.assign(expect, asymmetric(false), {
    not: asymmetric(true),
    soft: (received: any, message?: Message) => matchers(received, { ...base, soft: true, message: messageOf(message) ?? base.message }, false),
    poll: (fn: () => unknown, options: Message & { timeout?: number; intervals?: number[] } | string = {}) => matchers(fn, { ...base, message: messageOf(options) ?? base.message }, false, typeof options === 'string' ? {} : options),
    extend: (more: Record<string, any>) => { Object.assign(custom, more); return create(base) },
    configure: (more: Config) => create({ ...base, ...more }),
    getState: () => ({ currentTestName: state.info?.title }),
    ...Object.fromEntries(['setState', 'assertions', 'hasAssertions'].map((name) => [name, () => { throw new Error(`expect.${name} comes from Jest. Neither Playwright nor Bonker has it`) }])),
  }) as unknown as Expect
}

// ---- types

type TextOptions = { ignoreCase?: boolean; timeout?: number; useInnerText?: boolean }
type Wait = { timeout?: number }
type Difference = { threshold?: number; maxDiffPixels?: number; maxDiffPixelRatio?: number }
type PictureOptions = Wait & Difference & Pick<ScreenshotOptions, 'animations' | 'caret' | 'mask' | 'maskColor' | 'omitBackground' | 'scale'> & { stylePath?: string | string[] }
type Text = string | RegExp
export interface GenericAssertions<R> {
  not: GenericAssertions<R>
  resolves: GenericAssertions<Promise<void>>; rejects: GenericAssertions<Promise<void>>
  toBe(expected: unknown): R; toEqual(expected: unknown): R; toStrictEqual(expected: unknown): R; toMatchObject(expected: Record<string, unknown> | unknown[] | object): R
  toBeGreaterThan(expected: number | bigint): R; toBeGreaterThanOrEqual(expected: number | bigint): R; toBeLessThan(expected: number | bigint): R; toBeLessThanOrEqual(expected: number | bigint): R
  toBeTruthy(): R; toBeFalsy(): R; toBeNull(): R; toBeUndefined(): R; toBeDefined(): R; toBeNaN(): R; toBeInstanceOf(expected: Function): R; toBeCloseTo(expected: number, digits?: number): R
  toContain(expected: unknown): R; toContainEqual(expected: unknown): R; toHaveLength(expected: number): R; toHaveProperty(path: string | string[], value?: unknown): R; toMatch(expected: Text): R
  toThrow(expected?: unknown): R; toThrowError(expected?: unknown): R; toMatchSnapshot(name: string | readonly string[], options?: Difference): R; toMatchSnapshot(options?: Difference & { name?: string | readonly string[] }): R
}
export interface LocatorAssertions {
  not: LocatorAssertions
  toBeVisible(options?: Wait & { visible?: boolean }): Promise<void>; toBeHidden(options?: Wait): Promise<void>; toBeAttached(options?: Wait & { attached?: boolean }): Promise<void>; toBeEnabled(options?: Wait & { enabled?: boolean }): Promise<void>; toBeDisabled(options?: Wait): Promise<void>
  toBeEditable(options?: Wait & { editable?: boolean }): Promise<void>; toBeFocused(options?: Wait): Promise<void>; toBeEmpty(options?: Wait): Promise<void>; toBeChecked(options?: Wait & { checked?: boolean; indeterminate?: boolean }): Promise<void>; toBeInViewport(options?: Wait & { ratio?: number }): Promise<void>
  toHaveText(expected: Text | readonly Text[], options?: TextOptions): Promise<void>; toContainText(expected: Text | readonly Text[], options?: TextOptions): Promise<void>; toHaveCount(count: number, options?: Wait): Promise<void>
  toHaveAttribute(name: string, value?: Text | Wait, options?: Wait & { ignoreCase?: boolean }): Promise<void>; toHaveClass(expected: Text | readonly Text[], options?: Wait): Promise<void>; toContainClass(expected: string | readonly string[], options?: Wait): Promise<void>
  toHaveCSS(name: string, value: Text, options?: Wait & { pseudo?: string }): Promise<void>; toHaveId(id: Text, options?: Wait): Promise<void>; toHaveValue(value: Text, options?: Wait): Promise<void>; toHaveValues(values: readonly Text[], options?: Wait): Promise<void>; toHaveJSProperty(name: string, value: unknown, options?: Wait): Promise<void>
  toHaveRole(role: string, options?: Wait): Promise<void>; toHaveAccessibleName(name: Text, options?: Wait & { ignoreCase?: boolean }): Promise<void>; toHaveAccessibleDescription(text: Text, options?: Wait & { ignoreCase?: boolean }): Promise<void>; toHaveAccessibleErrorMessage(text: Text, options?: Wait & { ignoreCase?: boolean }): Promise<void>
  toHaveScreenshot(name: string | readonly string[], options?: PictureOptions): Promise<void>; toHaveScreenshot(options?: PictureOptions): Promise<void>; toMatchAriaSnapshot(expected: string, options?: Wait): Promise<void>
}
export interface PageAssertions {
  not: PageAssertions
  toHaveURL(url: Text | ((url: URL) => boolean), options?: Wait & { ignoreCase?: boolean }): Promise<void>; toHaveTitle(title: Text, options?: Wait): Promise<void>; toHaveScreenshot(name: string | readonly string[], options?: PictureOptions & Pick<ScreenshotOptions, 'clip' | 'fullPage'>): Promise<void>; toHaveScreenshot(options?: PictureOptions & Pick<ScreenshotOptions, 'clip' | 'fullPage'>): Promise<void>; toMatchAriaSnapshot(expected: string, options?: Wait): Promise<void>
}
type FunctionAssertions = { toPass(options?: { timeout?: number; intervals?: number[] }): Promise<void> }
type For<T> = T extends Page ? PageAssertions & Omit<GenericAssertions<void>, 'not'> : T extends Locator ? LocatorAssertions & Omit<GenericAssertions<void>, 'not'> : T extends APIResponse ? GenericAssertions<void> & { toBeOK(): Promise<void>; not: { toBeOK(): Promise<void> } } : GenericAssertions<void> & (T extends (...args: any[]) => any ? FunctionAssertions : unknown)
type Samples = ReturnType<typeof asymmetric>
type AnySamples = { [K in keyof Samples]: (...args: Parameters<Samples[K]>) => any }
export type Expect = AnySamples & {
  <T>(received: T, message?: Message): For<T>
  not: AnySamples
  soft<T>(received: T, message?: Message): For<T>
  poll<T>(fn: () => T | Promise<T>, options?: string | { message?: string; timeout?: number; intervals?: number[] }): GenericAssertions<Promise<void>>
  extend(matchers: Record<string, (this: any, received: any, ...args: any[]) => any>): any
  configure(config: Config): Expect
  getState(): { currentTestName?: string }
}
export const expect: Expect = create({})
