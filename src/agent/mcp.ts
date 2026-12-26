// The same commands over MCP, for agents without a shell. Newline-separated JSON-RPC on stdio.
import { createInterface } from 'node:readline'
import { readFile } from 'node:fs/promises'
import type { Flags } from './parse.ts'
import { Session } from './session.ts'

const text = (description: string) => ({ type: 'string', description })
const number = (description: string) => ({ type: 'number', description })
const yes = (description: string) => ({ type: 'boolean', description })
const target = text('A ref from the outline (e12), the words on the control ("Save"), or a CSS selector')
type Tool = { name: string; description: string; properties: Record<string, object>; required?: string[]; call: (input: any) => [string, string[], Flags] }
const flagsOf = (input: Record<string, unknown>, names: string[]) => Object.fromEntries(names.filter((name) => input[name] !== undefined && input[name] !== false && input[name] !== '').map((name) => [name.replaceAll('_', '-'), input[name] === true ? true : String(input[name])])) as Flags

const tools: Tool[] = [
  { name: 'open', description: 'Open a page in a fresh browser and get its outline. Call again to start over.', properties: { url: text('An address or a local file'), size: text('Window size, such as 390x844. Default 1440x900'), device: text('A phone or tablet to imitate, such as "iPhone 15"'), browser: { type: 'string', enum: ['chromium', 'webkit', 'firefox'], description: 'Default chromium. webkit is the engine in Safari' }, dark: yes('Dark mode'), reduced_motion: yes('Ask the page for less motion'), login: text('File with saved cookies and storage') }, required: ['url'], call: (input) => ['open', [input.url], flagsOf(input, ['size', 'device', 'browser', 'dark', 'reduced_motion', 'login'])] },
  { name: 'look', description: 'Read the page, or one part of it, as an outline of roles, names and states. Refs such as e12 can be used as targets.', properties: { target, all: yes('No line limit') }, call: (input) => ['look', input.target ? [input.target] : [], flagsOf(input, ['all'])] },
  {
    name: 'act', description: 'Do what a person would, and get back what changed on the page, with any console errors and failed requests.',
    properties: { action: { type: 'string', enum: ['click', 'dblclick', 'tap', 'hover', 'focus', 'fill', 'select', 'check', 'uncheck', 'press', 'type', 'drag', 'scroll', 'upload', 'goto', 'back', 'reload', 'size', 'dark', 'light', 'tab', 'tabs', 'wait'] }, target: { type: 'string', description: `${(target as any).description}. For goto the address, for scroll down, up, top, bottom or pixels, for size 390x844, for tab its number, for wait the text or a time` }, value: text('The text to fill or type, the option to select, the key to press (Enter, Control+K), the file to upload, or the target to drag onto'), by: text('Drag by this many pixels instead, such as 120,0'), accept: text('Say OK to the confirm or prompt this opens, with this text'), dismiss: yes('Say Cancel to the dialog this opens') },
    required: ['action'], call: ({ action, target: at, value, ...rest }) => [action, ['press', 'type'].includes(action) ? [value ?? at] : [at, value].filter((one) => one !== undefined).map(String), { ...flagsOf(rest, ['by', 'dismiss']), ...(rest.accept !== undefined && { accept: rest.accept || true }) }],
  },
  { name: 'expect', description: 'Check a fact and wait up to 5 seconds for it. Give text alone to check the page shows it, or a target with text, count, value or a state.', properties: { target, text: text('Text that has to be there'), exact: yes('The whole text has to match'), gone: yes('It must not be showing'), count: number('How many match the selector'), value: text('What a field holds'), url: text('Part of the address'), checked: yes('It is checked'), focused: yes('It has the focus'), disabled: yes('It is disabled'), enabled: yes('It is enabled') }, call: (input) => ['expect', [input.target, input.text].filter(Boolean), flagsOf(input, ['exact', 'gone', 'count', 'value', 'url', 'checked', 'focused', 'disabled', 'enabled'])] },
  { name: 'screenshot', description: 'Take a picture once animations have reached their end and images have loaded.', properties: { path: text('Where to save it. Default shot.png'), target, full: yes('The whole page, not only the window'), live: yes('As it is this instant, animations included') }, call: (input) => ['shot', [input.path ?? 'shot.png', input.target].filter(Boolean), flagsOf(input, ['full', 'live'])] },
  { name: 'proof', description: 'Before and after pictures at several widths. Call with when=before ahead of a change, and when=after once it is made.', properties: { when: { type: 'string', enum: ['before', 'after'] }, url: text('The page. Not needed for after'), widths: text('Default 390,1440'), do: text('Steps to take first, separated by semicolons, such as: click Menu; hover Save'), both: yes('Light and dark'), full: yes('The whole page'), out: text('Folder, default proof') }, required: ['when'], call: (input) => ['proof', [input.when, input.url].filter(Boolean), flagsOf(input, ['widths', 'do', 'both', 'full', 'out'])] },
  { name: 'track', description: 'Measure how something moves, frame by frame on a stopped clock: what changed, from where to where, for how long, and on which easing or spring.', properties: { target: text('What to measure, a CSS selector works for things that are not there yet'), do: text('What sets it off, such as: click Open'), for: text('How long to measure, default 1000ms'), json: text('File for every frame') }, required: ['target'], call: (input) => ['track', [input.target], flagsOf(input, ['do', 'for', 'json'])] },
  { name: 'film', description: 'Film the page to an MP4 with every frame drawn at its exact time.', properties: { path: text('Default film.mp4'), for: text('Length, such as 6s'), at: { type: 'array', items: { type: 'string' }, description: 'Steps and when they happen, such as "500 click Save"' }, fps: number('Default 60') }, call: (input) => ['film', [input.path ?? 'film.mp4'], { ...flagsOf(input, ['for', 'fps']), ...(input.at?.length && { at: input.at.join('\n') }) }] },
  { name: 'eval', description: 'Run JavaScript in the page and get the value back.', properties: { code: text('An expression, or a function call') }, required: ['code'], call: (input) => ['eval', [input.code], {}] },
  { name: 'save_test', description: 'Save everything done and checked since open as a test file that runs without an agent.', properties: { path: text('Such as tests/checkout.spec.ts'), name: text('What the test proves'), force: yes('Replace the file') }, required: ['path'], call: (input) => ['save', [input.path], flagsOf(input, ['name', 'force'])] },
]

export async function mcp(version: string) {
  Session.commands()
  const session = new Session()
  const write = (message: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
  let queue: Promise<unknown> = Promise.resolve()
  const use = async (id: unknown, name: string, input: any) => {
    const tool = tools.find((one) => one.name === name)
    if (!tool) return write({ id, error: { code: -32602, message: `Unknown tool: ${name}` } })
    try {
      const [command, args, flags] = tool.call(input ?? {})
      const reply = await session.run({ name: command, args, flags, cwd: process.cwd() })
      const content: object[] = [{ type: 'text', text: reply.text }]
      if (reply.picture) content.push({ type: 'image', data: (await readFile(reply.picture)).toString('base64'), mimeType: /\.jpe?g$/.test(reply.picture) ? 'image/jpeg' : /\.webp$/.test(reply.picture) ? 'image/webp' : 'image/png' })
      write({ id, result: { content } })
    } catch (error) { write({ id, result: { isError: true, content: [{ type: 'text', text: (error as Error).message }] } }) }
  }
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue
    let message: any
    try { message = JSON.parse(line) } catch { write({ id: null, error: { code: -32700, message: 'Not JSON' } }); continue }
    const { id, method, params } = message
    if (id === undefined) continue
    if (method === 'initialize') write({ id, result: { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'bonker', version } } })
    else if (method === 'ping') write({ id, result: {} })
    else if (method === 'tools/list') write({ id, result: { tools: tools.map(({ name, description, properties, required }) => ({ name, description, inputSchema: { type: 'object', properties, ...(required && { required }) } })) } })
    else if (method === 'tools/call') queue = queue.then(() => use(id, params?.name, params?.arguments)).then(() => session.ready())
    else write({ id, error: { code: -32601, message: `Unknown method: ${method}` } })
  }
  await queue
  await session.close()
}
