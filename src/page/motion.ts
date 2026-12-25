// Measures motion on exact times. Nothing here samples a running clock: every animation is paused
// and moved to the frame being measured, so frame 12 is the same on every machine and every run.
export type MotionSample = { t: number; x: number; y: number; width: number; height: number; opacity: number; scaleX: number; scaleY: number; rotate: number; visible: boolean; styles: Record<string, string> }
export type Declared = { name: string; delay: number; duration: number; iterations: number; easing: string }
export type TrackRequest = { times: number[]; styles?: string[] }

const film = () => {
  const control = (window as any).__bonkerClock?.film
  if (!control) throw new Error('Motion control is not on this page')
  return control as { begin(): void; seek(ms: number): Promise<boolean>; end(): void; declared(): (Declared & { target: Element | null })[] }
}

function read(element: Element | undefined, t: number, wanted: string[]): MotionSample {
  if (!element?.isConnected) return { t, x: 0, y: 0, width: 0, height: 0, opacity: 0, scaleX: 1, scaleY: 1, rotate: 0, visible: false, styles: {} }
  const { x, y, width, height } = element.getBoundingClientRect()
  let opacity = 1
  let matrix = new DOMMatrix()
  for (let node: Element | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node)
    opacity *= Number(style.opacity)
    const own = new DOMMatrix(style.transform === 'none' ? '' : style.transform)
    if (style.rotate && style.rotate !== 'none') own.multiplySelf(new DOMMatrix(`rotate(${style.rotate})`))
    if (style.scale && style.scale !== 'none') { const [sx, sy = sx] = style.scale.split(' ').map(Number); own.scaleSelf(sx, sy) }
    matrix = own.multiply(matrix)
  }
  const style = getComputedStyle(element)
  return {
    t, x, y, width, height, opacity, scaleX: Math.hypot(matrix.a, matrix.b), scaleY: Math.hypot(matrix.c, matrix.d), rotate: (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI,
    visible: style.visibility === 'visible' && width > 0 && height > 0 && opacity > 0,
    styles: Object.fromEntries(wanted.map((name) => [name, style.getPropertyValue(name)])),
  }
}

/** Moves to each time and reads the element there. `find` runs again each time, so late arrivals count. */
export async function track(find: () => Element[], { times, styles = [] }: TrackRequest) {
  const control = film()
  const samples: MotionSample[] = []
  const declared = new Map<string, Declared>()
  for (const t of times) {
    await control.seek(t)
    const element = find()[0]
    samples.push(read(element, t, styles))
    for (const { target, ...rest } of control.declared()) if (element && target && (target === element || target.contains(element))) declared.set(JSON.stringify(rest), rest)
  }
  return { samples, declared: [...declared.values()] }
}
export const filmControl = { begin: () => { film().begin(); return true }, seek: (t: number) => film().seek(t), end: () => { film().end(); return true } }
