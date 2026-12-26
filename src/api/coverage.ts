import type { RawSession } from '../engine/driver.ts'
import type { Page } from './page.ts'

type Json = Record<string, any>
export type ScriptCoverage = { url: string; scriptId: string; source?: string; functions: { functionName: string; isBlockCoverage: boolean; ranges: { count: number; startOffset: number; endOffset: number }[] }[] }
export type StyleCoverage = { url: string; text?: string; ranges: { start: number; end: number }[] }

/** One recording: a line of its own to the browser, and the text of everything loaded while it ran. */
class Recording {
  readonly texts = new Map<string, { url: string; text?: string }>()
  private readonly reading = new Set<Promise<void>>()
  private constructor(readonly session: RawSession) {}
  static async start(page: Page, reset: boolean, loaded: (event: Json) => { id: string; url: string } | undefined, on: { event: string; read: (id: string) => [string, Json, string] }, begin: [string, Json?][]) {
    const recording = new Recording(await page.driver.session())
    const { session, texts, reading } = recording
    session.onevent = (method, params) => {
      if (method === 'Debugger.paused') return void session.send('Debugger.resume').catch(() => {})
      if (method === 'Runtime.executionContextsCleared' && reset) return texts.clear()
      const found = method === on.event ? loaded(params) : undefined
      if (!found) return
      const entry: { url: string; text?: string } = { url: found.url }
      texts.set(found.id, entry)
      const [ask, about, field] = on.read(found.id)
      const work = session.send(ask, about).then((answer) => { entry.text = answer[field] }, () => {}).finally(() => reading.delete(work))
      reading.add(work)
    }
    await Promise.all([['Runtime.enable'] as [string], ...begin].map(([method, params]) => session.send(method, params)))
    return recording
  }
  async read() { await Promise.all(this.reading) }
}

/** Which code and which styles a page really used. Chromium only. */
export class Coverage {
  private scripts?: Recording
  private styles?: Recording
  /** @internal */ constructor(private readonly page: Page) {}
  private check(call: string, running?: Recording) {
    if (this.page.context().browser()?.browserType().name() !== 'chromium') throw new Error(`coverage.${call}: only Chromium counts what a page used`)
    if (running) throw new Error(`coverage.${call}: already started`)
  }
  async startJSCoverage({ resetOnNavigation = true, reportAnonymousScripts = false }: { resetOnNavigation?: boolean; reportAnonymousScripts?: boolean } = {}) {
    this.check('startJSCoverage', this.scripts)
    this.scripts = await Recording.start(
      this.page, resetOnNavigation, ({ scriptId, url }) => (url || reportAnonymousScripts ? { id: scriptId, url } : undefined),
      { event: 'Debugger.scriptParsed', read: (scriptId) => ['Debugger.getScriptSource', { scriptId }, 'scriptSource'] },
      [['Profiler.enable'], ['Profiler.startPreciseCoverage', { callCount: true, detailed: true }], ['Debugger.enable'], ['Debugger.setSkipAllPauses', { skip: true }]],
    )
  }
  async stopJSCoverage(): Promise<ScriptCoverage[]> {
    const { scripts } = this
    if (!scripts) return []
    this.scripts = undefined
    const { result } = await scripts.session.send('Profiler.takePreciseCoverage')
    await scripts.read()
    await scripts.session.detach()
    return result.filter(({ scriptId }: Json) => scripts.texts.has(scriptId)).map((entry: ScriptCoverage) => { const source = scripts.texts.get(entry.scriptId)!.text; return source ? { ...entry, source } : entry })
  }
  async startCSSCoverage({ resetOnNavigation = true }: { resetOnNavigation?: boolean } = {}) {
    this.check('startCSSCoverage', this.styles)
    this.styles = await Recording.start(
      this.page, resetOnNavigation, ({ header }) => (header.sourceURL ? { id: header.styleSheetId, url: header.sourceURL } : undefined),
      { event: 'CSS.styleSheetAdded', read: (styleSheetId) => ['CSS.getStyleSheetText', { styleSheetId }, 'text'] },
      [['DOM.enable'], ['CSS.enable'], ['CSS.startRuleUsageTracking']],
    )
  }
  async stopCSSCoverage(): Promise<StyleCoverage[]> {
    const { styles } = this
    if (!styles) return []
    this.styles = undefined
    const { ruleUsage } = await styles.session.send('CSS.stopRuleUsageTracking')
    await styles.read()
    await styles.session.detach()
    return [...styles.texts].map(([id, { url, text }]) => ({ url, text, ranges: usedRanges(ruleUsage.filter((rule: Json) => rule.styleSheetId === id)) }))
  }
}

/** A rule inside another decides for its own stretch, so what is left is where the innermost rule was used. */
function usedRanges(rules: Json[]) {
  const edges = [...new Set(rules.flatMap(({ startOffset, endOffset }) => [startOffset, endOffset]))].sort((a, b) => a - b)
  const ranges: { start: number; end: number }[] = []
  for (const [index, start] of edges.slice(0, -1).entries()) {
    const end = edges[index + 1]!
    const [inner] = rules.filter(({ startOffset, endOffset }) => startOffset <= start && endOffset >= end).sort((a, b) => a.endOffset - a.startOffset - (b.endOffset - b.startOffset))
    if (!inner?.used) continue
    const last = ranges.at(-1)
    if (last && last.end === start) last.end = end
    else ranges.push({ start, end })
  }
  return ranges
}
