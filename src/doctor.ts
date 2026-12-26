// `bonker doctor`: starts every browser once and says what is missing.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium, firefox, webkit } from './api/browser.ts'
import { ffmpegPath } from './api/video.ts'
import { findBrowser } from './engine/launch.ts'

/** Package managers that ask before a package may run its install step leave Node to start every command. */
function starter() {
  const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url))
  if (!existsSync(at(`dist/bonker-${process.platform}-${process.arch}`)) || existsSync(at('src/cli.ts'))) return 'commands: started by Node'
  return readFileSync(at('bin/bonker')).subarray(0, 2).toString() === '#!'
    ? 'commands: started by Node, 40 ms slower each, because the install step did not run\n  allow it with: pnpm approve-builds, or npm rebuild bonker-browser' : 'commands: started by the compiled program'
}

export async function doctor() {
  let bad = 0
  for (const type of [chromium, webkit, firefox]) {
    const began = performance.now()
    try {
      const browser = await type.launch({ timeout: 20_000 })
      const page = await browser.newPage()
      await page.setContent('<h1>ok</h1>')
      await browser.close()
      process.stdout.write(`${type.name()}: ready in ${Math.round(performance.now() - began)} ms, ${findBrowser(type.name())}\n`)
    } catch (error) {
      bad++
      const [message = ''] = (error as Error).message.split('\n')
      const help = !/Timeout/.test(message) ? `install it with: npx playwright install --with-deps ${type.name()}`
        : process.platform === 'darwin' && type === webkit ? 'on a Mac it only starts for a user who is signed in on the screen, so not over plain ssh' : 'it is installed and does not answer'
      process.stdout.write(`${type.name()}: ${message}\n  ${help}\n`)
    }
  }
  process.stdout.write(spawnSync(ffmpegPath(), ['-version']).status === 0 ? `ffmpeg: ${ffmpegPath()}\n` : 'ffmpeg: missing, only films need it\n')
  process.stdout.write(`${starter()}\n`)
  return bad === 3 ? 1 : 0
}
