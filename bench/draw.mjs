/** What the README's charts share: Geist, the tools' logos and the colours. GitHub shows an SVG as a picture, which
 *  can't load anything, so the font and the logos go into the file itself. */
import { readFileSync } from 'node:fs'

const asset = (name) => new URL(`../assets/${name}`, import.meta.url)
const inline = (name, type) => `data:${type};base64,${readFileSync(asset(name)).toString('base64')}`
const insideOf = (name) => { const [, box, body] = /viewBox="([^"]+)"[^>]*>([\s\S]*)<\/svg>/.exec(readFileSync(asset(name), 'utf8')); return { box, body: body.replace(/<title>.*?<\/title>/, '').trim() } }

/** The colours each project gives its own logo. Bun's and Vercel's are black, so they turn light on a dark page. */
const painted = { bun: 'ink', 'agent-browser': 'ink', selenium: '#43b02a', puppeteer: '#40b5a4', webdriverio: '#ea5906', cypress: '#69d3a7', testcafe: '#36b6e5' }
const pictures = new Set(['nightwatch', 'flashwright'])
function symbol(tool) {
  if (pictures.has(tool)) return `<symbol id="logo-${tool}" viewBox="0 0 24 24"><image href="${inline(`logos/${tool}.webp`, 'image/webp')}" width="24" height="24"/></symbol>`
  const { box, body } = insideOf(tool === 'bonker' ? 'mark.svg' : `logos/${tool}.svg`)
  const colour = painted[tool]
  const drawn = tool === 'bonker' ? body.replaceAll('fill="#101010"', 'class="ink"').replaceAll('stroke="#101010"', 'class="ink-line"') : body
  return `<symbol id="logo-${tool}" viewBox="${box}">${colour ? `<g ${colour === 'ink' ? 'class="ink"' : `fill="${colour}"`}>${drawn}</g>` : drawn}</symbol>`
}
/** A tool's logo and its name, with the logo's left edge at `x` and the text on the line `y`. */
export const tool = (id, name, x, y) => `<use href="#logo-${id}" x="${x}" y="${y - 14}" width="18" height="18"/><text x="${x + 26}" y="${y}" class="${id === 'bonker' ? 'us' : 'name'}">${name}</text>`

const light = { ink: '#18191b', second: '#5f6166', blue: '#1f5eff', 'bar-us': '#1f5eff', 'bar-them': '#cfd1d6', 'bar-other': '#8e9197' }
const dark = { ink: '#f2f2f2', second: '#a8a9ad', blue: '#7ea2ff', 'bar-us': '#5b87ff', 'bar-them': '#4a4b4f', 'bar-other': '#85878d' }
const paint = (colours) => `text{fill:${colours.second}}.title,.name,.ink{fill:${colours.ink}}.ink-line{stroke:${colours.ink}}.us{fill:${colours.blue}}${['bar-us', 'bar-them', 'bar-other'].map((name) => `.${name}{fill:${colours[name]}}`).join('')}`
/** A chart of 860 pixels. `extra` holds the styles only this one needs, for a light and for a dark page. */
export const picture = (title, height, tools, body, extra = { light: '', dark: '' }) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 860 ${height}" width="860" height="${height}" role="img" aria-label="${title}"><style>@font-face{font-family:Geist;font-weight:400 800;src:url(${inline('geist.woff2', 'font/woff2')}) format('woff2')}text{font:400 14px Geist,sans-serif;text-rendering:geometricPrecision}.title{font-size:18px;font-weight:600;letter-spacing:-.01em}.us{font-weight:600}${paint(light)}${extra.light}@media (prefers-color-scheme:dark){${paint(dark)}${extra.dark}}</style><defs>${tools.map(symbol).join('')}</defs><text x="0" y="20" class="title">${title}</text>${body}</svg>\n`
