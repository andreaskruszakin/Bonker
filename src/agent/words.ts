import type { Motion } from '../api/motion.ts'

const amount = (property: string, value: number) => (property === 'opacity' || property.startsWith('scale') ? String(Number(value.toFixed(3))) : `${Number(value.toFixed(1))}${property === 'rotate' ? '°' : 'px'}`)
/** A measured motion as a person would write it in a spec. */
export function describeMotion(name: string, { samples, moves, declared }: Motion, fps: number): string {
  const lines = [`${name}, ${samples.length} frames at ${fps} fps`]
  const first = samples.findIndex((sample) => sample.visible)
  const last = samples.findLastIndex((sample) => sample.visible)
  if (first < 0) return `${lines[0]}\n  it was never visible`
  if (first > 0) lines.push(`  appears at ${Math.round(samples[first]!.t)} ms`)
  if (last < samples.length - 1) lines.push(`  is gone at ${Math.round(samples[last + 1]!.t)} ms`)
  if (!moves.length) lines.push('  it did not move, resize or fade')
  for (const { property, from, to, start, duration, curve } of moves) lines.push(`  ${property} ${amount(property, from)} to ${amount(property, to)}, ${start ? `from ${Math.round(start)} ms, ` : ''}${Math.round(duration)} ms, ${curve.css}${curve.overshoot > 0.005 ? `, overshoots ${(curve.overshoot * 100).toFixed(1)}%` : ''}${curve.error > 0.03 ? ' (a loose fit: read the frames)' : ''}`)
  if (declared.length) lines.push('  the page declares:', ...declared.map(({ name: property, duration, delay, easing, iterations }) => `    ${property || 'animation'} ${duration} ms${delay ? ` after ${delay} ms` : ''}, ${easing}${iterations === Infinity ? ', forever' : iterations > 1 ? `, ${iterations} times` : ''}`))
  return lines.join('\n')
}
