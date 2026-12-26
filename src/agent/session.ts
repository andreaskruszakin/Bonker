// One open browser and what an agent can do with it. The command line, the MCP server and the
// background session all go through `run`, so they behave the same.
import { mkdir, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, dirname, extname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, firefox, webkit, type Browser } from '../api/browser.ts'
import type { BrowserContext, ContextOptions } from '../api/context.ts'
import type { Page } from '../api/page.ts'
import type { Locator } from '../api/locator.ts'
import type { Modifier } from '../api/input.ts'
import { armMotion } from '../api/motion.ts'
import { deadline, patience, sleep } from '../api/util.ts'
import { devices } from '../runner/devices.ts'
import { expect } from '../runner/expect.ts'
import { describeMotion } from './words.ts'
import { proof } from './proof.ts'
import { engineOf, parse, words, type Call, type Flags, type Reply } from './parse.ts'


const list = (text: string, limit: number) => { const lines = text.split('\n'); return lines.length <= limit ? text : `${lines.slice(0, limit).join('\n')}\n… ${lines.length - limit} more lines: look <target> for one part, or look --all` }
const js = (value: string) => `'${value.replace(/[\\']/g, '\\$&').replace(/\n/g, '\\n')}'`
export const address = (value: string, cwd: string) => {
  // One letter before the colon is a Windows drive.
  if (/^[a-z][a-z\d+.-]+:/i.test(value) && !/^[\w.-]+:\d+/.test(value)) return value
  const file = resolve(cwd, value)
  if (existsSync(file)) return pathToFileURL(file).href
  return /^(localhost|127\.|\[|0\.0\.0\.0|[\w.-]+:\d+)/.test(value) ? `http://${value}` : `https://${value}`
}
const size = (value: string) => { const match = /^(\d+)[x×,](\d+)$/i.exec(value); if (!match) throw new Error(`A size looks like 1440x900, not ${value}`); return { width: Number(match[1]), height: Number(match[2]) } }
const milliseconds = (value: string | true | undefined, fallback: number) => { if (value === undefined || value === true) return fallback; const [, amount, unit] = /^([\d.]+)(ms|s)?$/.exec(value) ?? []; if (!amount) throw new Error(`A time looks like 800, 800ms or 1.5s, not ${value}`); return Number(amount) * (unit === 's' ? 1000 : 1) }

/** Browser and page settings from the command's flags. `code` is the same thing as a test's `use`. */
export function settings(flags: Flags, cwd: string) {
  const use: ContextOptions = { viewport: { width: 1440, height: 900 }, ignoreHTTPSErrors: true }
  const code: string[] = []
  const device = flags.device ?? (flags.phone ? 'iPhone 15' : undefined)
  if (typeof device === 'string') {
    const found = devices[device]
    if (!found) throw new Error(`No device called "${device}". Some that are known: ${Object.keys(devices).filter((name) => name.toLowerCase().includes(device.split(' ')[0]!.toLowerCase())).slice(0, 8).join(', ') || 'iPhone 15, Pixel 7, iPad Mini'}`)
    const { defaultBrowserType: _, ...rest } = found as any
    Object.assign(use, rest)
    code.push(`...devices[${js(device)}]`)
  }
  if (typeof flags.size === 'string') { use.viewport = size(flags.size); code.push(`viewport: { width: ${use.viewport.width}, height: ${use.viewport.height} }`) }
  // A picture is looked at on a sharp screen. The saved test leaves this out, since it changes no check.
  use.deviceScaleFactor ??= 2
  if (typeof flags.scale === 'string') { use.deviceScaleFactor = Number(flags.scale); code.push(`deviceScaleFactor: ${use.deviceScaleFactor}`) }
  if (flags.dark) { use.colorScheme = 'dark'; code.push("colorScheme: 'dark'") }
  if (flags['reduced-motion']) { use.reducedMotion = 'reduce'; code.push("contextOptions: { reducedMotion: 'reduce' }") }
  if (typeof flags.login === 'string') { use.storageState = resolve(cwd, flags.login); code.push(`storageState: ${js(flags.login)}`) }
  if (typeof flags.locale === 'string') { use.locale = flags.locale; code.push(`locale: ${js(flags.locale)}`) }
  const engine = { chromium, webkit, firefox }[engineOf(flags)]
  if (typeof flags.browser === 'string' && !['webkit', 'safari', 'firefox', 'chromium', 'chrome'].includes(flags.browser)) throw new Error(`Bonker drives chromium, webkit and firefox, not ${flags.browser}`)
  return { use, code, engine }
}

export class Session {
  private browser!: Browser
  private context!: BrowserContext
  private page!: Page
  private useCode: string[] = []
  private pages: Page[] = []
  private notes: string[] = []
  private outline = ''
  private shownUrl = ''
  private shownTitle = ''
  /** How far down the page was after the last action. */
  private top: number | undefined
  /** What keeps the page from being used, as last reported. */
  private blocked: string | undefined
  /** What the page showed after the last few actions, for a text that has come and gone. */
  private seen: { done: string; text: string; at: number }[] = []
  /** The test so far, one line per step. */
  private script: string[] = []
  /** What the saved test calls the tab in use. */
  private who = 'page'
  private write(...lines: string[]) { this.script.push(...lines.map((line) => (this.who === 'page' ? line : line.replace(/\bpage(?=[.)])/g, this.who)))) }
  private answer: { accept: boolean; text?: string } | undefined
  opened = false
  /** The browser is somebody's own, so only our tabs in it get closed. */
  private attached = false

  // ---- opening

  private async open(call: Call): Promise<Reply> {
    const { args, flags, cwd } = call
    if (!args[0]) throw new Error('open needs a page: bonker open localhost:3000')
    const { use, code, engine } = settings(flags, cwd)
    const attach = typeof flags.attach === 'string' ? flags.attach : undefined
    if (flags.attach && (!attach || engine !== chromium || code.length > (flags.size ? 1 : 0))) throw new Error(attach ? '--attach uses the browser as it is. Only --size goes with it' : '--attach needs the browser\'s address, such as http://127.0.0.1:9222')
    if (attach || this.attached || !this.browser || this.browser.browserType() !== engine) { await this.close(); this.browser = await (attach ? chromium.connectOverCDP(attach) : engine.launch({ headless: !flags.headed, timeout: 30_000 })) } else await this.context?.close()
    this.attached = Boolean(attach)
    this.context = attach ? this.browser.contexts()[0]! : await this.browser.newContext(use)
    this.context._usual = 10_000
    this.useCode = code
    this.pages = []
    this.script = []
    this.who = 'page'
    this.notes = []
    this.seen = []
    this.outline = ''
    this.shownUrl = ''
    // In somebody's own browser only our tab and what it opens are ours.
    this.context.on('page', async (page: Page) => { if (attach && !page.driver.ours && !this.pages.includes((await page.opener())!)) return; this.adopt(page); if (this.opened && this.pages.length > 1) this.notes.push(`a new tab opened: ${page.url() || 'loading'} (switch with: tab ${this.pages.length})`) })
    this.opened = false
    this.page = await this.context.newPage()
    if (!this.pages.includes(this.page)) this.adopt(this.page)
    if (attach) await this.page.setViewportSize(use.viewport!)
    await armMotion(this.page)
    this.opened = true
    return this.travel(args[0], cwd, flags)
  }
  /** Takes over the page a test was on, just as the test left it. */
  async takeOver(page: Page) {
    this.page = page
    this.context = page.context()
    this.browser = this.context.browser()!
    this.context._usual = 10_000
    for (const open of this.context.pages()) this.adopt(open)
    this.context.on('page', (next: Page) => { this.adopt(next); this.notes.push(`a new tab opened: ${next.url() || 'loading'} (switch with: tab ${this.pages.length})`) })
    this.opened = true
    await armMotion(page).catch(() => {})
  }
  private adopt(page: Page) {
    this.pages.push(page)
    const note = (text: string) => { if (this.notes.length < 30 && !this.notes.includes(text)) this.notes.push(text) }
    page.on('console', (message: any) => { if (message.type() === 'error') note(`console error: ${message.text().slice(0, 400)}`) })
    page.on('pageerror', (error: Error) => note(`page error: ${error.message.slice(0, 400)}`))
    page.on('requestfailed', (request: any) => { const reason = request.failure()?.errorText ?? 'failed'; if (!/abort|cancel/i.test(reason)) note(`request failed: ${request.method()} ${request.url().slice(0, 200)} (${reason})`) })
    page.on('response', (response: any) => { if (response.status() >= 400) note(`request answered ${response.status()}: ${response.request().method()} ${response.url().slice(0, 200)}`) })
    page.on('dialog', async (dialog: any) => {
      const wanted = this.answer
      const accept = wanted ? wanted.accept : dialog.type() === 'alert' || dialog.type() === 'beforeunload'
      note(`${dialog.type()} said "${dialog.message()}", answered ${accept ? (wanted?.text !== undefined ? `"${wanted.text}"` : 'OK') : 'Cancel'}${!wanted && ['confirm', 'prompt'].includes(dialog.type()) ? ' (add --accept to the command to say OK, or --accept "text" for a prompt)' : ''}`)
      await (accept ? dialog.accept(wanted?.text) : dialog.dismiss()).catch(() => {})
    })
    page.on('download', (download: any) => { void (async () => { const path = await download.path(); note(`downloaded ${download.suggestedFilename()}: ${path}`) })().catch((error) => note(`download failed: ${error.message}`)) })
    page.on('close', () => { this.pages = this.pages.filter((other) => other !== page); if (this.page === page && this.pages.length) this.page = this.pages.at(-1)! })
    page.on('crash', () => note('the page crashed'))
  }
  private async travel(to: string, cwd: string, flags: Flags): Promise<Reply> {
    const url = address(to, cwd)
    const go = () => this.page.goto(url, { timeout: milliseconds(flags.timeout, 30_000) })
    // A dev server that was only just started doesn't answer yet. Waiting here saves the caller a guess.
    const from = Date.now()
    const patience = milliseconds(flags.wait, 10_000)
    const own = /^https?:\/\/(localhost|127\.|\[::1\]|0\.0\.0\.0)/.test(url)
    let waited = false
    const response = await (async () => { for (;;) try { return await go() } catch (error) { if (!own || !/CONNECTION_REFUSED|Could not connect|Connection refused/i.test((error as Error).message) || Date.now() - from > patience) throw error; waited = true; await sleep(100) } })().catch((error: Error) => { throw new Error(`Could not open ${url}: ${error.message.split('\n')[0]!.replace(/^page\.goto: /, '')}`) })
    if (waited) this.notes.push(`waited ${((Date.now() - from) / 1000).toFixed(1)} s for the server to answer`)
    this.write(`await page.goto(${js(url)})`)
    await this.quiet()
    const status = response && response.status() >= 400 ? ` (answered ${response.status()})` : ''
    return this.report(`opened ${this.page.url()}${status}`, flags, true)
  }

  // ---- reading

  /** The page's own work after an action: requests in flight, then a drawn frame. */
  private async quiet(most = 1500) {
    if (this.page.isClosed()) return
    await this.page.mainFrame()._calm(most)
    await this.page.mainFrame()._drawn(50)
  }
  /** Commands that come one at a time find a page that has mostly been still for seconds. Two are enough then
   *  to say that a name is wrong or a button stays disabled. */
  static commands() { if (patience.ms) patience.ms = 2000 }
  /** Between two commands: waits out what the next one would have to wait for, while the agent is thinking. */
  async ready() {
    if (!this.opened || this.page.isClosed()) return
    const frame = this.page.mainFrame()
    // The next command waits behind this, so a page that answers nothing must not keep it.
    await Promise.race([frame._call('function() { return this.watch() }', [], true, deadline(1000, 1000)).then(() => frame._shown()), sleep(2500)]).catch(() => {})
  }
  /** Set once the page has answered nothing for 10 seconds, so that the commands after that hear of it sooner. */
  private stuck = false
  /** Fails when the page stops answering before `over`. A script that never ends holds up everything asked of its page,
   *  and every command after the first with it. */
  private async frozen(over: () => boolean, most: number): Promise<never> {
    if (!this.stuck) await sleep(2000)
    while (!over()) {
      const answers = await this.page.mainFrame()._answers(this.stuck ? Math.min(most, 1000) : most)
      if (!answers && !over()) { this.stuck = true; throw new Error('The page has stopped answering. One of its scripts has been running for more than 10 seconds.\nbonker open starts over, and bonker close ends it.') }
      this.stuck = false
      await sleep(1000)
    }
    return new Promise(() => {})
  }
  /** Whether the page has been still for so long that nothing more is on its way. A page with frames in it is
   *  never sure, because only the top one is watched. */
  private async atRest() {
    if (!patience.ms || this.page.frames().length > 1 || this.page._loading(patience.ms)) return false
    return this.page.mainFrame()._call('function(ms) { return this.idle(ms) }', [{ value: patience.ms }], true, deadline(1000, 1000)).then(({ value }) => Boolean(value), () => false)
  }
  /** An app that builds itself in the browser is still blank when the browser calls the page loaded.
   *  An outline or a picture of that moment says nothing, so wait until there is something to see. */
  private async arrived(most = 5000) {
    if (this.page.isClosed() || this.page.url() === 'about:blank') return
    const shows = () => this.page.evaluate(() => Boolean(document.body?.innerText.trim()) || [...document.querySelectorAll('canvas,img,svg,video,input,iframe,embed,object')].some((element) => { const { width, height } = element.getBoundingClientRect(); return width * height > 0 })).catch(() => false)
    if (await shows()) return
    for (const end = Date.now() + most; Date.now() < end;) {
      await sleep(50)
      if (await shows()) return this.quiet()
    }
    this.notes.push(`the page is still blank ${most / 1000} s after it loaded`)
  }
  private async read(options: { depth?: number } = {}): Promise<string> {
    const frames = this.page.frames()
    const parts = await Promise.all(frames.map(async (frame, index) => {
      const text = await Promise.race([frame._call('function(o) { return this.snapshot(o) }', [{ value: { refs: 'usable', ...options } }], true, deadline(5000, 5000)).then(({ value }) => String(value)), sleep(5000).then(() => '')]).catch(() => '')
      if (!index) return text
      return text && `- frame ${JSON.stringify(frame.name() || frame.url())}:\n${text.replaceAll('[ref=', `[ref=f${index}`).split('\n').map((line) => `  ${line}`).join('\n')}`
    }))
    return parts.filter(Boolean).join('\n')
  }
  /** What an action did: where the page is now, what changed on it, and what went wrong. */
  private async report(done: string, flags: Flags, whole = false): Promise<Reply> {
    if (whole || this.page.url() !== this.shownUrl) await this.arrived(Math.min(5000, milliseconds(flags.timeout, 5000)))
    const lines = [done]
    const page = this.page
    const title = await page.title().catch(() => '')
    const url = page.url()
    const moved = url !== this.shownUrl
    // A link to a place on the same page changes the address and nothing else.
    const turned = url.split('#')[0] !== this.shownUrl.split('#')[0]
    if (moved && !whole) lines.push(`now at ${url}`)
    if (title && (whole || title !== this.shownTitle)) lines.push(`${whole ? 'title' : 'title is now'}: ${title}`)
    this.shownUrl = url
    this.shownTitle = title
    const from = whole || turned ? undefined : this.top
    const view = await page.mainFrame()._call('function(from, jumped) { return this.view(from, jumped) }', [{ value: from }, { value: moved && !turned }], true, deadline(5000, 5000)).then(({ value }) => value as { top: number; height: number; heading?: string; blocked?: string }, () => undefined)
    const jump = view && from !== undefined ? view.top - from : 0
    this.top = view?.top
    const far = Math.abs(jump) > (view?.height ?? 0) / 2
    if (far) lines.push(`the page scrolled ${Math.abs(jump)} px ${jump > 0 ? 'down' : 'up'}${view?.heading ? `, to "${view.heading}"` : ''}`)
    if (view?.blocked && (whole || view.blocked !== this.blocked)) lines.push(view.blocked)
    this.blocked = view?.blocked
    if (!flags.quiet) {
      const before = this.outline
      const after = await this.read()
      this.outline = after
      this.seen = [...this.seen.slice(-4), { done, text: after, at: Date.now() }]
      if (whole || turned || !before) lines.push('', list(after, flags.all ? Infinity : 160))
      else {
        const changes = difference(before, after)
        if (!changes.length) { if (!far) lines.push('nothing changed on the page') }
        else if (changes.length > after.split('\n').length * 0.8) lines.push('', list(after, flags.all ? Infinity : 160))
        else lines.push('changed:', list(changes.join('\n'), flags.all ? Infinity : 80))
      }
    }
    if (this.notes.length) lines.push('', ...this.notes.splice(0).map((note) => `! ${note}`))
    else if (whole) lines.push('', 'no console errors, no failed requests')
    return { text: lines.join('\n') }
  }

  // ---- finding things

  /** `e12` from the outline, a CSS or XPath selector, or the words on or beside the control. */
  private async find(target: string | undefined, flags: Flags, kind: 'use' | 'fill' | 'any' = 'use'): Promise<Locator> {
    if (!target) throw new Error('Name a target: a ref like e12, a label like "Save", or a CSS selector')
    const ref = /^(?:f(\d+))?(e\d+)$/.exec(target)
    if (ref) {
      const frame = this.page.frames()[Number(ref[1] ?? 0)]
      const found = frame?.locator(`aria-ref=${ref[2]}`)
      if (!found || !(await found.count().catch(() => 0))) throw new Error(`${target} is not on the page any more. Run look for the current refs.`)
      return found
    }
    if (/^([#.[]|\/\/|css=|xpath=|text=|role=|[a-z][\w-]*([#.[:]|\s*>))|>>/.test(target)) return this.page.locator(target)
    const page = this.page
    const roles = kind === 'fill' ? ['textbox', 'searchbox', 'combobox', 'spinbutton', 'slider'] : ['button', 'link', 'tab', 'menuitem', 'checkbox', 'radio', 'switch', 'option', 'menuitemcheckbox', 'menuitemradio', 'textbox', 'searchbox', 'combobox', 'slider', 'spinbutton', 'treeitem', 'row', 'heading', 'img', 'dialog', 'region']
    const limit = Date.now() + milliseconds(flags.timeout, 5000)
    for (;;) {
      for (const exact of [true, false]) {
        const ways = page.frames().flatMap((frame) => [...roles.map((role) => frame.getByRole(role as any, { name: target, exact })), frame.getByLabel(target, { exact }), frame.getByPlaceholder(target, { exact }), ...(kind === 'fill' ? [] : [frame.getByText(target, { exact }), frame.getByTestId(target)])])
        for (const way of ways) {
          const seen = way.filter({ visible: true })
          const count = await seen.count().catch(() => 0)
          if (count === 1) return seen
          if (count > 1) {
            const refs = await Promise.all((await seen.all()).slice(0, 6).map(async (one) => `${await this.refOf(one)} ${(await one.ariaSnapshot().catch(() => '')).split('\n')[0]!.replace(/^- /, '').slice(0, 90)}`))
            throw new Error(`"${target}" fits ${count} things on the page. Use one of these refs:\n${refs.map((one) => `  ${one}`).join('\n')}`)
          }
        }
      }
      // On a page that has been still for a while the name is wrong, and waiting longer won't make it right.
      if (Date.now() > limit || (flags.timeout === undefined && await this.atRest())) throw new Error(`Nothing on the page is called "${target}".\n\n${list(await this.read(), 60)}`)
      await sleep(50)
    }
  }
  /** What `look` calls it: `e12`, or `f1e3` for something in the page's first iframe. */
  private async refOf(locator: Locator) {
    const { value, frame } = await locator._ask<string | null>('refFor', () => [], deadline(2000, 2000))
    const index = this.page.frames().indexOf(frame)
    return value === null ? '?' : `${index > 0 ? `f${index}` : ''}${value}`
  }
  private async code(locator: Locator) {
    const own = await locator.toCode({ timeout: 5000 }).catch(() => String(locator))
    let inside = ''
    for (let frame = locator._frame; frame.parentFrame(); frame = frame.parentFrame()!) {
      const index = await (await frame.frameElement()).evaluate((element: any) => [...element.ownerDocument.querySelectorAll('iframe')].indexOf(element))
      inside = `frameLocator('iframe').nth(${index}).${inside}`
    }
    return inside + own
  }

  /** Runs one action, writes it into the test, and says what it did. */
  private async act(call: Call, say: string, kind: 'use' | 'fill' | 'any', work: (locator: Locator) => Promise<unknown>, line: (code: string) => string): Promise<Reply> {
    const locator = await this.find(call.args[0], call.flags, kind)
    const code = await this.code(locator)
    if (call.flags.accept !== undefined || call.flags.dismiss) {
      this.answer = { accept: !call.flags.dismiss, text: typeof call.flags.accept === 'string' ? call.flags.accept : undefined }
      this.write(`page.once('dialog', (dialog) => dialog.${this.answer.accept ? `accept(${this.answer.text === undefined ? '' : js(this.answer.text)})` : 'dismiss()'})`)
    }
    try {
      if (!this.outline) this.outline = await this.read()
      await work(locator)
      this.write(`await page.${line(code)}`)
      await this.quiet()
    } finally { this.answer = undefined }
    return this.report(`${say} ${code.replace(/^getByRole\('(\w+)', \{ name: '(.*)', exact: true \}\)$/, '$1 "$2"')}`, call.flags)
  }

  // ---- the commands

  async run(call: Call): Promise<Reply> {
    if (call.name === 'open') return this.open(call)
    if (call.name === 'proof') return proof(call)
    if (!this.opened) throw new Error('No page is open. Start with: bonker open <url>')
    let over = false
    // A page that is being left for another may take its time.
    try { return await Promise.race([this.perform(call), this.frozen(() => over, ['goto', 'back', 'reload'].includes(call.name) ? 30_000 : 10_000)]) } finally { over = true }
  }
  private async perform(call: Call): Promise<Reply> {
    const { name, args, flags, cwd } = call
    // Without one the context's own limit counts, and a wait on a page that has come to rest ends sooner.
    const timeout = flags.timeout === undefined ? undefined : milliseconds(flags.timeout, 10_000)
    const page = this.page
    switch (name) {
      case 'goto': return this.travel(args[0] ?? '', cwd, flags)
      case 'back': await page.goBack(); this.write('await page.goBack()'); await this.quiet(); return this.report('went back', flags, true)
      case 'reload': await page.reload(); this.write('await page.reload()'); await this.quiet(); return this.report('reloaded', flags, true)
      case 'look': {
        if (args[0]) { const locator = await this.find(args[0], flags, 'any'); return { text: list(await locator.ariaSnapshot({ mode: 'ai' }), flags.all ? Infinity : 200) } }
        return this.report(`at ${page.url()}`, flags, true)
      }
      case 'text': return { text: list(await (args[0] ? await this.find(args[0], flags, 'any') : page.locator('body')).innerText(), flags.all ? Infinity : 300) }
      case 'click': return this.act(call, 'clicked', 'use', (locator) => locator.click({ timeout, button: flags.right ? 'right' : 'left', modifiers: typeof flags.with === 'string' ? (flags.with.split('+') as Modifier[]) : undefined }), (code) => `${code}.click(${flags.right ? "{ button: 'right' }" : typeof flags.with === 'string' ? `{ modifiers: [${flags.with.split('+').map(js).join(', ')}] }` : ''})`)
      case 'dblclick': return this.act(call, 'double-clicked', 'use', (locator) => locator.dblclick({ timeout }), (code) => `${code}.dblclick()`)
      case 'tap': return this.act(call, 'tapped', 'use', (locator) => locator.tap({ timeout }), (code) => `${code}.tap()`)
      case 'hover': return this.act(call, 'hovering over', 'use', (locator) => locator.hover({ timeout }), (code) => `${code}.hover()`)
      case 'focus': return this.act(call, 'focused', 'use', (locator) => locator.focus({ timeout }), (code) => `${code}.focus()`)
      case 'check': return this.act(call, 'checked', 'use', (locator) => locator.check({ timeout }), (code) => `${code}.check()`)
      case 'uncheck': return this.act(call, 'unchecked', 'use', (locator) => locator.uncheck({ timeout }), (code) => `${code}.uncheck()`)
      case 'fill': { const value = args.slice(1).join(' '); return this.act(call, `put ${JSON.stringify(value)} in`, 'fill', (locator) => locator.fill(value, { timeout }), (code) => `${code}.fill(${js(value)})`) }
      case 'select': { const values = args.slice(1); return this.act(call, `chose ${values.join(', ')} in`, 'fill', (locator) => locator.selectOption(values, { timeout }), (code) => `${code}.selectOption(${values.length === 1 ? js(values[0]!) : `[${values.map(js).join(', ')}]`})`) }
      case 'upload': { const files = args.slice(1).map((file) => resolve(cwd, file)); for (const file of files) if (!existsSync(file)) throw new Error(`No such file: ${file}`); return this.act(call, `gave ${files.map((file) => basename(file)).join(', ')} to`, 'any', (locator) => locator.setInputFiles(files, { timeout }), (code) => `${code}.setInputFiles([${args.slice(1).map(js).join(', ')}])`) }
      case 'drag': {
        const by = typeof flags.by === 'string' ? flags.by.split(',').map(Number) : undefined
        if (by) return this.act(call, `dragged by ${by.join(', ')}`, 'any', async (locator) => { await locator.hover({ timeout }); const box = (await locator.boundingBox())!; const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + by[0]!, y + (by[1] ?? 0), { steps: 12 }); await page.mouse.up() }, (code) => `${code}.hover()\n  await page.mouse.down()\n  { const box = (await page.${code}.boundingBox())!; await page.mouse.move(box.x + box.width / 2 + ${by[0]}, box.y + box.height / 2 + ${by[1] ?? 0}, { steps: 12 }) }\n  await page.mouse.up()`)
        const to = await this.find(args[1], flags, 'any')
        const there = await this.code(to)
        return this.act(call, 'dragged', 'any', (locator) => locator.dragTo(to, { timeout }), (code) => `${code}.dragTo(page.${there})`)
      }
      case 'press': case 'type': {
        const text = args.join(' ')
        if (!text) throw new Error(`${name} needs ${name === 'press' ? 'a key, such as Enter or Control+K' : 'some text'}`)
        if (!this.outline) this.outline = await this.read()
        if (flags.accept !== undefined || flags.dismiss) this.answer = { accept: !flags.dismiss, text: typeof flags.accept === 'string' ? flags.accept : undefined }
        try {
          if (name === 'press') for (const key of args) await page.keyboard.press(key)
          else await page.keyboard.type(text)
          this.write(...(name === 'press' ? args.map((key) => `await page.keyboard.press(${js(key)})`) : [`await page.keyboard.type(${js(text)})`]))
          await this.quiet()
        } finally { this.answer = undefined }
        return this.report(`${name === 'press' ? 'pressed' : 'typed'} ${text}`, flags)
      }
      case 'scroll': {
        if (args[0] && !/^-?\d+$/.test(args[0]) && !['down', 'up', 'top', 'bottom'].includes(args[0])) return this.act(call, 'scrolled to', 'any', (locator) => locator.scrollIntoViewIfNeeded({ timeout }), (code) => `${code}.scrollIntoViewIfNeeded()`)
        const height = page.viewportSize()?.height ?? 800
        const by = args[0] === 'up' ? -height * 0.8 : args[0] === 'top' ? -1e6 : args[0] === 'bottom' ? 1e6 : !args[0] || args[0] === 'down' ? height * 0.8 : Number(args[0])
        const view = page.viewportSize()!
        await page.mouse.move(view.width / 2, view.height / 2)
        await page.mouse.wheel(0, by)
        this.write(`await page.mouse.move(${view.width / 2}, ${view.height / 2})`, `await page.mouse.wheel(0, ${by})`)
        await sleep(120)
        await this.quiet()
        return this.report(`scrolled ${args[0] ?? 'down'}, now at ${await page.evaluate(() => `${Math.round(scrollY)} of ${document.documentElement.scrollHeight - innerHeight}`)}`, flags)
      }
      case 'expect': return this.check(call)
      case 'wait': {
        if (/^\d+(ms|s)?$/.test(args[0] ?? '')) { await sleep(milliseconds(args[0], 0)); return this.report(`waited ${args[0]}`, flags) }
        await page.getByText(args.join(' ')).first().waitFor({ timeout: timeout ?? 10_000 })
        this.write(`await expect(page.getByText(${js(args.join(' '))}).first()).toBeVisible()`)
        return this.report(`"${args.join(' ')}" is on the page`, flags)
      }
      case 'shot': return this.shot(call)
      case 'track': return this.track(call)
      case 'film': return this.film(call)
      case 'eval': { const value = await page.evaluate(args.join(' ')); return { text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) ?? 'undefined' } }
      case 'size': { if (args[0]) await page.setViewportSize(size(args[0])); const now = page.viewportSize()!; if (args[0]) this.write(`await page.setViewportSize({ width: ${now.width}, height: ${now.height} })`); await this.quiet(300); return args[0] ? this.report(`the window is ${now.width}x${now.height}`, flags) : { text: `${now.width}x${now.height}` } }
      case 'dark': case 'light': await page.emulateMedia({ colorScheme: name }); this.write(`await page.emulateMedia({ colorScheme: '${name}' })`); await this.quiet(300); return { text: `the page now sees a ${name} system` }
      case 'tabs': return { text: (await Promise.all(this.pages.map(async (one, index) => `${one === page ? '>' : ' '} ${index + 1} ${await one.title().catch(() => '')} ${one.url()}`))).join('\n') }
      case 'tab': { const next = this.pages[Number(args[0]) - 1]; if (!next) throw new Error(`There is no tab ${args[0]}. ${this.pages.length} open.`); this.page = next; const known = `tab${args[0]}`; if (args[0] === '1') this.who = 'page'; else { this.who = known; if (!this.script.some((line) => line.startsWith(`const ${known} `))) this.script.push(`await expect.poll(() => page.context().pages().length).toBeGreaterThan(${Number(args[0]) - 1})`, `const ${known} = page.context().pages()[${Number(args[0]) - 1}]!`) } await next.bringToFront(); await next.waitForLoadState('domcontentloaded').catch(() => {}); return this.report(`on tab ${args[0]}: ${next.url()}`, flags, true) }
      case 'login': { const path = resolve(cwd, args[0] ?? 'login.json'); await mkdir(dirname(path), { recursive: true }); await this.context.storageState({ path }); return { text: `saved cookies and storage to ${path}\nIt can sign in as you, so keep it out of git. Use it with: bonker open <url> --login ${args[0] ?? 'login.json'}` } }
      case 'save': return this.save(call)
      default: throw new Error(`There is no command called ${name}. Run bonker --help.`)
    }
  }

  /** Says when a text was on the page after an earlier action. A message that lasts a second is often gone
   *  before the next command. */
  private gone(text: string | undefined): string {
    const plain = (value: string) => value.replace(/\s+/g, ' ').toLowerCase()
    const last = text && this.seen.findLast((one) => plain(one.text).includes(plain(text)))
    return last ? `\n${JSON.stringify(text)} was there ${Math.round((Date.now() - last.at) / 1000)} s ago, right after this: ${last.done}. It has gone since.\nTo check something short-lived, send both commands at once: bonker do '<the action>' 'expect ${JSON.stringify(text)}'\n` : ''
  }

  /** expect "Paid by Alex" | expect <target> <text> | expect <target> --hidden, --count 3, --value x, --focused … */
  private async check({ args, flags }: Call): Promise<Reply> {
    const timeout = milliseconds(flags.timeout, 5000)
    const options = { timeout }
    const wrong = async (work: Promise<unknown>) => { try { await work } catch (error) { throw new Error(`${(error as Error).message}\n${flags.gone || flags.hidden ? '' : this.gone(args.length > 1 ? args.slice(1).join(' ') : args[0])}\n${list(await this.read(), 60)}`) } }
    if (flags.url !== undefined) { await wrong(expect(this.page).toHaveURL(new RegExp(String(flags.url).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), options)); this.write(`await expect(page).toHaveURL(new RegExp(${js(String(flags.url).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))}))`); return { text: `yes: the address has ${flags.url}` } }
    const words = args[0] ?? ''
    if (flags.gone || flags.hidden) {
      const ref = /^(f\d+)?e\d+$/.test(words)
      const locator = ref ? await this.find(words, flags, 'any').catch(() => this.page.locator('bonker-none')) : /^[#.[]/.test(words) ? this.page.locator(words) : this.page.getByText(words, { exact: Boolean(flags.exact) })
      await wrong(expect(locator.filter({ visible: true })).toHaveCount(0, options))
      this.write(`await expect(page.${ref ? await this.code(locator) : /^[#.[]/.test(words) ? `locator(${js(words)})` : `getByText(${js(words)})`}.filter({ visible: true })).toHaveCount(0)`)
      return { text: `yes: ${JSON.stringify(words)} is not showing` }
    }
    const asks = ['count', 'value', 'checked', 'focused', 'disabled', 'enabled'].find((name) => flags[name] !== undefined)
    if (args.length === 1 && !asks && !/^([#.[]|(f\d+)?e\d+$)/.test(words)) {
      const inFrame = (index: number) => this.page.frames()[index]!.getByText(words, { exact: Boolean(flags.exact) }).filter({ visible: true }).first()
      let index = 0
      // Any frame may be the one that says it. With a single frame the page itself does the waiting.
      for (const end = Date.now() + timeout; this.page.frames().length > 1 && Date.now() < end; await sleep(50)) { const found = await Promise.all(this.page.frames().map((_, i) => inFrame(i).count().catch(() => 0))); index = Math.max(0, found.findIndex(Boolean)); if (found.some(Boolean)) break }
      const locator = inFrame(index)
      await wrong(expect(locator).toBeVisible(index || this.page.frames().length > 1 ? { timeout: 100 } : options))
      const inside = (await this.code(this.page.frames()[index]!.locator('body'))).replace(/(^|\.)(?:locator|getBy)\w*\((?:'(?:[^'\\]|\\.)*'|[^)])*\)$/, '$1')
      this.write(`await expect(page.${inside}getByText(${js(words)}${flags.exact ? ', { exact: true }' : ''}).filter({ visible: true }).first()).toBeVisible()`)
      return { text: `yes: ${JSON.stringify(words)} is on the page` }
    }
    const locator = asks === 'count' && /^[#.[a-z]/.test(words) && !/^e\d+$/.test(words) ? this.page.locator(words) : await this.find(words, flags, asks === 'value' ? 'fill' : 'any')
    const code = asks === 'count' ? `locator(${js(words)})` : await this.code(locator)
    const add = (line: string) => this.write(`await expect(page.${code}).${line}`)
    if (asks === 'count') { await wrong(expect(locator).toHaveCount(Number(flags.count), options)); add(`toHaveCount(${flags.count})`); return { text: `yes: there are ${flags.count}` } }
    if (asks === 'value') { await wrong(expect(locator).toHaveValue(String(flags.value), options)); add(`toHaveValue(${js(String(flags.value))})`); return { text: `yes: it holds ${JSON.stringify(flags.value)}` } }
    if (asks === 'checked') { await wrong(expect(locator).toBeChecked(options)); add('toBeChecked()'); return { text: 'yes: it is checked' } }
    if (asks === 'focused') { await wrong(expect(locator).toBeFocused(options)); add('toBeFocused()'); return { text: 'yes: it has the focus' } }
    if (asks === 'disabled') { await wrong(expect(locator).toBeDisabled(options)); add('toBeDisabled()'); return { text: 'yes: it is disabled' } }
    if (asks === 'enabled') { await wrong(expect(locator).toBeEnabled(options)); add('toBeEnabled()'); return { text: 'yes: it is enabled' } }
    if (args[1] === undefined) { await wrong(expect(locator).toBeVisible(options)); add('toBeVisible()'); return { text: 'yes: it is showing' } }
    const text = args.slice(1).join(' ')
    if (flags.exact) { await wrong(expect(locator).toHaveText(text, options)); add(`toHaveText(${js(text)})`) } else { await wrong(expect(locator).toContainText(text, options)); add(`toContainText(${js(text)})`) }
    return { text: `yes: it says ${JSON.stringify(text)}` }
  }

  private async shot({ args, flags, cwd }: Call): Promise<Reply> {
    const file = args.find((arg) => /\.(png|jpe?g|webp)$/i.test(arg))
    const target = args.find((arg) => arg !== file)
    const path = resolve(cwd, file ?? 'shot.png')
    // Animations go to their last frame first, then layout and images come to rest, so a picture never
    // shows a menu halfway open. `--live` takes the page as it is this instant.
    let note = ''
    if (!flags.live) await this.page.settled({ timeout: milliseconds(flags.timeout, 3000), skipMotion: true }).catch(() => { note = '\nthe page was still moving when this was taken' })
    await mkdir(dirname(path), { recursive: true })
    const scale = flags.scale === '1' ? 'css' as const : undefined
    if (target) await (await this.find(target, flags, 'any')).screenshot({ path, scale })
    else await this.page.screenshot({ path, scale, fullPage: Boolean(flags.full) })
    return { text: `saved ${path}${note}`, picture: path }
  }

  /** Measures a movement: track <target> [--do "click Save"] [--for 800] */
  private async track({ args, flags, cwd }: Call): Promise<Reply> {
    if (!args.length) throw new Error('track needs what to measure: bonker track "#panel" --do "click Open" --for 600')
    const duration = milliseconds(flags.for, 1000)
    const fps = Number(flags.fps ?? 60)
    // The thing measured may only appear once the action runs, so a selector isn't looked up yet.
    const targets = await Promise.all(args.map((arg) => (/^([#.[]|\/\/|css=|role=|[a-z][\w-]*[#.[:])/.test(arg) ? this.page.locator(arg) : this.find(arg, flags, 'any'))))
    // What an earlier step set moving is not part of this measurement.
    if (flags.do) await this.page.settled({ timeout: 2000 }).catch(() => {})
    const during = typeof flags.do === 'string' ? await this.prepare(flags.do, flags, cwd) : undefined
    const motions = await this.page.track(targets, { during, duration, fps })
    if (typeof flags.json === 'string' || flags.json) { const path = resolve(cwd, typeof flags.json === 'string' ? flags.json : 'motion.json'); await writeFile(path, JSON.stringify(motions.map((motion, i) => ({ target: args[i], ...motion })), null, 1)); return { text: `${motions.map((motion, i) => describeMotion(args[i]!, motion, fps)).join('\n\n')}\n\nevery frame: ${path}` } }
    return { text: motions.map((motion, i) => describeMotion(args[i]!, motion, fps)).join('\n\n') }
  }
  /** Finds a step's target now, so that running it later costs no time. */
  private async prepare(step: string, flags: Flags, cwd: string): Promise<(page?: Page) => Promise<unknown>> {
    const { name, args, flags: own } = parse(words(step))
    const at = { ...flags, ...own }
    if (['click', 'hover', 'dblclick', 'tap', 'focus', 'check', 'uncheck'].includes(name)) { const locator = await this.find(args[0], at); return () => (locator as any)[name]() }
    if (name === 'fill') { const locator = await this.find(args[0], at, 'fill'); return () => locator.fill(args.slice(1).join(' ')) }
    if (name === 'press') return async () => { for (const key of args) await this.page.keyboard.press(key) }
    if (name === 'type') return () => this.page.keyboard.type(args.join(' '))
    if (name === 'eval') return () => this.page.evaluate(args.join(' '))
    void cwd
    throw new Error(`--do can click, dblclick, tap, hover, focus, check, uncheck, fill, press, type or eval, not ${name}`)
  }

  /** film out.mp4 --for 4s [--at "500 click Save"]… */
  private async film({ args, flags, cwd }: Call): Promise<Reply> {
    const path = resolve(cwd, args[0] ?? 'film.mp4')
    const duration = milliseconds(flags.for, 4000)
    const fps = Number(flags.fps ?? 60)
    const steps = await Promise.all(String(flags.at ?? '').split('\n').filter(Boolean).map(async (line) => {
      const [, when, step] = /^([\d.]+(?:ms|s)?)\s+(.*)$/.exec(line.trim()) ?? []
      if (!step) throw new Error(`--at takes a time and a step, such as --at "500 click Save", not "${line}"`)
      // Looked up when its moment comes, since an earlier step may be what puts it on the page.
      return { at: milliseconds(when, 0), run: async () => { await (await this.prepare(step, flags, cwd))() } }
    }))
    const began = performance.now()
    const { frames } = await this.page.film({ path, duration, fps, actions: steps, crf: flags.crf ? Number(flags.crf) : undefined, lossless: Boolean(flags.lossless) })
    const view = this.page.viewportSize()!
    const scale = await this.page.evaluate(() => devicePixelRatio)
    return { text: `saved ${path}\n${frames} frames, ${duration / 1000}s at ${fps} fps, ${view.width * scale}x${view.height * scale}, drawn in ${((performance.now() - began) / 1000).toFixed(1)}s` }
  }

  private async save({ args, flags, cwd }: Call): Promise<Reply> {
    if (!args[0]) throw new Error('save needs a file: bonker save tests/checkout.spec.ts')
    const path = resolve(cwd, args[0])
    if (existsSync(path) && !flags.force) throw new Error(`${path} is already there. Add --force to replace it.`)
    if (!this.script.some((line) => line.includes('expect('))) throw new Error('This test would check nothing. Add what has to be true first, such as: bonker expect "Saved"')
    const title = typeof flags.name === 'string' ? flags.name : basename(path, extname(path)).replace(/\.(spec|test)$/, '').replaceAll('-', ' ')
    const devicesUsed = this.useCode.some((line) => line.includes('devices['))
    const text = `import { test, expect${devicesUsed ? ', devices' : ''} } from '@playwright/test'\n\n${this.useCode.length ? `test.use({ ${this.useCode.join(', ')} })\n\n` : ''}test(${js(title)}, async ({ page }) => {\n${this.script.map((line) => `  ${line}`).join('\n')}\n})\n`
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, text)
    return { text: `saved ${path}\nrun it with: bonker test ${args[0]}\n\n${text}` }
  }
  async close() { if (this.attached) await Promise.all(this.pages.map((page) => page.close())); await this.browser?.close() }
}

/** Lines that went (-) and lines that came (+), in page order. */
export function difference(before: string, after: string): string[] {
  const [a, b] = [before.split('\n'), after.split('\n')]
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  const [left, right] = [a.slice(start, a.length - end), b.slice(start, b.length - end)]
  if (left.length * right.length > 4e6) return [...left.map((line) => `- ${line}`), ...right.map((line) => `+ ${line}`)]
  const table = Array.from({ length: left.length + 1 }, () => new Uint32Array(right.length + 1))
  for (let i = left.length - 1; i >= 0; i--) for (let j = right.length - 1; j >= 0; j--) table[i]![j] = left[i] === right[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!)
  const out: string[] = []
  let [i, j] = [0, 0]
  while (i < left.length || j < right.length) {
    if (i < left.length && j < right.length && left[i] === right[j]) { i++; j++ } else if (j >= right.length || (i < left.length && table[i + 1]![j]! >= table[i]![j + 1]!)) out.push(`- ${left[i++]!.replace(/^(\s*)- /, '$1')}`)
    else out.push(`+ ${right[j++]!.replace(/^(\s*)- /, '$1')}`)
  }
  return out
}
