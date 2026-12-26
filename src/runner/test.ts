import type { Browser, BrowserType, ConnectOptions } from '../api/browser.ts'
import type { BrowserContext, ContextOptions } from '../api/context.ts'
import type { APIRequestContext } from '../api/network.ts'
import type { Page } from '../api/page.ts'
import type { LaunchOptions } from '../engine/launch.ts'
import { expect, type Expect } from './expect.ts'
import type { TestInfo, TestStepInfo } from './info.ts'
import type { playwright } from './fixtures.ts'
import { TestTypeImpl, type Suite } from './suite.ts'

export type Fixtures = ContextOptions & {
  page: Page; context: BrowserContext; browser: Browser; request: APIRequestContext; playwright: typeof playwright; browserName: 'chromium' | 'webkit' | 'firefox'; defaultBrowserType: string; launchOptions: LaunchOptions; connectOptions?: ConnectOptions; headless: boolean; channel?: string
  actionTimeout: number; navigationTimeout: number; testIdAttribute: string; contextOptions: ContextOptions; screenshot: string | object; video: string | object; trace: string | object
  /** `strict` gives every test a context the browser has just made. `auto` lets Chromium pass one on from an earlier test once it is cleared, which saves the browser from starting over. */
  isolation: 'auto' | 'strict'
}
type Body<F> = (fixtures: F, info: TestInfo) => unknown
type Details = { tag?: string | string[]; annotation?: { type: string; description?: string } | { type: string; description?: string }[]; lock?: string | string[] }
type Declare<F> = { (title: string, body?: Body<F>): void; (title: string, details: Details, body: Body<F>): void }
type Mark<F> = Declare<F> & { (): void; (condition: boolean, description?: string): void; (condition: (fixtures: F) => boolean | Promise<boolean>, description?: string): void }
type Group = { (body: () => void): void; (title: string, body: () => void): void; (title: string, details: Details, body: () => void): void }
type HookOf<F> = { (body: Body<F>): void; (title: string, body: Body<F>): void }
type FixtureValue<T, F> = T | ((fixtures: F, use: (value: T) => Promise<void>, info: TestInfo) => unknown) | [T | ((fixtures: F, use: (value: T) => Promise<void>, info: TestInfo) => unknown), { scope?: 'test' | 'worker'; auto?: boolean; option?: boolean; timeout?: number; title?: string }]
export type TestType<F = Fixtures> = Declare<F> & {
  only: Declare<F>; skip: Mark<F>; fixme: Mark<F>; fail: Mark<F> & { only: Declare<F> }; slow(condition?: boolean | ((fixtures: F) => boolean), description?: string): void; setTimeout(timeout: number): void
  beforeAll: HookOf<F>; afterAll: HookOf<F>; beforeEach: HookOf<F>; afterEach: HookOf<F>; use(options: { [K in keyof F]?: F[K] | ((fixtures: F, use: (value: F[K]) => Promise<void>, info: TestInfo) => unknown) }): void
  extend<T extends object, W extends object = {}>(fixtures: { [K in keyof (T & W)]?: FixtureValue<(T & W)[K], F & T & W> } & { [K in keyof F]?: FixtureValue<F[K], F & T & W> }): TestType<F & T & W>
  describe: Group & { only: Group; skip: Group; fixme: Group; serial: Group & { only: Group }; parallel: Group & { only: Group }; configure(options: { mode?: Suite['mode']; retries?: number; timeout?: number; lock?: string | string[] }): void }
  step: { <T>(title: string, body: (step: TestStepInfo) => T | Promise<T>, options?: { timeout?: number; box?: boolean }): Promise<T>; skip(title: string, body?: () => unknown): Promise<void> }
  info(): TestInfo; expect: Expect; abort(message?: string): never
}
export const test = new TestTypeImpl([]).test as TestType
/** One `test` with the fixtures of several. */
export function mergeTests(...tests: any[]): any { return new TestTypeImpl([...new Set(tests.flatMap((entry) => entry._type.tables))]).test }
export function mergeExpects(..._all: unknown[]): Expect { return expect }
export type { BrowserType }
