import type { Page } from './page.ts'
import type { MouseButton } from '../engine/driver.ts'

type Key = { key: string; code: string; keyCode: number; text?: string; location: number }
const keys = new Map<string, Key>()
const shifted = new Map<string, Key>()
const define = (code: string, key: string, keyCode: number, options: { shift?: string; text?: string; location?: number } = {}) => {
  const entry: Key = { key, code, keyCode, text: options.text ?? (key.length === 1 ? key : undefined), location: options.location ?? 0 }
  keys.set(code, entry)
  if (!keys.has(key) || key.length === 1) keys.set(key, entry)
  if (options.shift) {
    const upper = { ...entry, key: options.shift, text: options.shift }
    shifted.set(code, upper)
    keys.set(options.shift, upper)
  }
}
for (let i = 0; i < 26; i++) { const letter = String.fromCharCode(97 + i); define(`Key${letter.toUpperCase()}`, letter, 65 + i, { shift: letter.toUpperCase() }) }
;[...')!@#$%^&*('].forEach((shift, digit) => define(`Digit${digit}`, String(digit), 48 + digit, { shift }))
for (const [code, key, shift, keyCode] of [['Backquote', '`', '~', 192], ['Minus', '-', '_', 189], ['Equal', '=', '+', 187], ['BracketLeft', '[', '{', 219], ['BracketRight', ']', '}', 221], ['Backslash', '\\', '|', 220], ['Semicolon', ';', ':', 186], ['Quote', "'", '"', 222], ['Comma', ',', '<', 188], ['Period', '.', '>', 190], ['Slash', '/', '?', 191]] as const) define(code, key, keyCode, { shift })
for (const [code, key, keyCode, location] of [['ShiftLeft', 'Shift', 16, 1], ['ShiftRight', 'Shift', 16, 2], ['ControlLeft', 'Control', 17, 1], ['ControlRight', 'Control', 17, 2], ['AltLeft', 'Alt', 18, 1], ['AltRight', 'Alt', 18, 2], ['MetaLeft', 'Meta', 91, 1], ['MetaRight', 'Meta', 92, 2]] as const) define(code, key, keyCode, { location })
for (const [key, keyCode] of [['Escape', 27], ['Tab', 9], ['CapsLock', 20], ['Backspace', 8], ['Insert', 45], ['Delete', 46], ['Home', 36], ['End', 35], ['PageUp', 33], ['PageDown', 34], ['ArrowLeft', 37], ['ArrowUp', 38], ['ArrowRight', 39], ['ArrowDown', 40], ['ContextMenu', 93], ['Pause', 19], ['ScrollLock', 145], ['NumLock', 144], ['PrintScreen', 44]] as const) define(key, key, keyCode)
define('Enter', 'Enter', 13, { text: '\r' })
keys.set('\n', keys.get('Enter')!)
keys.set('\r', keys.get('Enter')!)
define('Space', ' ', 32)
for (let i = 1; i <= 12; i++) define(`F${i}`, `F${i}`, 111 + i)
for (let i = 0; i < 10; i++) keys.set(`Numpad${i}`, { key: String(i), code: `Numpad${i}`, keyCode: 96 + i, text: String(i), location: 3 })
for (const [name, key, keyCode] of [['Multiply', '*', 106], ['Add', '+', 107], ['Subtract', '-', 109], ['Decimal', '.', 110], ['Divide', '/', 111]] as const) keys.set(`Numpad${name}`, { key, code: `Numpad${name}`, keyCode, text: key, location: 3 })
keys.set('NumpadEnter', { key: 'Enter', code: 'NumpadEnter', keyCode: 13, text: '\r', location: 3 })

export type Modifier = 'Alt' | 'Control' | 'ControlOrMeta' | 'Meta' | 'Shift'
const bits: Record<string, number> = { Alt: 1, Control: 2, Meta: 4, Shift: 8 }
const platformKey = (name: string) => (name === 'ControlOrMeta' ? (process.platform === 'darwin' ? 'Meta' : 'Control') : name)

export class Keyboard {
  private readonly held = new Set<string>()
  private readonly pressed = new Set<string>()
  constructor(private readonly page: Page) {}
  modifiers() { let mask = 0; for (const name of this.held) mask |= bits[name]!; return mask }

  private lookup(name: string): Key {
    const key = platformKey(name)
    const entry = (this.held.has('Shift') && shifted.get(key)) || keys.get(key)
    if (!entry) throw new Error(`Unknown key: "${name}"`)
    // Shift on a letter types the capital, whichever way the letter was named.
    return this.held.has('Shift') && entry.text ? shifted.get(entry.code) ?? entry : entry
  }
  async down(name: string) { await this.page._inOrder(); await this.lower(name) }
  async up(name: string) { await this.page._inOrder(); await this.lift(name) }
  private async lower(name: string) {
    const entry = this.lookup(name)
    const repeat = this.pressed.has(entry.code)
    this.pressed.add(entry.code)
    if (bits[entry.key]) this.held.add(entry.key)
    const blocked = [...this.held].some((modifier) => modifier !== 'Shift')
    await this.page.driver.key({ type: 'down', ...entry, text: blocked ? undefined : entry.text, modifiers: this.modifiers(), repeat })
  }
  private async lift(name: string) {
    const entry = this.lookup(name)
    if (bits[entry.key]) this.held.delete(entry.key)
    this.pressed.delete(entry.code)
    await this.page.driver.key({ type: 'up', ...entry, modifiers: this.modifiers(), repeat: false })
  }
  async press(combo: string, options: { delay?: number } = {}, _own = false) {
    await this.page.beforeInput(_own)
    const tab = /(^|\+)Tab$/.test(combo)
    if (tab || this.tabbed) await this.page.focusLanded()
    // Enter and Space act on what the keys before them showed, such as the row an arrow has just highlighted.
    if (/(^|\+)(Enter|NumpadEnter|Space| )$/.test(combo)) await this.page.answered()
    this.tabbed = tab
    await this.strike(combo, options)
    // A key that can scroll or close something shows that in a frame, whatever the page has set for later.
    await this.page.afterInput(/(^|\+)(Escape|Page(Up|Down)|Home|End|Arrow\w+|Space| )$/.test(combo) ? 60 : 20)
  }
  /** Whether the last key was Tab, and the page may still be moving the focus. */
  private tabbed = false
  private async strike(combo: string, options: { delay?: number }) {
    const parts: string[] = []
    let part = ''
    for (const char of combo) { if (char === '+' && part) { parts.push(part); part = '' } else part += char }
    parts.push(part)
    const last = parts.pop()!
    for (const name of parts) await this.lower(name)
    if (options.delay) { await this.lower(last); await new Promise((resolve) => setTimeout(resolve, options.delay)); await this.lift(last) } else await Promise.all([this.lower(last), this.lift(last)])
    for (const name of parts.reverse()) await this.lift(name)
  }
  async type(text: string, options: { delay?: number } = {}, _own = false) {
    await this.page.beforeInput(_own)
    if (this.tabbed) await this.page.focusLanded()
    this.tabbed = false
    for (const char of text) {
      if (keys.has(char)) await this.strike(char, options)
      else {
        if (options.delay) await new Promise((resolve) => setTimeout(resolve, options.delay))
        await this.insertText(char)
      }
    }
    await this.page.afterInput()
  }
  async insertText(text: string) { await this.page._inOrder(); await this.page.driver.insertText(text) }
  async hold(modifiers: readonly Modifier[]) {
    const wanted = new Set(modifiers.map(platformKey))
    const before = [...this.held]
    for (const name of before) if (!wanted.has(name)) await this.up(name)
    for (const name of wanted) if (!this.held.has(name)) await this.down(name)
    return before as Modifier[]
  }
}

export type ClickOptions = { button?: MouseButton; clickCount?: number; delay?: number }
export class Mouse {
  x = 0
  y = 0
  private readonly buttons = new Set<MouseButton>()
  private last: MouseButton | 'none' = 'none'
  constructor(private readonly page: Page) {}
  private mask() { return (this.buttons.has('left') ? 1 : 0) | (this.buttons.has('right') ? 2 : 0) | (this.buttons.has('middle') ? 4 : 0) }

  /** A page can tell how long a press takes to follow the pointer. So what has to be waited for in a new page is
   *  waited for here, before the pointer gets there, and a press right after it has nothing left to wait for. */
  async move(x: number, y: number, options: { steps?: number } = {}) {
    await this.page.beforeInput()
    await this.glide(x, y, options)
  }
  private async glide(x: number, y: number, { steps = 1 }: { steps?: number } = {}) {
    const from = { x: this.x, y: this.y }
    this.x = x
    this.y = y
    for (let i = 1; i <= steps; i++) {
      await this.page.driver.mouse('move', from.x + (x - from.x) * (i / steps), from.y + (y - from.y) * (i / steps), this.last, this.mask(), this.page.keyboard.modifiers(), 0)
      // With a button held, the first move is what starts a drag and the last is where it lands.
      // The page gets a frame to take each one in.
      if (this.buttons.size && (i === 1 || i === steps)) await this.page.nextFrame()
    }
  }
  async down({ button = 'left', clickCount = 1 }: ClickOptions = {}) {
    await this.page.beforeInput()
    await this.page._reached(this.x, this.y)
    this.buttons.add(button)
    this.last = button
    await this.page.driver.mouse('down', this.x, this.y, button, this.mask(), this.page.keyboard.modifiers(), clickCount)
    await this.page.afterInput()
  }
  async up({ button = 'left', clickCount = 1 }: ClickOptions = {}) {
    await this.page._inOrder()
    this.buttons.delete(button)
    this.last = 'none'
    await this.page.driver.mouse('up', this.x, this.y, button, this.mask(), this.page.keyboard.modifiers(), clickCount)
    await this.page.afterInput()
  }
  /** Move, press and release leave in one burst: the browser keeps their order. */
  async click(x: number, y: number, { button = 'left', clickCount = 1, delay }: ClickOptions = {}, _own = false) {
    await this.page.beforeInput(_own)
    if (!_own) await this.page._reached(x, y)
    if (delay) {
      await this.move(x, y)
      for (let count = 1; count <= clickCount; count++) { await this.down({ button, clickCount: count }); await new Promise((resolve) => setTimeout(resolve, delay)); await this.up({ button, clickCount: count }); if (count < clickCount) await new Promise((resolve) => setTimeout(resolve, delay)) }
      return
    }
    const { driver, keyboard } = this.page
    const jobs: Promise<void>[] = [this.glide(x, y)]
    for (let count = 1; count <= clickCount; count++) {
      this.buttons.add(button)
      jobs.push(driver.mouse('down', x, y, button, this.mask(), keyboard.modifiers(), count))
      this.buttons.delete(button)
      jobs.push(driver.mouse('up', x, y, button, this.mask(), keyboard.modifiers(), count))
    }
    await Promise.all(jobs)
    await this.page.afterInput()
  }
  async dblclick(x: number, y: number, options: ClickOptions = {}) { await this.click(x, y, { ...options, clickCount: 2 }) }
  async wheel(deltaX: number, deltaY: number) {
    await this.page._inOrder()
    await this.page.driver.wheel(this.x, this.y, deltaX, deltaY, this.page.keyboard.modifiers())
    await this.page.afterInput(500)
  }
}
export class Touchscreen {
  constructor(private readonly page: Page) {}
  async tap(x: number, y: number) {
    if (!this.page.hasTouch()) throw new Error('hasTouch must be enabled on the browser context before using the touchscreen.')
    await this.page.beforeInput()
    await this.page._reached(x, y)
    await this.page.driver.tap(x, y, this.page.keyboard.modifiers())
    await this.page.afterInput()
  }
}
