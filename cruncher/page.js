// Runs in the current document. Only return labels and geometry, never input values.
const tick = () => new Promise(resolve => requestAnimationFrame(resolve))
const until = performance.now() + request.timeout
function visible(element) {
  if (!element || !element.isConnected || !element.getClientRects().length) return false
  if (element.checkVisibility && !element.checkVisibility({opacityProperty:true,visibilityProperty:true})) return false
  const style = getComputedStyle(element)
  const box = element.getBoundingClientRect()
  return style.visibility === "visible" && Number(style.opacity) > 0 && box.width > 0 && box.height > 0
}
function label(element) {
  const ids = element.getAttribute("aria-labelledby")?.split(/\s+/) || []
  const description = ids.map(id => document.getElementById(id)?.innerText).filter(Boolean).join(" ")
  return (description || element.getAttribute("aria-label") || element.labels?.[0]?.innerText ||
    element.innerText || element.placeholder || element.title || "").trim().slice(0, 240)
}
function box(element) {
  const r = element.getBoundingClientRect()
  return [r.x, r.y, r.width, r.height]
}
function surface() {
  return {url: location.href, title: document.title, width: innerWidth, height: innerHeight, scale: devicePixelRatio}
}
async function waitFor(selector, text) {
  do {
    const target = document.querySelector(selector)
    if (visible(target) && (text == null || target.innerText?.includes(text))) return target
    await tick()
  } while (performance.now() < until)
  throw new Error("Timed out waiting for " + selector + (text == null ? "" : " containing " + text))
}
const key = Symbol.for("cruncher.targets")
const {op, args} = request
if (op === "open") return JSON.stringify(surface())
if (op === "wait") {
  const target = await waitFor(args.selector, args.text)
  return JSON.stringify({matched: true, bounds: box(target)})
}
if (op === "inspect") {
  const elements = document.querySelectorAll("a[href],button,input,textarea,select,summary,[role=button],[role=link],[role=checkbox],[role=tab],[contenteditable=true]")
  const controls = []
  const refs = new Map()
  window[key] = refs
  for (const element of elements) {
    if (!visible(element)) continue
    const id = "@" + args.generation + "." + (refs.size + 1)
    const name = label(element)
    refs.set(id, {element, name, url:location.href})
    controls.push({id, name, role:element.getAttribute("role") || element.localName,
      disabled:element.matches(":disabled,[aria-disabled=true]"), bounds:box(element)})
    if (refs.size === 500) break
  }
  return JSON.stringify({...surface(),controls,truncated:refs.size===500})
}
if (op === "click" || op === "fill") {
  const ref = args.target.startsWith("@") ? window[key]?.get(args.target) : null
  let element
  if (args.target.startsWith("@")) {
    if (!ref || ref.url !== location.href || !ref.element.isConnected || label(ref.element) !== ref.name)
      throw new Error("Stale target. Inspect the page again.")
    element = ref.element
  } else {
    const matches = document.querySelectorAll(args.target)
    if (matches.length !== 1) throw new Error("Expected one target, found " + matches.length)
    element = matches[0]
  }
  if (!visible(element) || element.closest("[inert],[aria-disabled=true]") || element.matches(":disabled"))
    throw new Error("Target is hidden or disabled.")
  const [left,top,width,height] = box(element)
  if (left<0 || top<0 || left+width>innerWidth || top+height>innerHeight) {
    element.scrollIntoView({block:"center",inline:"center",behavior:"instant"})
    await tick()
  }
  if (!visible(element) || (ref && label(element)!==ref.name)) throw new Error("Target changed during scroll.")
  const [x,y,w,h] = box(element)
  const cx = (Math.max(0,x)+Math.min(innerWidth,x+w))/2
  const cy = (Math.max(0,y)+Math.min(innerHeight,y+h))/2
  if (!element.contains(document.elementFromPoint(cx,cy))) throw new Error("Target centre is covered.")
  if (op === "click") return JSON.stringify({x:cx,y:cy})
  if (element.readOnly || !element.matches("textarea,input:not([type]),input:is([type=text],[type=email],[type=search],[type=tel],[type=url],[type=password])"))
    throw new Error("Expected an editable text field.")
  element.focus()
  const prototype = element.localName==="input" ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype
  Object.getOwnPropertyDescriptor(prototype,"value").set.call(element,args.value)
  element.dispatchEvent(new Event("input",{bubbles:true}))
  element.dispatchEvent(new Event("change",{bubbles:true}))
  return JSON.stringify({filled:true})
}
if (op === "measure") {
  await tick()
  const node = document.querySelector(args.region)
  if (!visible(node)) throw new Error("Region disappeared.")
  return JSON.stringify(box(node))
}
if (op === "ready") {
  const node = args.region ? await waitFor(args.region) : document.documentElement
  const images = [...node.querySelectorAll("img")].filter(img => {
    const {left, top, right, bottom} = img.getBoundingClientRect()
    return visible(img) && left < innerWidth && top < innerHeight && right > 0 && bottom > 0
  })
  if (node instanceof HTMLImageElement) images.push(node)
  await Promise.all(images.map(img=>img.decode()))
  await document.fonts.ready
  await tick()
  for (;;) {
    const animations = node.getAnimations({subtree:true})
    // A panel can move the crop without animating the target itself.
    for (let parent = node.parentElement; parent; parent = parent.parentElement)
      animations.push(...parent.getAnimations())
    if (!animations.some(a => a.playState === "running" &&
        Number.isFinite(a.effect?.getComputedTiming().endTime))) break
    if (performance.now() > until) throw new Error("Motion did not settle.")
    await tick()
  }
  await tick()
  if (!visible(node)) throw new Error("Region disappeared.")
  return JSON.stringify(args.region ? box(node) : [0,0,innerWidth,innerHeight])
}
throw new Error("Unknown page operation")
