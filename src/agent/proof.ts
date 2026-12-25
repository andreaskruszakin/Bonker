// Before and after, at the same sizes and the same scroll position: `proof before <url>` ahead of the
// change, `proof after` when it's done. The second one repeats what the first one did.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Browser } from '../api/browser.ts'
import type { Call, Flags, Reply } from './session.ts'
import { decodePng } from '../media/png.ts'

type Plan = { url: string; widths: number[]; height: number; flags: Flags; steps: string[] }
type Look = { name: string; width: number; dark: boolean }

export async function proof({ args, flags, cwd }: Call): Promise<Reply> {
  const { Session, address, settings } = await import('./session.ts')
  const when = args[0] === 'before' || args[0] === 'after' ? args.shift()! : 'after'
  const folder = resolve(cwd, typeof flags.out === 'string' ? flags.out : 'proof')
  const planFile = join(folder, 'proof.json')
  const old: Plan | undefined = existsSync(planFile) ? JSON.parse(await readFile(planFile, 'utf8')) : undefined
  const { out: _out, widths, height, do: steps, ...rest } = flags
  const plan: Plan = when === 'after' && old && !widths && !steps ? { ...old, url: args[0] ? address(args[0], cwd) : old.url } : {
    url: args[0] ? address(args[0], cwd) : (() => { throw new Error('proof needs a page: bonker proof before localhost:3000') })(),
    widths: String(widths ?? '390,1440').split(',').map(Number), height: Number(height ?? 900), flags: rest, steps: typeof steps === 'string' ? steps.split(';').map((step) => step.trim()).filter(Boolean) : [],
  }
  if (plan.widths.some((width) => !(width > 0))) throw new Error('--widths looks like 390,768,1440')
  await mkdir(folder, { recursive: true })
  if (when === 'before' || !old) await writeFile(planFile, JSON.stringify(plan, null, 1))
  const looks: Look[] = plan.widths.flatMap((width) => (plan.flags.both ? [false, true] : [Boolean(plan.flags.dark)]).map((dark) => ({ width, dark, name: `${width}${plan.flags.both || dark ? (dark ? '-dark' : '-light') : ''}` })))
  const notes: string[] = []
  await Promise.all(looks.map(async ({ width, dark, name }) => {
    const session = new Session()
    try {
      const own: Flags = { ...plan.flags, size: `${width}x${plan.height}`, scale: plan.flags.scale ?? '2', quiet: true }
      if (dark) own.dark = true
      else delete own.dark
      const opened = await session.run({ name: 'open', args: [plan.url], flags: own, cwd })
      const { parse, words } = await import('./session.ts')
      const replies = [opened]
      for (const step of plan.steps) { const { name: command, args: rest_, flags: more } = parse(words(step)); replies.push(await session.run({ name: command, args: rest_, flags: { ...more, quiet: true }, cwd })) }
      await session.run({ name: 'shot', args: [join(folder, `${when}-${name}.png`)], flags: plan.flags.full ? { full: true } : {}, cwd })
      for (const { text } of replies) for (const line of text.split('\n')) if (line.startsWith('! ') && !notes.includes(line)) notes.push(line)
    } finally { await session.close() }
  }))
  const lines = [`${when}: ${plan.url}`]
  let picture: string | undefined
  if (when === 'before') lines.push(...looks.map(({ name }) => `  ${join(folder, `before-${name}.png`)}`), 'make the change, then: bonker proof after')
  else {
    const pairs = looks.filter(({ name }) => existsSync(join(folder, `before-${name}.png`)))
    if (pairs.length) {
      const { chromium } = await import('../api/browser.ts')
      const browser = await (settings(plan.flags, cwd).engine ?? chromium).launch()
      try {
        for (const { name } of pairs) {
          const pair = join(folder, `pair-${name}.png`)
          lines.push(`  ${pair}  ${await together(browser, join(folder, `before-${name}.png`), join(folder, `after-${name}.png`), pair)}`)
          picture ??= pair
        }
      } finally { await browser.close() }
    } else { lines.push(...looks.map(({ name }) => `  ${join(folder, `after-${name}.png`)}`)); picture = join(folder, `after-${looks[0]!.name}.png`) }
  }
  if (notes.length) lines.push('', ...notes)
  return { text: lines.join('\n'), picture }
}

/** One picture with both states side by side, and a sentence about how much differs. */
async function together(browser: Browser, before: string, after: string, path: string) {
  const [a, b] = await Promise.all([readFile(before), readFile(after)])
  const [left, right] = [decodePng(a), decodePng(b)]
  const gap = 32
  const label = 72
  const width = left.width + right.width + gap * 3
  const height = Math.max(left.height, right.height) + label + gap
  const page = await browser.newPage({ viewport: { width, height } })
  try {
    const side = (name: string, data: Buffer, one: { width: number; height: number }) => `<figure><figcaption>${name}</figcaption><img width=${one.width} height=${one.height} src="data:image/png;base64,${data.toString('base64')}"></figure>`
    await page.setContent(`<style>*{margin:0}body{display:flex;gap:${gap}px;padding:0 ${gap}px;background:#ececee;align-items:flex-start}figcaption{height:${label}px;display:flex;align-items:center;font:600 30px system-ui,sans-serif;color:#18191b}img{display:block}</style>${side('Before', a, left)}${side('After', b, right)}`)
    await page.screenshot({ path })
  } finally { await page.close() }
  let changed = 0
  let [x1, y1, x2, y2] = [Infinity, Infinity, 0, 0]
  const [w, h] = [Math.min(left.width, right.width), Math.min(left.height, right.height)]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * left.width + x) * 4
    const j = (y * right.width + x) * 4
    if (Math.abs(left.data[i]! - right.data[j]!) + Math.abs(left.data[i + 1]! - right.data[j + 1]!) + Math.abs(left.data[i + 2]! - right.data[j + 2]!) > 12) { changed++; x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y) }
  }
  const taller = left.height === right.height ? '' : `, the page went from ${left.height} to ${right.height} device pixels tall`
  if (!changed && right.data.every((value, i) => value === right.data[i % 4])) return 'both pictures are blank, so they prove nothing'
  if (!changed) return `no pixel changed${taller}`
  const share = (changed / (w * h)) * 100
  return `${share < 0.1 ? 'under 0.1' : share.toFixed(1)}% of the pixels changed, inside ${x1},${y1} to ${x2},${y2}${taller}`
}
