// A trace as text, for an agent or a terminal: what was done, where it broke, what the page said.
import { readFileSync, statSync } from 'node:fs'
import { relative } from 'node:path'
import type { StackFrame } from './bundle.ts'
import { readZip } from './zip.ts'

type Action = { id: string; parent?: string; start: number; end?: number; class: string; method: string; title?: string; params: any; stack: StackFrame[]; log: string[]; error?: { message: string }; depth: number }
/** An agent reads all of it, so all of it fits on a screen or two. */
const MOST = 58

const cut = (text: string, most = 160) => { const line = text.replace(/\s*\n\s*/g, ' '); return line.length > most ? `${line.slice(0, most - 1)}…` : line }
const time = (ms: number) => (ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`)
const locator = (selector: unknown) => { const [, said] = /internal:describe=(".*")$/s.exec(String(selector)) ?? []; if (!said) return String(selector); try { return JSON.parse(said) as string } catch { return String(selector) } }
/** Where the viewer's word for a call is not the one in the test. */
const words: Record<string, string> = { evalOnSelector: 'evaluate', evalOnSelectorAll: 'evaluateAll', queryCount: 'count', evaluateExpression: 'evaluate', evaluateExpressionHandle: 'evaluateHandle', waitForSelector: 'waitFor', type: 'pressSequentially', dragAndDrop: 'dragTo', setNetworkInterceptionPatterns: 'route' }
/** Reads the way the call was written in the test. */
function name({ class: kind, method, title, params }: Action): string {
  if (method === 'expect' && params.selector) return `${title ?? `Expect "${params.expression}"`} ${locator(params.selector)}`
  if (kind === 'Test' || kind === 'Tracing') return title ?? method
  if (kind === 'APIRequestContext') return `request ${params.method} ${params.url}`
  const value = ['url', 'value', 'text', 'key', 'state', 'type', 'name', 'event', 'expression'].map((key) => params[key]).find((entry) => typeof entry === 'string')
  const place = params.selector ?? params.source
  return [(words[method] ?? method).replace(/^(keyboard|mouse|touchscreen)(?=[A-Z])/, '$1 '), place && locator(place), params.target && `to ${locator(params.target)}`, value !== undefined && (params.url ? value : JSON.stringify(cut(value, 60)))].filter(Boolean).join(' ')
}

export function readTraceFile(path: string) {
  if (!statSync(path).isFile()) throw new Error(`${path} is a folder. Give the trace.zip inside it.`)
  const files = readZip(readFileSync(path))
  const actions = new Map<string, Action>()
  // Playwright gives the two accounts of one call different ids, and names the runner's in `stepId`.
  const steps = new Map<string, string>()
  const actionOf = (event: { callId: string }) => actions.get(steps.get(event.callId) ?? event.callId)
  const errors: { message: string; stack?: StackFrame[] }[] = []
  const said: { at: number; text: string }[] = []
  const requests: { at: number; text: string }[] = []
  let facts: any = {}
  // The runner's file goes first, and the browser's own account of a call then fills in the details.
  const names = [...files.keys()].filter((file) => /\.(trace|network)$/.test(file)).sort((a, b) => Number(b.startsWith('test.')) - Number(a.startsWith('test.')))
  if (!names.length) throw new Error(`${path} holds no trace`)
  for (const file of names) for (const line of files.get(file)!().toString('utf8').split('\n')) {
    if (!line || line.startsWith('{"type":"frame-snapshot"')) continue
    // Playwright keeps the terminal's colours in its messages.
    const event = JSON.parse(line.replace(/\\u001b\[[0-9;]*m/g, ''))
    if (event.type === 'context-options') facts = { ...event, ...facts, browserName: facts.browserName || event.browserName }
    else if (event.type === 'before') {
      const id = actions.has(event.stepId) ? event.stepId : event.callId
      steps.set(event.callId, id)
      const known = actions.get(id)
      actions.set(id, { id, parent: known?.parent ?? event.parentId, start: known?.start ?? event.startTime, class: event.class, method: event.method, title: event.title ?? known?.title, params: event.params ?? {}, stack: event.stack?.length ? event.stack : known?.stack ?? [], log: [], depth: 0, end: known?.end, error: known?.error })
    } else if (event.type === 'after') {
      const action = actionOf(event)
      if (action) { action.end ??= event.endTime; action.error ??= event.error }
    } else if (event.type === 'log') actionOf(event)?.log.push(event.message)
    else if (event.type === 'error') errors.push(event)
    else if (event.type === 'console' && event.messageType === 'error') said.push({ at: event.time, text: `${event.text}${event.location?.url ? `  (${event.location.url}${event.location.lineNumber ? `:${event.location.lineNumber + 1}` : ''})` : ''}` })
    else if (event.type === 'event' && event.method === 'pageError') { const { error } = event.params.error; said.push({ at: event.time, text: error ? `${error.name}: ${error.message}` : String(event.params.error.value) }) }
    else if (event.type === 'resource-snapshot') {
      const { request, response, _monotonicTime: at } = event.snapshot
      if (response._failureText) requests.push({ at, text: `${request.method} ${request.url} failed: ${response._failureText}` })
      else if (response.status >= 400) requests.push({ at, text: `${request.method} ${request.url} answered ${response.status}` })
    }
  }
  const all = [...actions.values()].sort((a, b) => a.start - b.start)
  for (const action of all) for (let up = action.parent && actions.get(action.parent); up; up = up.parent && actions.get(up.parent)) if (++action.depth > 99) break
  if (!errors.length && !names.includes('test.trace')) for (const { error } of all) if (error) errors.push(error)
  return { facts, actions: all, errors, said: said.sort((a, b) => a.at - b.at), requests: requests.sort((a, b) => a.at - b.at) }
}

/** The step the test failed at: the innermost one that ended in the error the test reports. */
function culprit(actions: Action[], errors: { message: string }[]) {
  const wrong = actions.filter(({ error }) => error)
  const first = errors[0]?.message
  return wrong.filter(({ error }) => first?.includes(error!.message)).at(-1) ?? wrong.at(-1)
}

export function readableTrace(args: string[]): string {
  const [path] = args.filter((arg) => !arg.startsWith('-'))
  if (!path || args.includes('--help') || args.includes('-h')) return 'bonker trace <trace.zip>          the actions, the step that failed, console errors and failed requests\n\nTo see it instead: npx playwright show-trace <trace.zip>\n'
  const { facts, actions, errors, said, requests } = readTraceFile(path)
  const bad = culprit(actions, errors)
  const from = facts.monotonicTime ?? actions[0]?.start ?? 0
  const end = Math.max(from, ...actions.map((action) => action.end ?? action.start))
  const place = (action: Action) => { const [frame] = action.stack; if (!frame) return ''; const near = relative(process.cwd(), frame.file); return `${near.startsWith('..') ? frame.file.split(/[\\/]/).slice(-2).join('/') : near}:${frame.line}` }
  const out = [cut(facts.title ?? path), `${errors.length ? 'failed' : 'no errors'}, ${time(end - from)}${facts.browserName ? `, ${facts.browserName}` : ''}, recorded ${new Date(facts.wallTime).toISOString().slice(0, 19).replace('T', ' ')} UTC`]

  const tail: string[] = []
  if (errors.length) {
    tail.push('', bad ? `Failed at: ${cut(name(bad))}${place(bad) ? `  ${place(bad)}` : ''}` : 'Failed')
    const lines = errors[0]!.message.split('\n').filter((line) => line.trim())
    const log = bad?.log.filter((line) => !lines.some((other) => other.includes(line))) ?? []
    tail.push(...lines.slice(0, 14).map((line) => `  ${cut(line, 200)}`), ...(lines.length > 14 ? [`  … ${lines.length - 14} more lines`] : []))
    if (log.length) tail.push('  What the call did:', ...log.slice(-5).map((line) => `    ${cut(line)}`))
    if (errors.length > 1) tail.push(...errors.slice(1, 3).map((error) => `  Then: ${cut(error.message)}`), ...(errors.length > 3 ? [`  … and ${errors.length - 3} more errors`] : []))
  }
  for (const [title, list] of [['Console errors', said], ['Failed requests', requests]] as const) if (list.length) tail.push('', `${title}: ${list.length}`, ...list.slice(0, 6).map(({ at, text }) => `  ${time(at - from).padStart(6)}  ${cut(text)}`), ...(list.length > 6 ? [`  … ${list.length - 6} more`] : []))

  // Fixtures and the frame around the hooks are the same in every test, so they only show when they broke.
  const told = actions.filter(({ method, title, error }) => error || !(method === 'fixture' || method === 'test.attach' || title === 'Before Hooks' || title === 'After Hooks'))
  const room = Math.max(8, MOST - out.length - tail.length - 4)
  const at = bad ? told.indexOf(bad) : told.length - 1
  let shown = told.map((action) => ({ action }))
  let skipped = ''
  if (told.length > room) {
    const last = Math.min(told.length, Math.max(at + 3, room))
    const start = Math.max(0, last - (room - 4))
    skipped = `  … ${start - Math.min(3, start)} earlier actions left out`
    shown = [...shown.slice(0, Math.min(3, start)), ...shown.slice(start, last)]
    if (last < told.length) tail.unshift(`  … ${told.length - last} later actions left out`)
  }
  const shallow = Math.min(...shown.map(({ action }) => action.depth))
  out.push('', `Actions: ${told.length}`)
  for (const [index, { action }] of shown.entries()) {
    if (skipped && index === 3) out.push(skipped)
    out.push(`${action.error ? '✘' : ' '} ${time(action.start - from).padStart(6)}  ${'  '.repeat(Math.min(4, action.depth - shallow))}${cut(name(action), 110)}  ${action.end === undefined ? 'never ended' : time(action.end - action.start)}${place(action) ? `  ${place(action)}` : ''}`)
  }
  return `${[...out, ...tail].join('\n')}\n`
}
