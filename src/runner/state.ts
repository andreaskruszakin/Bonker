import type { TestInfoImpl } from './info.ts'
/** What is running right now. Assertions and `test.info()` read it; only the worker sets it. */
export const state: { info?: TestInfoImpl; expect: { timeout: number; [key: string]: any } } = { expect: { timeout: 5000 } }
