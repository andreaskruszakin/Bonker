// `reporter: 'html'`: one page that opens from a folder, with what failed first. Everything it
// shows is copied next to it, so the folder can be zipped or uploaded as it is.
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import type { Attachment, TestError } from '../runner/info.ts'
import type { Reporter } from '../runner/reporters.ts'
import { outcome, type Job, type Result, type Run } from '../runner/run.ts'
import { sha1 } from './bundle.ts'

const safe = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '').replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!)
const time = (ms: number) => (ms < 1000 ? `${Math.round(ms)} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${(ms / 60_000).toFixed(1)} min`)
const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

const style = `
:root { color-scheme: light dark; --ground: #f7f7f7; --card: #fff; --ink: #1a1a1a; --soft: #636363; --line: #e4e4e4; --bad: #b3261e; --bad-tint: #fbeae9; --good: #1d6b3a; --good-tint: #e6f4ea; --odd: #7a5200; --odd-tint: #fbf1dc; --link: #1f5fbf }
@media (prefers-color-scheme: dark) { :root { --ground: #161616; --card: #202020; --ink: #f0f0f0; --soft: #a6a6a6; --line: #343434; --bad: #ff9c94; --bad-tint: #43201d; --good: #8fd6a6; --good-tint: #1b3a26; --odd: #f0c772; --odd-tint: #3d3014; --link: #8ab8ff } }
* { box-sizing: border-box }
body { margin: 0; background: var(--ground); color: var(--ink); font: 14px/1.45 -apple-system, BlinkMacSystemFont, Inter, 'Segoe UI', sans-serif; font-variant-numeric: tabular-nums }
main { max-width: 1040px; margin: 0 auto; padding: 40px 24px 80px }
h1 { font-size: 24px; line-height: 1.1; letter-spacing: -0.02em; margin: 0 0 8px; font-weight: 600; text-wrap: balance }
h2 { font-size: 16px; line-height: 1.2; margin: 40px 0 12px; font-weight: 600 }
h3 { font-size: 14px; line-height: 1.35; margin: 0; font-weight: 600; overflow-wrap: anywhere }
p { margin: 0 } .soft { color: var(--soft); overflow-wrap: anywhere }
article { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 20px; margin-bottom: 12px }
.kind { display: inline-block; border-radius: 6px; padding: 2px 8px; font-size: 12px; font-weight: 500 }
.failed { color: var(--bad); background: var(--bad-tint) } .flaky { color: var(--odd); background: var(--odd-tint) } .passed { color: var(--good); background: var(--good-tint) } .skipped { color: var(--soft); background: var(--ground) }
.top { display: flex; gap: 12px; align-items: baseline; justify-content: space-between } .top > :first-child { min-width: 0 }
.try { margin-top: 16px } .error { white-space: pre-wrap; overflow-wrap: anywhere; margin-top: 8px }
.code { list-style: none; margin: 12px 0 0; padding: 8px 0; border: 1px solid var(--line); border-radius: 8px; overflow-x: auto; font-size: 13px }
.code li { display: flex; gap: 12px; padding: 1px 12px; white-space: pre } .code li > :first-child { color: var(--soft); min-width: 32px; text-align: right; user-select: none } .code .here { background: var(--bad-tint) }
.files { display: flex; flex-wrap: wrap; gap: 8px 16px; margin-top: 12px } a { color: var(--link); text-underline-offset: 2px } a:focus-visible, summary:focus-visible { outline: 2px solid var(--link); outline-offset: 2px; border-radius: 4px }
.shots { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 12px } .shots img, .shots video { display: block; max-width: 100%; max-height: 420px; border: 1px solid var(--line); border-radius: 8px; background: #fff }
details { background: var(--card); border: 1px solid var(--line); border-radius: 12px; margin-bottom: 8px } summary { cursor: pointer; padding: 12px 20px; overflow-wrap: anywhere }
table { width: 100%; border-collapse: collapse } td { padding: 8px 20px; border-top: 1px solid var(--line); vertical-align: baseline; overflow-wrap: anywhere } td:last-child { text-align: right; white-space: nowrap; color: var(--soft) }
`

export function htmlReporter(options: { outputFolder?: string } = {}): Reporter {
  return {
    end(run) {
      const wanted = process.env.PLAYWRIGHT_HTML_OUTPUT_DIR ?? process.env.PLAYWRIGHT_HTML_REPORT
      const base = run.config.configFile ? dirname(run.config.configFile) : run.folder
      const folder = wanted ? resolve(run.folder, wanted) : options?.outputFolder ? (isAbsolute(options.outputFolder) ? options.outputFolder : resolve(base, options.outputFolder)) : join(base, 'playwright-report')
      // Only what an earlier report put there goes, so a folder with other files in it keeps them.
      rmSync(join(folder, 'data'), { recursive: true, force: true })
      mkdirSync(folder, { recursive: true })
      writeFileSync(join(folder, 'index.html'), page(run, folder))
      process.stdout.write(`\n  Report: ${relative(run.folder, join(folder, 'index.html'))}\n`)
    },
  }
}

function page(run: Run, folder: string): string {
  const near = (path: string) => relative(run.folder, path)
  /** Copies a file into the report once and says where it went. */
  const keep = ({ path, body, name, contentType }: Attachment): string | undefined => {
    const file = `data/${sha1(path ?? body!).slice(0, 16)}${extname(path ?? name) || `.${/^(?:image|video|application|text)\/([a-z0-9]+)$/.exec(contentType)?.[1]?.replace('plain', 'txt') ?? 'bin'}`}`
    try { mkdirSync(join(folder, 'data'), { recursive: true }); if (path) copyFileSync(path, join(folder, file)); else writeFileSync(join(folder, file), body!); return file } catch { return }
  }
  const code = (error: TestError) => {
    const lines = (error.snippet ?? '').split('\n').flatMap((line) => { const match = /^([> ]) +(\d+) \| (.*)$/.exec(line); return match ? [`<li${match[1] === '>' ? ' class="here"' : ''}><span>${match[2]}</span><span>${safe(match[3]!)}</span></li>`] : [] })
    return lines.length ? `<ol class="code" aria-label="Where it failed">${lines.join('')}</ol>` : ''
  }
  const attempt = (job: Job, result: Result) => {
    const kept = result.attachments.map((entry) => ({ ...entry, file: keep(entry) })).filter((entry): entry is Attachment & { file: string } => Boolean(entry.file))
    const pictures = kept.filter(({ contentType }) => /^(image|video)\//.test(contentType))
    const trace = kept.find(({ name }) => name === 'trace')
    const errors = result.errors.length ? result.errors : [{ message: result.status === 'passed' ? 'Expected to fail, but passed.' : `The test ${result.status}.` }]
    return `<div class="try">${job.results.length > 1 ? `<p class="soft">${result.retry ? `Retry ${result.retry}` : 'First run'}, ${time(result.duration)}</p>` : ''}
${errors.map((error: TestError) => `<p class="error">${safe(error.message)}</p>${error.location ? `<p class="soft">${safe(near(error.location.file))}:${error.location.line}</p>` : ''}${code(error)}`).join('\n')}
${pictures.length ? `<div class="shots">${pictures.map(({ file, name, contentType }) => (contentType.startsWith('video') ? `<video controls src="${file}" aria-label="${safe(name)}"></video>` : `<a href="${file}"><img src="${file}" alt="${safe(name)}" loading="lazy"></a>`)).join('')}</div>` : ''}
<div class="files">${kept.filter((entry) => !pictures.includes(entry)).map(({ file, name }) => `<a href="${file}"${name === 'trace' ? ' download="trace.zip"' : ''}>${safe(name === 'trace' ? 'Trace' : name === 'error-context.md' ? 'Page, console and requests' : name)}</a>`).join('')}</div>
${trace ? `<p class="soft">Open the trace: npx playwright show-trace ${safe(near(join(folder, trace.file)))}</p>` : ''}</div>`
  }
  const title = (job: Job) => job.test.titlePath().slice(1).map(safe).join(' › ')
  const from = (job: Job) => `${safe(near(job.test.location.file))}:${job.test.location.line}${job.project.name ? `, ${safe(job.project.name)}` : ''}`
  const spent = (job: Job) => job.results.reduce((sum, result) => sum + result.duration, 0)
  const by = (kind: string) => run.jobs.filter((job) => outcome(job) === kind)
  const [bad, flaky, good, skipped] = [by('unexpected'), by('flaky'), by('expected'), by('skipped')]
  const card = (job: Job, kind: string) => `<article><div class="top"><div><h3>${title(job)}</h3><p class="soft">${from(job)}</p></div><span class="kind ${kind}">${kind}</span></div>${job.results.filter((result) => result.status !== job.expectedStatus && result.status !== 'skipped').map((result) => attempt(job, result)).join('')}</article>`
  const files = new Map<string, Job[]>()
  for (const job of [...good, ...skipped]) files.set(job.file, [...(files.get(job.file) ?? []), job])
  const trace = (job: Job) => { const found = job.results.at(-1)?.attachments.find(({ name }) => name === 'trace'); const file = found && keep(found); return file ? ` <a href="${file}" download="trace.zip">Trace</a>` : '' }
  const row = (job: Job) => `<tr><td>${title(job)}${trace(job)}</td><td>${safe(job.project.name)}</td><td>${outcome(job) === 'skipped' ? 'skipped' : time(spent(job))}</td></tr>`
  const count = [bad.length && `${bad.length} failed`, flaky.length && `${flaky.length} flaky`, good.length && `${good.length} passed`, skipped.length && `${skipped.length} skipped`].filter(Boolean).join(', ')
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${count || 'No tests ran'}</title><style>${style}</style></head>
<body><main><h1>${count || 'No tests ran'}</h1><p class="soft">${plural(run.jobs.length, 'test')} in ${time(run.duration)}, ${new Date(run.startTime).toISOString().slice(0, 16).replace('T', ' ')} UTC</p>
${run.errors.length ? `<h2>Errors outside a test</h2>${run.errors.map((error) => `<article><p class="error">${safe(error.stack ?? error.message)}</p></article>`).join('')}` : ''}
${bad.length ? `<h2>Failed</h2>${bad.map((job) => card(job, 'failed')).join('\n')}` : ''}
${flaky.length ? `<h2>Passed on a retry</h2>${flaky.map((job) => card(job, 'flaky')).join('\n')}` : ''}
${files.size ? `<h2>Passed and skipped</h2>${[...files].map(([file, jobs]) => `<details><summary>${safe(near(file))} <span class="soft">${plural(jobs.length, 'test')}</span></summary><table>${jobs.map(row).join('')}</table></details>`).join('\n')}` : ''}
</main></body></html>
`
}
