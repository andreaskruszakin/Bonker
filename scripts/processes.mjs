// What is still running? Lists processes the same way on Linux, macOS and Windows. Run by itself it
// fails when a browser or a background session is left, which CI asks after every step that opens one.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

/** Every process on the machine: `{ pid, parent, command }`, and on Windows when it was `born`. */
export function processes() {
  if (process.platform === 'win32') {
    const script = `[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, ExecutablePath, CommandLine, @{ n = 'Born'; e = { $_.CreationDate.ToFileTimeUtc() } } | ConvertTo-Json -Compress`
    const all = JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', maxBuffer: 1e8, windowsHide: true }))
    return all.map((one) => ({ pid: one.ProcessId, parent: one.ParentProcessId, born: one.Born, command: `${one.ExecutablePath ?? ''} ${one.CommandLine ?? ''}`.trim() }))
  }
  return execFileSync('ps', ['-A', '-ww', '-o', 'pid=,ppid=,stat=,command='], { encoding: 'utf8', maxBuffer: 1e8 }).split('\n').flatMap((line) => {
    const [, pid, parent, state, command] = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line) ?? []
    // A zombie has ended. Only its parent hasn't noticed yet.
    return pid && !state.startsWith('Z') ? [{ pid: Number(pid), parent: Number(parent), command }] : []
  })
}

/**
 * Everything `pid` started, and everything those started. Windows gives the number of a program that
 * ended to a new one, while the children of the old one still name it as their parent. So a child
 * only counts when it is younger than the parent.
 */
export function below(pid, all = processes()) {
  const found = []
  for (let level = all.filter((one) => one.pid === pid); level.length;) {
    level = all.filter((one) => !found.includes(one) && level.some((parent) => one.parent === parent.pid && one.pid !== parent.pid && !(one.born < parent.born)))
    found.push(...level)
  }
  return found
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const left = () => processes().filter(({ pid, command }) => pid !== process.pid && /ms-playwright.*(chrom|webkit|firefox|playwright\.exe)|cli\.js"? __(serve|keep)|dist[\\/]worker\.js/i.test(command))
  const end = Date.now() + 5000
  let found = left()
  while (found.length && Date.now() < end) { await new Promise((done) => setTimeout(done, 250)); found = left() }
  for (const { pid, command } of found) console.error(`still running: ${pid} ${command.slice(0, 200)}`)
  if (found.length) process.exit(1)
  console.log('no browser, session or server is left')
}
