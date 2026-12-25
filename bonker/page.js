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
function disabled(element) {
  return element.matches(":disabled") || !!element.closest("[inert],[aria-disabled=true]")
}
function remember(element) {
  return {element, name:label(element), url:location.href, href:element.closest("a[href]")?.href}
}
function current(ref) {
  return ref && ref.url === location.href && ref.element.isConnected &&
    label(ref.element) === ref.name && ref.element.closest("a[href]")?.href === ref.href
}
function surface() {
  return {url: location.href, title: document.title, width: innerWidth, height: innerHeight, scale: devicePixelRatio}
}
function matches(target, text, exact) {
  if (!visible(target)) return false
  if (text == null) return true
  return exact ? target.innerText === text : target.innerText?.includes(text)
}
async function waitFor(selector, text) {
  do {
    const target = document.querySelector(selector)
    if (matches(target, text, false)) return target
    await tick()
  } while (performance.now() < until)
  throw new Error("Timed out waiting for " + selector + (text == null ? "" : " containing " + text))
}
const key = Symbol.for("bonker.targets")
const pending = Symbol.for("bonker.press")
const {op, args} = request
if (op === "open") return JSON.stringify(surface())
if (op === "wait") {
  const target = await waitFor(args.selector, args.text)
  return JSON.stringify({matched: true, bounds: box(target)})
}
function matchedBounds() {
  const bounds = []
  for (const {selector, text, exact} of args.checks) {
    const targets = document.querySelectorAll(selector)
    if (targets.length !== 1 || !matches(targets[0], text, exact)) break
    bounds.push(box(targets[0]))
  }
  return bounds
}
function verifyCapture() {
  if (!args.checks) return
  const bounds = matchedBounds()
  if (bounds.length !== args.checks.length)
    throw new Error("Page changed during capture. Check " + (bounds.length + 1) + " no longer matches.")
}
async function waitForChecks() {
  // A router can replace the previous heading while the next panel loads.
  // Start from the first check every frame. No await between conditions.
  let missing
  do {
    const bounds = matchedBounds()
    if (bounds.length && bounds.length === args.checks.length) return bounds
    missing = bounds.length + 1
    await tick()
  } while (performance.now() < until)
  throw new Error("Timed out waiting for all checks. Check " + missing + " did not match.")
}
if (op === "wait_all") return JSON.stringify({matched:true, bounds:await waitForChecks()})
if (op === "verifyCapture") {
  verifyCapture()
  return "true"
}
if (op === "inspect") {
  const elements = document.querySelectorAll("a[href],button,input,textarea,select,summary,[role=button],[role=link],[role=checkbox],[role=tab],[contenteditable=true]")
  const controls = []
  const refs = new Map()
  window[key] = refs
  for (const element of elements) {
    if (!visible(element)) continue
    const id = "@" + args.generation + "." + (refs.size + 1)
    const ref = remember(element)
    refs.set(id, ref)
    controls.push({id, name:ref.name, role:element.getAttribute("role") || element.localName,
      disabled:disabled(element), bounds:box(element)})
    if (refs.size === 500) break
  }
  return JSON.stringify({...surface(),controls,truncated:refs.size===500})
}
if (op === "checkPress") {
  // Moving the pointer can replace the button or reveal a different one
  // at the very same coordinates. Never resolve the selector a second time.
  const ref = window[pending]
  delete window[pending]
  if (!current(ref) || !visible(ref.element) || disabled(ref.element) ||
      !ref.element.contains(document.elementFromPoint(args.x, args.y)))
    throw new Error("Target changed on hover. Inspect the page again.")
  const link = ref.element.closest("a[href]")
  if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self"))
    return JSON.stringify(false)
  const target = new URL(link.href, location.href)
  if (!["file:", "http:", "https:"].includes(target.protocol) ||
      target.href.split("#")[0] === location.href.split("#")[0])
    return JSON.stringify(false)
  // WebKit sometimes refuses a missing destination without firing load-failed.
  // In-page routers cancel the link action and manage the URL themselves.
  const navigation = {url: location.href}
  navigation.listen = event => { if (event.isTrusted) navigation.event = event }
  window[pending] = navigation
  window.addEventListener("click", navigation.listen, {once:true, capture:true})
  return JSON.stringify(true)
}
if (op === "checkLink") {
  const navigation = window[pending]
  if (!navigation) return JSON.stringify(true)
  window.removeEventListener("click", navigation.listen, true)
  delete window[pending]
  return JSON.stringify(location.href === navigation.url && !navigation.event?.defaultPrevented)
}
if (op === "click" || op === "fill") {
  const ref = args.target.startsWith("@") ? window[key]?.get(args.target) : null
  let element
  if (args.target.startsWith("@")) {
    if (!current(ref))
      throw new Error("Stale target. Inspect the page again.")
    element = ref.element
  } else {
    const matches = document.querySelectorAll(args.target)
    if (matches.length !== 1) throw new Error("Expected one target, found " + matches.length)
    element = matches[0]
  }
  if (!visible(element) || disabled(element))
    throw new Error("Target is hidden or disabled.")
  const original = ref || remember(element)
  const [left,top,width,height] = box(element)
  if (left<0 || top<0 || left+width>innerWidth || top+height>innerHeight) {
    element.scrollIntoView({block:"center",inline:"center",behavior:"instant"})
    await tick()
  }
  if (!visible(element) || disabled(element) || !current(original)) throw new Error("Target changed during scroll.")
  const [x,y,w,h] = box(element)
  const cx = (Math.max(0,x)+Math.min(innerWidth,x+w))/2
  const cy = (Math.max(0,y)+Math.min(innerHeight,y+h))/2
  if (!element.contains(document.elementFromPoint(cx,cy))) throw new Error("Target centre is covered.")
  if (op === "click") {
    window[pending] = original
    return JSON.stringify({x:cx,y:cy})
  }
  if (typeof args.value !== "string") throw new Error("Expected text for fill.")
  const multiline = element instanceof HTMLTextAreaElement
  const type = element.type
  if (element.readOnly || (!multiline && !(element instanceof HTMLInputElement &&
      ["text","email","search","tel","url","password"].includes(type))))
    throw new Error("Expected an editable text field.")
  const value = multiline ? args.value.replace(/\r\n?/g, "\n") : args.value
  if (!multiline && /[\r\n]/.test(value)) throw new Error("Use a textarea for multiple lines.")
  if (element.maxLength >= 0 && value.length > element.maxLength)
    throw new Error("Text exceeds the field's maximum length.")

  // Focus and beforeinput handlers can replace a field or hand focus to a
  // different one. Never apply the requested text to the stale element.
  const editable = () => document.activeElement === element && current(original) &&
    visible(element) && !disabled(element) && !element.readOnly && element.type === type &&
    (element.maxLength < 0 || value.length <= element.maxLength)
  element.focus()
  await Promise.resolve()
  if (!editable()) throw new Error("Field changed on focus. Inspect the page again.")
  const edit = {bubbles:true, composed:true, inputType:"insertReplacementText", data:value}
  const accepted = element.dispatchEvent(new InputEvent("beforeinput", {...edit, cancelable:true}))
  await Promise.resolve()
  if (!accepted || !editable()) throw new Error("Field rejected the edit.")
  const prototype = multiline ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(prototype,"value").set.call(element,value)
  const verify = () => {
    if (!element.isConnected || element.type !== type || element.value !== value)
      throw new Error("Field did not keep the requested text.")
  }
  element.dispatchEvent(new InputEvent("input",edit))
  await Promise.resolve()
  verify()
  element.dispatchEvent(new Event("change",{bubbles:true}))
  await Promise.resolve()
  verify()
  return JSON.stringify({filled:true})
}
if (op === "measure") {
  await tick()
  verifyCapture()
  if (!args.region) return JSON.stringify([0,0,innerWidth,innerHeight])
  const node = document.querySelector(args.region)
  if (!visible(node)) throw new Error("Region disappeared.")
  return JSON.stringify(box(node))
}
if (op === "ready") {
  if (args.checks) await waitForChecks()
  const node = args.region ? await waitFor(args.region) : document.documentElement
  const images = [...node.querySelectorAll("img")].filter(img => {
    const {left, top, right, bottom} = img.getBoundingClientRect()
    return visible(img) && left < innerWidth && top < innerHeight && right > 0 && bottom > 0
  })
  if (node instanceof HTMLImageElement) images.push(node)
  await Promise.all(images.map(async img => {
    // A missing image belongs in the picture. Keep waiting if its source
    // changed while loading, because the new one can still arrive.
    while (performance.now() < until) {
      try { return await img.decode() } catch { if (img.complete) return }
      await tick()
    }
    throw new Error("Images did not finish loading.")
  }))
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
  if (args.region && !visible(node)) throw new Error("Region disappeared.")
  verifyCapture()
  return JSON.stringify(args.region ? box(node) : [0,0,innerWidth,innerHeight])
}
throw new Error("Unknown page operation")
