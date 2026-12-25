// Names the curve behind a set of measured positions: an easing the way CSS writes it, or a spring.
export type Point = { t: number; p: number }
export type Curve = { kind: 'linear' | 'bezier' | 'spring'; css: string; error: number; overshoot: number; spring?: { stiffness: number; damping: number; mass: 1 } }

export function bezier(x1: number, y1: number, x2: number, y2: number) {
  const at = (a: number, b: number, s: number) => 3 * (1 - s) ** 2 * s * a + 3 * (1 - s) * s * s * b + s ** 3
  return (x: number) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let low = 0
    let high = 1
    for (let i = 0; i < 40; i++) { const middle = (low + high) / 2; if (at(x1, x2, middle) < x) low = middle; else high = middle }
    return at(y1, y2, (low + high) / 2)
  }
}
/** A unit-mass spring from 0 to 1, at `t` seconds. */
export function spring(stiffness: number, damping: number, velocity = 0) {
  const natural = Math.sqrt(stiffness)
  const ratio = damping / (2 * natural)
  return (t: number) => {
    if (ratio < 1) { const wave = natural * Math.sqrt(1 - ratio * ratio); return 1 - Math.exp(-ratio * natural * t) * (((ratio * natural - velocity) / wave) * Math.sin(wave * t) + Math.cos(wave * t)) }
    if (ratio === 1) return 1 - Math.exp(-natural * t) * (1 + (natural - velocity) * t)
    const wave = natural * Math.sqrt(ratio * ratio - 1)
    return 1 - Math.exp(-ratio * natural * t) * (((ratio * natural - velocity) / wave) * Math.sinh(Math.min(wave * t, 300)) + Math.cosh(Math.min(wave * t, 300)))
  }
}
const known: Record<string, [number, number, number, number]> = { ease: [0.25, 0.1, 0.25, 1], 'ease-in': [0.42, 0, 1, 1], 'ease-out': [0, 0, 0.58, 1], 'ease-in-out': [0.42, 0, 0.58, 1] }

/** Nelder-Mead: enough for two to four numbers, and it needs no derivative. */
function minimise(cost: (v: number[]) => number, start: number[], step: number[], rounds = 220) {
  let points = [start, ...start.map((_, i) => start.map((value, j) => value + (i === j ? step[i]! : 0)))].map((v) => ({ v, c: cost(v) }))
  for (let round = 0; round < rounds; round++) {
    points.sort((a, b) => a.c - b.c)
    const worst = points.at(-1)!
    const middle = start.map((_, i) => points.slice(0, -1).reduce((sum, point) => sum + point.v[i]!, 0) / (points.length - 1))
    const move = (k: number) => { const v = middle.map((value, i) => value + k * (worst.v[i]! - value)); return { v, c: cost(v) } }
    const flip = move(-1)
    if (flip.c < points[0]!.c) { const far = move(-2); points[points.length - 1] = far.c < flip.c ? far : flip } else if (flip.c < points.at(-2)!.c) points[points.length - 1] = flip
    else { const near = move(0.5); if (near.c < worst.c) points[points.length - 1] = near; else points = points.map((point) => { const v = point.v.map((value, i) => points[0]!.v[i]! + (value - points[0]!.v[i]!) / 2); return { v, c: cost(v) } }) }
  }
  points.sort((a, b) => a.c - b.c)
  return points[0]!
}
const round = (value: number, places = 2) => Number(value.toFixed(places))

/** `points` go from 0 to 1 and stay there. `seen` is when the last visible change happened, in the
 *  same milliseconds. An ease-out looks finished before it is, so the real length is fitted as well. */
export function nameCurve(points: Point[], seen: number): Curve & { duration: number } {
  const overshoot = Math.max(0, ...points.map(({ p }) => p - 1))
  const off = (curve: (t: number) => number) => Math.sqrt(points.reduce((sum, { t, p }) => sum + (curve(t) - p) ** 2, 0) / points.length)
  const clamp = (value: number) => Math.min(1, Math.max(0, value))
  const length = (value: number) => Math.min(seen * 1.6, Math.max(seen * 0.95, value))
  const whole = (value: number) => (Math.abs(value - Math.round(value / 10) * 10) < 1.5 ? Math.round(value / 10) * 10 : Math.round(value))
  const plain: [string, (x: number) => number][] = [['linear', clamp], ...Object.entries(known).map(([name, args]): [string, (x: number) => number] => [name, bezier(...args)])]
  for (const [name, curve] of plain) {
    const best = minimise(([d]) => off((t) => curve(t / length(d!))), [seen], [seen * 0.08], 40)
    if (best.c < 0.004) return { kind: name === 'linear' ? 'linear' : 'bezier', css: name, error: best.c, overshoot, duration: whole(length(best.v[0]!)) }
  }
  const starts = [[0.2, 0.8, 0.2, 1], [0.42, 0, 0.58, 1], [0.6, 0, 0.9, 0.4], [0.3, 1.4, 0.6, 1]]
  const shaped = ([a, b, c, d]: number[], l: number) => { const shape = bezier(clamp(a!), b!, clamp(c!), d!); return off((t) => shape(t / l)) }
  // Length and shape trade off against each other, so walk the lengths first and polish the best one.
  const lengths = Array.from({ length: 14 }, (_, i) => seen * (0.97 + i * 0.045))
  const rough = starts.map((start) => ({ l: seen, ...minimise((v) => shaped(v, seen), start, [0.15, 0.15, -0.15, -0.15], 60) })).sort((x, y) => x.c - y.c)[0]!
  const near = lengths.map((l) => ({ l, ...minimise((v) => shaped(v, l), rough.v, [0.1, 0.1, -0.1, -0.1], 90) })).sort((x, y) => x.c - y.c)[0]!
  const fine = Array.from({ length: 9 }, (_, i) => near.l + (i - 4) * seen * 0.011).map((l) => ({ l, ...minimise((v) => shaped(v, l), near.v, [0.04, 0.04, -0.04, -0.04], 90) })).sort((x, y) => x.c - y.c)[0]!
  const curve = minimise((v) => shaped(v, length(v[4]!)), [...fine.v, fine.l], [0.01, 0.01, -0.01, -0.01, seen * 0.005], 300)
  const fit = [[170, 26], [400, 30], [900, 40], [120, 10]].map((start) => minimise(([k, c]) => (k! <= 1 || c! <= 0.1 ? 1e3 : off((t) => spring(k!, c!)(t / 1000))), start, [start[0]! * 0.4, start[1]! * 0.4])).sort((a, b) => a.c - b.c)[0]!
  // A bezier can imitate a calm spring closely, so a spring has to be clearly the better answer.
  if (fit.c < 0.012 && fit.c < curve.c * 0.6) { const [stiffness, damping] = fit.v; return { kind: 'spring', css: `spring (stiffness ${Math.round(stiffness!)}, damping ${round(damping!, 1)})`, error: fit.c, overshoot, spring: { stiffness: stiffness!, damping: damping!, mass: 1 }, duration: Math.round(seen) } }
  // People write 1, so a control point next to 1 is tried as 1 with the length free to follow.
  const tidy = curve.v.slice(0, 4).map((value, i) => (Math.abs(value - 1) < 0.03 ? 1 : Math.abs(value) < 0.01 ? 0 : i % 2 ? value : clamp(value)))
  const snapped = minimise(([a, c, l]) => shaped([a!, tidy[1]!, c!, tidy[3]!], length(l!)), [tidy[0]!, tidy[2]!, curve.v[4]!], [0.01, 0.01, -seen * 0.02], 120)
  const [a, b, c, d, l] = snapped.c < curve.c + 0.0008 ? [snapped.v[0]!, tidy[1]!, snapped.v[1]!, tidy[3]!, snapped.v[2]!] : curve.v
  return { kind: 'bezier', css: `cubic-bezier(${[clamp(a!), b!, clamp(c!), d!].map((value) => round(value)).join(', ')})`, error: curve.c, overshoot, duration: whole(length(l!)) }
}
