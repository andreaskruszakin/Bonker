import table from './devices.json' with { type: 'json' }

export type Device = { userAgent: string; viewport: { width: number; height: number }; screen?: { width: number; height: number }; deviceScaleFactor: number; isMobile: boolean; hasTouch: boolean; defaultBrowserType: 'chromium' | 'webkit' | 'firefox' }
const engines = { c: 'chromium', w: 'webkit', f: 'firefox' } as const
/** Screen size, touch and user agent by device name. The measurements come from Playwright's table (Apache-2.0). */
export const devices: Record<string, Device> = {}
for (const [name, [engine, width, height, scale, mobile, touch, screenWidth, screenHeight, agent]] of Object.entries(table.devices as unknown as Record<string, [keyof typeof engines, number, number, number, number, number, number, number, number]>)) {
  devices[name] = { userAgent: table.agents[agent]!.replace('%C', '153.0.8010.12'), viewport: { width, height }, ...(screenWidth && { screen: { width: screenWidth, height: screenHeight } }), deviceScaleFactor: scale, isMobile: Boolean(mobile), hasTouch: Boolean(touch), defaultBrowserType: engines[engine] }
}
