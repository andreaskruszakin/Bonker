// Measures motion on exact times. Nothing here samples a running clock: every animation is paused
// and moved to the frame being measured, so frame 12 is the same on every machine and every run.
type Sample = { t: number; x: number; y: number; width: number; height: number; opacity: number; transform: string; visible: boolean; styles: Record<string, string> }
export type TrackOptions = { times: number[]; styles?: string[] }

const clockOf = () => (window as any).__bonkerClock as undefined | { film?: { seek(ms: number): Promise<void>; begin(): void; end(): void } }

function read(element: Element | undefined, t: number, wanted: string[]): Sample {
  if (!element?.isConnected) return { t, x: 0, y: 0, width: 0, height: 0, opacity: 0, transform: 'none', visible: false, styles: {} }
  const rect = element.getBoundingClientRect()
  const style = getComputedStyle(element)
  let opacity = 1
  for (let node: Element | null = element; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity)
  return {
    t, x: rect.x, y: rect.y, width: rect.width, height: rect.height, opacity, transform: style.transform, visible: style.visibility === 'visible' && rect.width > 0 && rect.height > 0 && opacity > 0,
    styles: Object.fromEntries(wanted.map((name) => [name, style.getPropertyValue(name)])),
  }
}

/** Moves to each time and reads the element there. `find` runs again each time, so late arrivals count. */
export async function track(find: () => Element[], { times, styles = [] }: TrackOptions) {
  const control = clockOf()?.film
  if (!control) throw new Error('Motion control is not on this page')
  control.begin()
  const samples: Sample[] = []
  for (const t of times) { await control.seek(t); samples.push(read(find()[0], t, styles)) }
  control.end()
  return samples
}
export const film = {
  begin: () => clockOf()?.film?.begin(),
  seek: async (t: number) => { await clockOf()?.film?.seek(t); return true },
  end: () => clockOf()?.film?.end(),
}
