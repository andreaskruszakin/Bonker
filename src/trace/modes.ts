/** What can be recorded, with Playwright's names. */
export type TraceOptions = { screenshots: boolean; snapshots: boolean; sources: boolean; attachments: boolean }
export const modes = ['off', 'on', 'retain-on-failure', 'on-first-retry', 'on-all-retries', 'retain-on-first-failure', 'retain-on-failure-and-retries'] as const
export type TraceMode = (typeof modes)[number]

/** Reads `use.trace`, a mode or an object with one in it. */
export function readTrace(value: unknown): { mode: TraceMode; options: TraceOptions } | undefined {
  const given = typeof value === 'object' && value ? (value as { mode?: string } & Partial<TraceOptions>) : { mode: value as string | undefined }
  const mode = (given.mode === 'retry-with-trace' ? 'on-first-retry' : given.mode ?? 'off') as TraceMode
  if (mode === 'off') return
  if (!modes.includes(mode)) throw new Error(`trace: '${mode}' is not a mode. Use one of ${modes.join(', ')}.`)
  return { mode, options: { screenshots: true, snapshots: true, sources: true, attachments: true, ...given } }
}
export const records = (mode: TraceMode, retry: number) =>
  mode === 'on-first-retry' ? retry === 1 : mode === 'on-all-retries' ? retry > 0 : mode === 'retain-on-first-failure' ? retry === 0 : mode !== 'off'
/** Whether a finished recording is worth a file. */
export const keeps = (mode: TraceMode, retry: number, failed: boolean) =>
  failed || !(mode === 'retain-on-failure' || mode === 'retain-on-first-failure' || (mode === 'retain-on-failure-and-retries' && retry === 0))
