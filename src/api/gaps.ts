// Turns everything Playwright has and Bonker doesn't into an error that says so. The table comes from
// scripts/compare-playwright.mjs, which reads both sets of types, so a gap can't be forgotten here:
// a method that is missing throws when it is called, and an option that would do nothing throws when
// it is given.
import table from './missing.json'
import { Browser, BrowserType } from './browser.ts'
import { BrowserContext, Download } from './context.ts'
import { Clock } from './clock.ts'
import { Frame } from './frame.ts'
import { ElementHandle, JSHandle } from './handle.ts'
import { FrameLocator, Locator } from './locator.ts'
import { APIRequestContext, APIResponse, Request, Response, Route, WebSocket } from './network.ts'
import { ConsoleMessage, Dialog, FileChooser, Page } from './page.ts'
import { Video } from './video.ts'
import { Worker } from './worker.ts'
import { Keyboard, Mouse, Touchscreen } from './input.ts'
import { refuse, type Gap } from './refuse.ts'

const missing = table as Record<string, Gap | undefined>
const classes = { Page, Frame, Locator, FrameLocator, ElementHandle, JSHandle, BrowserContext, Browser, BrowserType, Request, Response, Route, WebSocket, APIRequestContext, APIResponse, ConsoleMessage, Dialog, FileChooser, Download, Video, Clock, Keyboard, Mouse, Touchscreen, Worker }

for (const [name, type] of Object.entries(classes)) {
  const gap = missing[name]
  if (!gap) continue
  const subject = name.startsWith('API') ? name : name[0]!.toLowerCase() + name.slice(1)
  const target = type.prototype as Record<string, any>
  const explain = (member: string) => new Error(`${subject}.${member} is part of Playwright that Bonker does not have yet`)
  for (const member of gap.members) if (!(member in target)) Object.defineProperty(target, member, { configurable: true, writable: true, value: () => { throw explain(member) } })
  for (const member of gap.properties) if (!(member in target)) Object.defineProperty(target, member, { configurable: true, get: () => { throw explain(member) } })
  for (const [member, places] of Object.entries(gap.options)) {
    const given = target[member] as ((...args: unknown[]) => unknown) | undefined
    if (!given) continue
    Object.defineProperty(target, member, {
      configurable: true, writable: true, value: function (this: unknown, ...args: unknown[]) {
        try { refuse(`${subject}.${member}`, places, args) } catch (error) { return Promise.reject(error) }
        return given.apply(this, args)
      },
    })
  }
}
