// What `@playwright/test` resolves to. Test files often import types without saying `type`; Node
// looks for a value under each of those names, so they exist here and hold nothing.
export * from './index.ts'
export { default } from './index.ts'
const nothing = undefined
export {
  nothing as TestInfo, nothing as TestType, nothing as PlaywrightTestConfig, nothing as PlaywrightTestProject, nothing as PlaywrightTestOptions, nothing as PlaywrightTestArgs, nothing as PlaywrightWorkerOptions, nothing as PlaywrightWorkerArgs, nothing as Fixtures, nothing as Expect,
  nothing as FullConfig, nothing as FullProject, nothing as Project, nothing as Config, nothing as ReporterDescription, nothing as BrowserContextOptions, nothing as LaunchOptions, nothing as Cookie, nothing as StorageState, nothing as Mouse, nothing as Keyboard, nothing as Touchscreen, nothing as Clock, nothing as Video,
  nothing as CDPSession, nothing as Tracing, nothing as Selectors, nothing as Worker, nothing as ViewportSize, nothing as Device, nothing as PageScreenshotOptions, nothing as LocatorScreenshotOptions, nothing as HTTPCredentials, nothing as Geolocation, nothing as MatcherReturnType, nothing as ExpectMatcherState, nothing as TestDetails, nothing as TestStepInfo, nothing as Location, nothing as TestInfoError, nothing as WebError, nothing as Coverage, nothing as Accessibility, nothing as APIRequest,
}
