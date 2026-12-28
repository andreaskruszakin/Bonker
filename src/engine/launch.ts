import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Pipe } from './pipe.ts'
import { discard, scratch } from './scratch.ts'
import { windows } from './tree.ts'

export type EngineName = 'chromium' | 'webkit' | 'firefox'
export type LaunchOptions = {
  headless?: boolean
  args?: string[]
  ignoreDefaultArgs?: boolean | string[]
  executablePath?: string
  channel?: string
  env?: Record<string, string | undefined>
  slowMo?: number
  timeout?: number
  proxy?: { server: string; bypass?: string; username?: string; password?: string }
  downloadsPath?: string
  tracesDir?: string
  devtools?: boolean
  firefoxUserPrefs?: Record<string, string | number | boolean>
  chromiumSandbox?: boolean
  handleSIGINT?: boolean
  handleSIGTERM?: boolean
  handleSIGHUP?: boolean
}
/** `profile` is the folder a browser keeps between runs. Without one it gets a scratch folder. `renews` is set for a
 *  browser whose contexts are passed on from one test to the next. */
type StartOptions = LaunchOptions & { profile?: string; renews?: boolean }

const cacheDir = () => {
  const set = process.env.PLAYWRIGHT_BROWSERS_PATH
  if (set && set !== '0') return set
  if (windows) return join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData/Local'), 'ms-playwright')
  return process.platform === 'darwin' ? join(homedir(), 'Library/Caches/ms-playwright') : join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'ms-playwright')
}

/** The newest installed build of one browser, newest first by build number. */
function newest(prefix: string, files: string[]): string | undefined {
  const root = cacheDir()
  if (!existsSync(root)) return
  const builds = readdirSync(root)
    .filter((name) => name.startsWith(`${prefix}-`) && /-\d+$/.test(name))
    .sort((a, b) => Number(b.slice(prefix.length + 1)) - Number(a.slice(prefix.length + 1)))
  for (const build of builds) {
    if (!existsSync(join(root, build, 'INSTALLATION_COMPLETE'))) continue
    for (const file of files) if (existsSync(join(root, build, file))) return join(root, build, file)
  }
}

const systemChrome = () => [
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ...(windows ? [process.env.LOCALAPPDATA, process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)']].flatMap((folder) => (folder ? [join(folder, 'Google/Chrome/Application/chrome.exe')] : [])) : []),
].find((path) => existsSync(path))

const shell = ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell', 'chrome-headless-shell-mac-arm64/chrome-headless-shell', 'chrome-headless-shell-mac-x64/chrome-headless-shell', 'chrome-mac/headless_shell', 'chrome-headless-shell-win64/chrome-headless-shell.exe', 'chrome-headless-shell-linux-arm64/chrome-headless-shell']
const full = ['chrome-linux64/chrome', 'chrome-linux/chrome', 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium', 'chrome-win64/chrome.exe', 'chrome-linux-arm64/chrome']

/** Finds a browser that is already on the machine. Bonker never downloads one by itself. */
export function findBrowser(engine: EngineName, options: LaunchOptions = {}): string {
  if (options.executablePath) return options.executablePath
  const fromEnv = process.env[`BONKER_${engine.toUpperCase()}`]
  if (fromEnv) return fromEnv
  let found: string | undefined
  if (engine === 'webkit') found = newest('webkit', ['pw_run.sh', 'Playwright.exe'])
  else if (engine === 'firefox') found = newest('firefox', ['firefox/firefox', 'firefox/Nightly.app/Contents/MacOS/firefox', 'firefox/firefox.exe'])
  else if (options.channel?.startsWith('chrome')) found = systemChrome()
  else {
    const wantsFull = options.headless === false || options.channel === 'chromium'
    found = wantsFull ? newest('chromium', full) : newest('chromium_headless_shell', shell) ?? newest('chromium', full)
    found ??= systemChrome()
  }
  if (!found) throw new Error(`No ${{ chromium: 'Chromium', webkit: 'WebKit', firefox: 'Firefox' }[engine]} build found on this machine.\nInstall one with: npx playwright install ${engine}`)
  return found
}

const chromiumArgs = (options: StartOptions) => [
  '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check', '--no-startup-window', '--no-service-autorun',
  '--disable-field-trial-config', '--disable-background-networking', '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-back-forward-cache', '--disable-breakpad',
  '--disable-client-side-phishing-detection', '--disable-component-extensions-with-background-pages', '--disable-component-update',
  '--disable-default-apps', '--disable-dev-shm-usage', '--disable-extensions', '--disable-hang-monitor', '--disable-ipc-flooding-protection',
  '--disable-popup-blocking', '--disable-prompt-on-repost', '--disable-search-engine-choice-screen', '--disable-infobars', '--allow-pre-commit-input',
  // Without `site-per-process` a page's frames share its process and answer on its session. One that asks for a process
  // of its own, with the header `Origin-Agent-Cluster: ?1`, still gets it, and can be as busy as it likes.
  // DeferRendererTasksAfterInput holds a page's timers and messages back after every click and key until a frame
  // is on the screen. Nobody watches this screen, and each click cost 16 ms.
  '--disable-features=AcceptCHFrame,AvoidUnnecessaryBeforeUnloadCheckSync,DeferRendererTasksAfterInput,DestroyProfileOnBrowserClose,DialMediaRouteProvider,GlobalMediaControls,HttpsUpgrades,IsolateOrigins,site-per-process,LensOverlay,MediaRouter,PaintHolding,ThirdPartyStoragePartitioning,Translate,AutoDeElevate,OptimizationHints,RenderDocument,AvoidCorsURLLoaderRestartOnRedirect,TcpPortRandomizationWin,HttpsFirstBalancedModeAutoEnable',
  // The whole Chrome asks Google for the time, a search page and a list of accounts as it starts.
  '--disable-features=NetworkTimeServiceQuerying,PreconnectToSearch,AimEnabled', '--disable-sync', '--disable-stack-profiler',
  '--enable-features=CDPScreenshotNewSurface,SkipListAccountsWithoutGaiaCookies', '--force-color-profile=srgb', '--metrics-recording-only', '--password-store=basic', '--use-mock-keychain',
  '--export-tagged-pdf', '--edge-skip-compat-layer-relaunch', '--enable-automation', '--unsafely-disable-devtools-self-xss-warnings',
  // Without a graphics card, Chromium gives a page no WebGL at all unless it may draw it on the processor.
  '--enable-unsafe-swiftshader',
  ...(options.headless === false ? [] : ['--headless', '--hide-scrollbars', '--mute-audio', '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4']),
  ...(options.chromiumSandbox ? [] : ['--no-sandbox']),
  ...(options.devtools ? ['--auto-open-devtools-for-tabs'] : []),
  // A context's next tab moves in with the one before, where the site's scripts are compiled already. Chromium
  // would compile them again on another thread while they stream in, so there it doesn't.
  ...(options.renews ? ['--renderer-process-limit=1', '--disable-features=ScriptStreaming'] : []),
]
/** Chromium listens to the last list of features only, so all of them go into one, a test's own included. */
function oneList(args: string[]) {
  const flag = '--disable-features='
  const off = args.filter((arg) => arg.startsWith(flag))
  return off.length < 2 ? args : [...args.filter((arg) => !off.includes(arg)), flag + [...new Set(off.flatMap((arg) => arg.slice(flag.length).split(',')))].filter(Boolean).join(',')]
}

/** A browser that comes up before anybody asks for it, while the rest of Bonker is still loading. The first
 *  launch takes it when it wants the same one, and ends it otherwise. */
export function startAhead(engine: EngineName, options: LaunchOptions) {
  try { ahead = { wanted: JSON.stringify([engine, options]), browser: start(engine, options) } } catch { /* the launch says what is wrong */ }
}
let ahead: { wanted: string; browser: ReturnType<typeof start> } | undefined

/** Starts a browser and hands back the pipe to it, plus the cleanup for its scratch profile. */
export function start(engine: EngineName, options: StartOptions = {}): { pipe: Pipe; cleanup: () => void } {
  const early = ahead
  ahead = undefined
  if (early?.wanted === JSON.stringify([engine, options])) return early.browser
  if (early) void early.browser.pipe.kill()
  const command = findBrowser(engine, options)
  const env = { ...process.env, ...options.env } as NodeJS.ProcessEnv
  const folder = scratch('browser')
  let args: string[]
  if (engine === 'chromium') {
    args = [...chromiumArgs(options), `--user-data-dir=${options.profile || folder}`]
    if (options.proxy) args.push(`--proxy-server=${options.proxy.server}`, `--proxy-bypass-list=${['<-loopback>', options.proxy.bypass].filter(Boolean).join(';')}`)
  } else if (engine === 'firefox') {
    // A snap's own variables make Firefox look for its profile inside that snap.
    delete env.SNAP_NAME
    delete env.SNAP_INSTANCE_NAME
    args = ['-no-remote', ...(options.headless === false ? ['-wait-for-browser', '-foreground'] : ['-headless']), '-profile', folder, '-juggler-pipe', '-silent']
  } else {
    env.CURL_COOKIE_JAR_PATH ??= join(folder, 'cookiejar.db')
    args = ['--inspector-pipe', '--no-startup-window', ...(options.headless === false ? [] : ['--headless']), ...(process.platform === 'darwin' ? [`--user-data-dir=${folder}`] : windows ? ['--disable-accelerated-compositing'] : [])]
  }
  const drop = options.ignoreDefaultArgs
  if (drop === true) args = args.filter((arg) => /pipe|profile|user-data-dir/.test(arg) || arg === folder)
  else if (drop) args = args.filter((arg) => !drop.includes(arg))
  args.push(...(options.args ?? []))
  if (engine === 'chromium') args = oneList(args)
  const pipe = command.endsWith('.sh') ? new Pipe('/bin/bash', [command, ...args], env) : new Pipe(command, args, env)
  const cleanup = () => discard(folder)
  void pipe.exited.then(cleanup)
  return { pipe, cleanup }
}
