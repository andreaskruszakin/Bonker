// The tests a run leaves out: those no change can have touched, and those a list names.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import type { FullProject } from './config.ts'
import { imports } from './loader.ts'
import type { TestCase } from './suite.ts'

/** What git sees as changed since a commit, new files included. */
export function changedFiles(folder: string, since: string): string[] {
  const git = (cwd: string, ...args: string[]) => {
    try { return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe', maxBuffer: 1 << 28 }) } catch (error) {
      const said = String((error as { stderr?: string }).stderr || (error as Error).message).trim()
      const shallow = said.includes('unknown revision') ? '\nA CI checkout often holds one commit. Fetch the branch you compare with first.' : ''
      throw new Error(`--only-changed asks git what changed: git ${args.join(' ')}\n${said}${shallow}`)
    }
  }
  // The way up is relative, so a folder reached through a link keeps the name everything else has for it.
  const root = resolve(folder, git(folder, 'rev-parse', '--show-cdup').trim())
  const names = git(root, 'diff', since, '--name-only', '-z') + git(root, 'ls-files', '--others', '--exclude-standard', '-z')
  return [...new Set(names.split('\0').filter(Boolean))].map((name) => join(root, name))
}
/** A file and everything it imports, directly or through another. */
export function reach(file: string): Set<string> {
  const seen = new Set([file])
  for (const next of seen) for (const other of imports.get(next) ?? []) seen.add(other)
  return seen
}

/** Reads a list of tests, one to a line, the way `--list` prints them: `[project] › file › group › title`. */
export function readTestList(path: string, rootDir: string) {
  let text
  try { text = readFileSync(path, 'utf8') } catch (error) { throw new Error(`Cannot read test list file: ${(error as Error).message}`) }
  const entries = text.split('\n').map((line) => line.trim()).filter((line) => line && !line.startsWith('#') && line !== 'Listing tests:' && !/^Total: \d+ tests? in/.test(line)).map((line) => {
    const parts = line.split(line.includes('›') ? '›' : '>').map((part) => part.trim())
    const project = /^\[(.*)\]$/.exec(parts[0]!)?.[1]
    if (project !== undefined) parts.shift()
    else if (parts[0]!.startsWith('[')) throw new Error(`Cannot read test list file: ${path}: this line is no test: ${line}`)
    const [file = '', ...titles] = parts
    return { project, file: file.replace(/(:\d+){1,2}$/, '').split(sep).join('/'), titles }
  })
  return (test: TestCase, project: FullProject) => {
    const file = relative(rootDir, test.location.file).split(sep).join('/')
    const [, ...titles] = test.titlePath()
    return entries.some((entry) => (entry.project === undefined || entry.project === project.name) && entry.file === file && entry.titles.every((title, at) => titles[at] === title))
  }
}
