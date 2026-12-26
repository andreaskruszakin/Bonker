// What a running test lends to every browser, context and wait it starts. Empty outside the runner.
import type { ContextOptions, BrowserContext } from './context.ts'
import type { LaunchOptions } from '../engine/launch.ts'

export const ambient: {
  contextOptions?: ContextOptions
  launchOptions?: LaunchOptions
  opened?: (context: BrowserContext) => void
  /** Milliseconds until the test's own limit. A wait with no limit of its own ends with the test, so it can say what it was waiting for. */
  left?: () => number
  /** Hears the address of everything a page asks for, so a run knows which source files each test loaded. */
  asked?: (context: BrowserContext, url: string) => void
} = {}
