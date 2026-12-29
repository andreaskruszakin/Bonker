// Where a frame's content is drawn on the page around it. A page can zoom, turn or flip a frame, so a point in
// one is more than an offset away from the same point on the page.

/** The point (x, y) in the frame is drawn at (a * x + c * y + left, b * x + d * y + top). */
export type Place = { a: number; b: number; c: number; d: number; left: number; top: number }

export const asIs: Place = { a: 1, b: 0, c: 0, d: 1, left: 0, top: 0 }
export const onPage = ({ a, b, c, d, left, top }: Place, { x, y }: { x: number; y: number }) => ({ x: a * x + c * y + left, y: b * x + d * y + top })
/** The place of a frame within a frame. */
export function within(outer: Place, inner: Place): Place {
  const { x: left, y: top } = onPage(outer, { x: inner.left, y: inner.top })
  return { a: outer.a * inner.a + outer.c * inner.b, b: outer.b * inner.a + outer.d * inner.b, c: outer.a * inner.c + outer.c * inner.d, d: outer.b * inner.c + outer.d * inner.d, left, top }
}
/** The upright box round what a box in the frame becomes on the page. */
export function boxOnPage(place: Place, { x, y, width, height }: { x: number; y: number; width: number; height: number }) {
  const corners = [{ x, y }, { x: x + width, y }, { x, y: y + height }, { x: x + width, y: y + height }].map((corner) => onPage(place, corner))
  const [left, top] = [Math.min(...corners.map((corner) => corner.x)), Math.min(...corners.map((corner) => corner.y))]
  return { x: left, y: top, width: Math.max(...corners.map((corner) => corner.x)) - left, height: Math.max(...corners.map((corner) => corner.y)) - top }
}

/** How the page draws the content of the frame that `holder` holds, from every transform and zoom around it. */
export function placeOf(holder: Element): Place {
  const rect = holder.getBoundingClientRect()
  const style = getComputedStyle(holder)
  const edge = (side: string) => parseFloat((style as any)[`border${side}Width`]) + parseFloat((style as any)[`padding${side}`])
  const [left, top] = [edge('Left'), edge('Top')]
  let turn: DOMMatrix | undefined
  for (let element: Element | null | undefined = holder; element; element = element.assignedSlot ?? element.parentElement ?? (element.getRootNode() as ShadowRoot).host) {
    const { transform, rotate, scale } = getComputedStyle(element)
    if (/^(none|)$/.test(transform ?? '') && /^(none|)$/.test(rotate ?? '') && /^(none|)$/.test(scale ?? '')) continue
    const own = new DOMMatrix()
    if (/^[-\d.e]+deg$/.test(rotate ?? '')) own.rotateSelf(parseFloat(rotate))
    if (/^[-\d.]/.test(scale ?? '')) { const [x, y = x] = scale.split(' ').map(Number); own.scaleSelf(x, y) }
    if (transform && transform !== 'none') own.multiplySelf(new DOMMatrix(transform))
    turn = turn ? own.multiply(turn) : own
  }
  const whole = style.boxSizing === 'border-box'
  const width = parseFloat(style.width) + (whole ? 0 : left + edge('Right'))
  const height = parseFloat(style.height) + (whole ? 0 : top + edge('Bottom'))
  const { a, b, c, d } = turn ?? asIs
  // What the transforms leave unexplained is the CSS property zoom.
  const more = (drawn: number, counted: number) => { const by = drawn / counted; return by > 0 && by < Infinity && Math.abs(by - 1) > 0.001 ? by : 1 }
  const [across, down] = [more(rect.width, Math.abs(a) * width + Math.abs(c) * height), more(rect.height, Math.abs(b) * width + Math.abs(d) * height)]
  if (!turn && across === 1 && down === 1) return { ...asIs, left: rect.left + left, top: rect.top + top }
  // A transform keeps the middle of a box in the middle, so the content's corner is found from there.
  const { x, y } = onPage({ a: a * across, b: b * down, c: c * across, d: d * down, left: rect.left + rect.width / 2, top: rect.top + rect.height / 2 }, { x: left - width / 2, y: top - height / 2 })
  return { a: a * across, b: b * down, c: c * across, d: d * down, left: x, top: y }
}
