// The contract between the shared API and one browser engine. Everything a test can see is written
// once above this line; each engine only translates it to its own protocol.
import type { LaunchOptions } from './launch.ts'

export type Size = { width: number; height: number }
export type Rect = { x: number; y: number; width: number; height: number }
export type Cookie = { name: string; value: string; domain: string; path: string; expires: number; httpOnly: boolean; secure: boolean; sameSite: 'Strict' | 'Lax' | 'None' }
export type Header = { name: string; value: string }
export type Remote = { type: string; subtype?: string; value?: any; objectId?: string; description?: string }
export type RemoteArg = { value?: any; objectId?: string }
export type MouseButton = 'left' | 'right' | 'middle'

/** A login for pages and servers that ask for one, on every origin or on one. `send` is for requests made from the test. */
export type Login = { username: string; password: string; origin?: string; send?: 'unauthorized' | 'always' }
/** Who a server said it was. Times are in seconds. */
export type Certificate = { issuer?: string; protocol?: string; subjectName?: string; validFrom?: number; validTo?: number }

/** Everything about a page that a context option or `emulateMedia` can change. */
export type Emulation = {
  viewport: Size | null
  screen?: Size
  deviceScaleFactor?: number
  isMobile?: boolean
  hasTouch?: boolean
  userAgent?: string
  locale?: string
  timezoneId?: string
  javaScriptEnabled?: boolean
  bypassCSP?: boolean
  offline?: boolean
  headers?: Record<string, string>
  credentials?: Login[]
  ignoreHTTPSErrors?: boolean
  media?: 'screen' | 'print' | null
  colorScheme?: 'light' | 'dark' | 'no-preference' | null
  reducedMotion?: 'reduce' | 'no-preference' | null
  forcedColors?: 'active' | 'none' | null
  contrast?: 'more' | 'no-preference' | null
}

export type KeyStroke = { type: 'down' | 'up'; key: string; code: string; keyCode: number; location: number; text?: string; modifiers: number; repeat: boolean }
export type ShotOptions = { rect: Rect; type: 'png' | 'jpeg' | 'webp'; quality?: number; wholePage: boolean; transparent: boolean; cssScale: boolean; compact?: boolean }

export type RequestInfo = {
  id: string; frameId?: string; documentId?: string; url: string; method: string; headers: Record<string, string>
  postData?: Buffer; resourceType: string; redirectedFrom?: string; time: number
  /** The document that asks, when its request is reported before `frameNavigated` for that document. */
  upcoming?: string
}
export type ResponseInfo = { id: string; url: string; status: number; statusText: string; headers: Record<string, string>; fromCache?: boolean; fromServiceWorker?: boolean; remoteAddress?: { ipAddress: string; port: number }; timing?: ResponseTiming; protocol?: string; certificate?: Certificate; /** The headers as they went over the wire follow in `rawHeaders`. */ raw?: boolean }
/** Milliseconds after the request began, or -1 for a step that did not happen. */
export type ResponseTiming = { domainLookupStart: number; domainLookupEnd: number; connectStart: number; secureConnectionStart: number; connectEnd: number; requestStart: number; responseStart: number }
/** What an engine only knows about an answer once all of it has arrived. */
export type ResponseEnd = Pick<ResponseInfo, 'remoteAddress' | 'protocol' | 'certificate'> & { bodySize?: number; headersSize?: number }
export type Paused = {
  /** Protocol id for answering, which differs from the network id on Chromium. */
  id: string; requestId?: string; frameId?: string; url: string; method: string; headers: Record<string, string>; postData?: Buffer; resourceType: string
  /** The engine's own note of who asked, for sending the answer back there. */
  from?: unknown
}
export type FulfillInfo = { status: number; headers: Header[]; body: Buffer; /** What the body is when no header says so. */ fallbackType: string }
export type ContinueInfo = { url?: string; method?: string; headers?: Record<string, string>; postData?: Buffer }

/** A script that runs beside the page. */
export interface WorkerDriver {
  readonly url: string
  /** Settles when its script has run once. */
  readonly ready: Promise<void>
  evaluate(expression: string): Promise<Remote>
  call(objectId: string, declaration: string, args: RemoteArg[], byValue: boolean): Promise<Remote>
  release(objectId: string): void
}
export type ConsoleInfo = { type: string; text: string; args: Remote[]; contextId?: any; location: { url: string; lineNumber: number; columnNumber: number }; worker?: WorkerDriver }

/** What an engine tells the page above it. Implemented once, by `Page`. */
export interface PageHost {
  frameAttached(id: string, parentId: string | undefined): void
  frameDetached(id: string): void
  frameNavigated(frame: { id: string; parentId?: string; url: string; name?: string; loaderId?: string }, initial: boolean): void
  frameMovedWithin(id: string, url: string): void
  frameLifecycle(id: string, event: 'domcontentloaded' | 'load'): void
  navigationStarted(id: string, loaderId?: string): void
  navigationFailed(id: string | undefined, loaderId: string | undefined, error: string): void
  contextCreated(frameId: string, contextId: any, key: object): void
  contextDestroyed(contextId: any, key: object): void
  /** All contexts of one session, or only those of one frame in it. */
  contextsCleared(key: object, frameId?: string): void
  consoleMessage(message: ConsoleInfo): void
  pageError(error: { name: string; message: string; stack: string }): void
  dialogOpened(dialog: { type: string; message: string; defaultValue: string; answer: (accept: boolean, text?: string) => Promise<void> }): void
  bindingCalled(name: string, payload: string, contextId: any): void
  fileChooserOpened(frameId: string, element: { objectId?: string; backendNodeId?: number }, multiple: boolean): void
  requestSent(info: RequestInfo): void
  responseReceived(info: ResponseInfo): void
  /** Headers with the cookies and the spelling the page is not shown. One call per hop, in order. */
  rawHeaders(id: string, side: 'request' | 'response', headers: Header[]): void
  requestFinished(id: string, end?: ResponseEnd): void
  requestFailed(id: string, error: string): void
  requestPaused(paused: Paused): void
  workerStarted(worker: WorkerDriver): void
  workerEnded(worker: WorkerDriver): void
  socketOpened(id: string, url: string): void
  socketFrame(id: string, direction: 'sent' | 'received', payload: string | Buffer): void
  socketClosed(id: string): void
  screencastFrame(data: Buffer, timestamp: number): void
  crashed(): void
  closed(): void
}

export type RawSession = { send(method: string, params?: any): Promise<any>; onevent: (method: string, params: any) => void; onclose: () => void; detach(): Promise<void> }

/** `patterns` cover at least every address a route matches: text with `*` for anything. `alone` says no other page
 *  can have left a file in memory that this page's routes would have wanted to see. */
export type RouteRules = { patterns: string[]; alone: boolean }
export interface PageDriver {
  host: PageHost
  /** Settles when the page can be driven. */
  ready: Promise<void>
  openerId?: string
  /** We opened it. Not known by every engine. */
  ours?: boolean
  /** It belongs to a person whose browser we joined, and nothing has acted on it. `use` ends that. */
  readonly untouched?: boolean
  use?(): Promise<void>
  evaluate(contextId: any, expression: string): Promise<Remote>
  call(objectId: string, declaration: string, args: RemoteArg[], byValue: boolean): Promise<Remote>
  release(objectId: string): void
  navigate(frameId: string, url: string, referer?: string): Promise<{ loaderId?: string; error?: string }>
  reload(): Promise<void>
  history(delta: number): Promise<boolean>
  emulate(emulation: Emulation, changed?: (keyof Emulation)[]): Promise<void>
  mouse(type: 'move' | 'down' | 'up', x: number, y: number, button: MouseButton | 'none', buttons: number, modifiers: number, clickCount: number): Promise<void>
  wheel(x: number, y: number, deltaX: number, deltaY: number, modifiers: number): Promise<void>
  tap(x: number, y: number, modifiers: number): Promise<void>
  key(stroke: KeyStroke): Promise<void>
  insertText(text: string): Promise<void>
  screenshot(options: ShotOptions): Promise<Buffer>
  startScreencast(size: Size, quality: number): Promise<void>
  stopScreencast(): Promise<void>
  /** With `rules`, an engine that has `sorts` stops only the requests that can match, and keeps its cache. */
  setRouting(on: boolean, rules?: RouteRules): Promise<void>
  readonly sorts?: boolean
  fulfill(paused: Paused, answer: FulfillInfo): Promise<void>
  proceed(paused: Paused, changes: ContinueInfo): Promise<void>
  abort(paused: Paused, reason: string): Promise<void>
  body(requestId: string): Promise<Buffer>
  setInitScripts(sources: string[]): Promise<void>
  addBinding(name: string): Promise<void>
  setFileChooser(on: boolean): Promise<void>
  contentFrameId(objectId: string): Promise<string | undefined>
  setFiles(objectId: string, paths: string[]): Promise<void>
  adoptNode(contextId: any, backendNodeId: number): Promise<Remote>
  collectGarbage(): Promise<void>
  pdf(options: Record<string, any>): Promise<Buffer>
  bringToFront(): Promise<void>
  /** A raw protocol session, for code that speaks the Chrome protocol itself. */
  session(): Promise<RawSession>
  close(runBeforeUnload: boolean): Promise<void>
}

/** With JavaScript off, promises and timers never run in the page's own world, so ours runs in one beside it. */
export const ownWorld = '__bonker'

export interface ContextHost {
  pageCreated(driver: PageDriver): PageHost
  serviceWorkerStarted(worker: WorkerDriver): void
  serviceWorkerEnded(worker: WorkerDriver): void
  serviceWorkerSaid(message: ConsoleInfo): void
  /** Something else runs in the context, such as a worker that pages share. */
  guestSeen(type: string): void
  downloadStarted(info: { pageDriver?: PageDriver; id: string; url: string; name?: string }): void
  downloadNamed(id: string, name: string): void
  /** `path` is where the file went, when that isn't the folder we asked for. */
  downloadFinished(id: string, error?: string, path?: string): void
}

export interface ContextDriver {
  host: ContextHost
  /** What pages opened later start with. Only for an engine that can't hold a new page still until it is set up. */
  preparePages?(setup: { scripts: string[]; binding?: string; routing: boolean; headers?: Record<string, string> }): Promise<void>
  newPage(): Promise<PageDriver>
  cookies(): Promise<Cookie[]>
  setCookies(cookies: Cookie[]): Promise<void>
  clearCookies(): Promise<void>
  grantPermissions(origin: string | undefined, permissions: string[]): Promise<void>
  clearPermissions(): Promise<void>
  setGeolocation(position: { latitude: number; longitude: number; accuracy?: number } | undefined): Promise<void>
  cancelDownload?(id: string): Promise<void>
  /** Takes in the tabs that are already open, and those the person opens from now on. */
  join?(): Promise<void>
  /** Hands on what the browser keeps for this context, the process with its compiled scripts above all. The pages
   *  stop for good and stay open, so the next owner's first tab moves in with them. */
  passOn?(options: ContextDriverOptions): Promise<ContextDriver>
  /** The browser can't be told to clear a site, so its last page goes back to each one for that before it is passed
   *  on, and opens the next owner's first tab. Such a tab shares its process, and any other starts a new one. */
  readonly clearsByPage?: boolean
  /** Forgets everything the owner before left with the browser, once its pages are closed. `page` is one of ours. */
  sweep?(page: PageDriver, origins: string[]): Promise<void>
  close(): Promise<void>
}

export type ContextDriverOptions = { emulation: Emulation; downloadsPath: string; acceptDownloads: boolean; proxy?: LaunchOptions['proxy']; /** Who to say we are when the proxy asks. */ login?: { username?: string; password?: string } }

export interface BrowserDriver {
  version: string
  onclose: () => void
  newContext(options: ContextDriverOptions): Promise<ContextDriver>
  /** The context the browser came with: that of a profile folder, or of the person whose browser we joined. */
  ownContext?(options: ContextDriverOptions): Promise<ContextDriver>
  /** A raw protocol session with the browser itself. */
  session?(): Promise<RawSession>
  close(): Promise<void>
  kill(): void
}
