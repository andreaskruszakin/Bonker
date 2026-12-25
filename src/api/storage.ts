import type { Page } from './page.ts'

/** `page.localStorage` and `page.sessionStorage`: what the page's own origin keeps. */
export class WebStorage {
  /** @internal */ constructor(private readonly _page: Page, private readonly _kind: 'localStorage' | 'sessionStorage') {}
  private ask<R>(fn: (arg: { kind: 'localStorage' | 'sessionStorage'; name: string; value: string }) => R, name = '', value = '') { return this._page.evaluate(fn, { kind: this._kind, name, value }) }
  async items(): Promise<{ name: string; value: string }[]> { return this.ask(({ kind }) => Object.keys(window[kind]).map((name) => ({ name, value: window[kind].getItem(name)! }))) }
  async getItem(name: string): Promise<string | null> { return this.ask(({ kind, name }) => window[kind].getItem(name), name) }
  async setItem(name: string, value: string): Promise<void> { await this.ask(({ kind, name, value }) => window[kind].setItem(name, value), name, value) }
  async removeItem(name: string): Promise<void> { await this.ask(({ kind, name }) => window[kind].removeItem(name), name) }
  async clear(): Promise<void> { await this.ask(({ kind }) => window[kind].clear()) }
}
