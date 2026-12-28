// Whether the program around the browser has anything going that could still touch the page. A test can start
// something, look at the page and expect the first to change what it sees:
//
//   setTimeout(() => page.click('#add'), 1000)
//   await expect(page.locator('.row')).toBeVisible()
//
// Node says what keeps a program alive: timers, sockets, files, child processes. All that is ours is known here,
// so anything else is the program's, and then no wait is cut short.
import type { ChildProcess } from 'node:child_process'
import { Socket } from 'node:net'

/** What Bonker is in the middle of for the program, also where it waits for a browser to tell it something. */
let doing = 0
export async function going<T>(work: Promise<T>): Promise<T> { doing++; try { return await work } finally { doing-- } }

/** What the runner does to the contexts of other tests: clearing the last one, opening the next one. It can't touch the
 *  page of this test, but the commands it has open look like the program's until it is done. */
let aside = 0
export async function onTheSide<T>(work: Promise<T>): Promise<T> { aside++; try { return await work } finally { aside-- } }
export const busyOnTheSide = () => aside > 0

/** Timers that only end a test which takes too long. */
const limits = new Set<NodeJS.Timeout>()
export function limitTimer(run: () => void, ms: number): NodeJS.Timeout {
  const timer = setTimeout(() => { limits.delete(timer); run() }, ms)
  limits.add(timer)
  return timer
}
export function clearLimit(timer?: NodeJS.Timeout) { if (timer) { limits.delete(timer); clearTimeout(timer) } }

/** Commands a browser has yet to answer, one map for each line to one. */
const asked = new Set<Map<number, unknown>>()
export function counted<T>(calls: Map<number, T>) { asked.add(calls); return calls }
/** Answers that came in one go. The page gave the first before it did what the second one is about, and by the time
 *  anyone hears of the first, neither is outstanding. */
let together = 0
export function reading() { together = 0 }
export function gotAnswer() { together++ }
export function uncounted(calls: Map<number, unknown>) { asked.delete(calls) }

const resources = (): string[] => process.getActiveResourcesInfo?.() ?? ['unknown']
const pipes = ['PipeWrap', 'ProcessWrap']
/** Pipes and processes that are ours, or were there before the program's own code: the lines of a test worker to its run. */
const ours = new Map<string, number>()
// Node opens these two only once something asks for them, and they are pipes in a test worker.
void [process.stdout, process.stderr]
// The line to the process that started this one counts once something listens to it.
if (process.channel && !process.listenerCount('message') && !process.listenerCount('disconnect')) ours.set('PipeWrap', 1)
for (const kind of resources()) if (pipes.includes(kind)) ours.set(kind, (ours.get(kind) ?? 0) + 1)
/** Counts a browser as ours until it ends. */
export function ownChild(child: ChildProcess) {
  const add = (sign: number) => { ours.set('ProcessWrap', (ours.get('ProcessWrap') ?? 0) + sign); ours.set('PipeWrap', (ours.get('PipeWrap') ?? 0) + sign * child.stdio.filter(Boolean).length) }
  add(1)
  child.once('exit', () => add(-1))
}
/** The far end of a connection to a server in this process. The page's own request tells when that one matters. */
const accepted = () => ((process as any)._getActiveHandles?.() as unknown[] ?? []).filter((handle) => handle instanceof Socket && (handle as any).server).length

export function nothingElseGoing(): boolean {
  if (doing || together > 1) return false
  for (const calls of asked) if (calls.size) return false
  const left = new Map(ours)
  left.set('Timeout', limits.size)
  const found = resources()
  if (found.includes('TCPSocketWrap')) left.set('TCPSocketWrap', accepted())
  for (const kind of found) {
    if (kind === 'TTYWrap' || kind === 'TCPServerWrap') continue
    const count = (left.get(kind) ?? 0) - 1
    if (count < 0) return false
    left.set(kind, count)
  }
  return true
}
