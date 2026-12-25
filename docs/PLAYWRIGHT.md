# What Bonker has of Playwright

Written by `node scripts/compare-playwright.mjs`, which reads the type files of Playwright 1.63.0. Don't edit it by hand: a test fails when it stops being true.

Bonker has 761 of 838 methods and properties, and 1047 of the 1311 options those methods take. Everything below is missing. Using it throws an error that names it.

## Page

Missing: `ariaSnapshotJSON`, `cancelPickLocator`, `coverage`, `pickLocator`, `screencast`.

- `evaluate` without `exposeFunctions`
- `evaluateHandle` without `exposeFunctions`
- `addInitScript` without `exposeFunctions`
- `waitForFunction` without `signal`
- `waitForSelector` without `signal`
- `ariaSnapshot` without `signal`
- `check` without `scroll`, `signal`
- `click` without `scroll`, `signal`
- `dblclick` without `scroll`, `signal`
- `dispatchEvent` without `signal`
- `dragAndDrop` without `scroll`, `signal`
- `fill` without `signal`
- `focus` without `signal`
- `getAttribute` without `signal`
- `goBack` without `signal`
- `goForward` without `signal`
- `goto` without `signal`
- `hover` without `scroll`, `signal`
- `innerHTML` without `signal`
- `innerText` without `signal`
- `inputValue` without `signal`
- `isChecked` without `signal`
- `isDisabled` without `signal`
- `isEditable` without `signal`
- `isEnabled` without `signal`
- `press` without `signal`
- `reload` without `signal`
- `screenshot` without `signal`
- `selectOption` without `signal`
- `setChecked` without `scroll`, `signal`
- `setContent` without `signal`
- `setInputFiles` without `signal`
- `tap` without `scroll`, `signal`
- `textContent` without `signal`
- `type` without `signal`
- `uncheck` without `scroll`, `signal`
- `waitForEvent` without `signal`
- `waitForLoadState` without `signal`
- `waitForNavigation` without `signal`
- `waitForRequest` without `signal`
- `waitForResponse` without `signal`
- `waitForURL` without `signal`

## Frame

- `evaluate` without `exposeFunctions`
- `evaluateHandle` without `exposeFunctions`
- `waitForFunction` without `signal`
- `waitForSelector` without `signal`
- `check` without `scroll`, `signal`
- `click` without `scroll`, `signal`
- `dblclick` without `scroll`, `signal`
- `dispatchEvent` without `signal`
- `dragAndDrop` without `scroll`, `signal`
- `fill` without `signal`
- `focus` without `signal`
- `getAttribute` without `signal`
- `goto` without `signal`
- `hover` without `scroll`, `signal`
- `innerHTML` without `signal`
- `innerText` without `signal`
- `inputValue` without `signal`
- `isChecked` without `signal`
- `isDisabled` without `signal`
- `isEditable` without `signal`
- `isEnabled` without `signal`
- `press` without `signal`
- `selectOption` without `signal`
- `setChecked` without `scroll`, `signal`
- `setContent` without `signal`
- `setInputFiles` without `signal`
- `tap` without `scroll`, `signal`
- `textContent` without `signal`
- `type` without `signal`
- `uncheck` without `scroll`, `signal`
- `waitForLoadState` without `signal`
- `waitForNavigation` without `signal`
- `waitForURL` without `signal`

## Locator

Missing: `ariaSnapshotJSON`, `normalize`, `visible`, `waitForFunction`.

- `evaluate` without `exposeFunctions`, `signal`
- `evaluateHandle` without `exposeFunctions`, `signal`
- `ariaSnapshot` without `signal`
- `blur` without `signal`
- `boundingBox` without `signal`
- `check` without `scroll`, `signal`
- `clear` without `signal`
- `click` without `scroll`, `signal`
- `dblclick` without `scroll`, `signal`
- `dispatchEvent` without `signal`
- `dragTo` without `scroll`, `signal`
- `drop` without `signal`
- `fill` without `signal`
- `focus` without `signal`
- `getAttribute` without `signal`
- `hover` without `scroll`, `signal`
- `innerHTML` without `signal`
- `innerText` without `signal`
- `inputValue` without `signal`
- `isChecked` without `signal`
- `isDisabled` without `signal`
- `isEditable` without `signal`
- `isEnabled` without `signal`
- `press` without `signal`
- `pressSequentially` without `signal`
- `screenshot` without `signal`
- `scrollIntoViewIfNeeded` without `signal`
- `selectOption` without `signal`
- `selectText` without `signal`
- `setChecked` without `scroll`, `signal`
- `setInputFiles` without `signal`
- `tap` without `scroll`, `signal`
- `textContent` without `signal`
- `type` without `signal`
- `uncheck` without `scroll`, `signal`
- `waitFor` without `signal`

## ElementHandle

- `$` without `strict`
- `waitForSelector` without `signal`
- `check` without `scroll`, `signal`
- `click` without `scroll`, `signal`
- `dblclick` without `scroll`, `signal`
- `fill` without `signal`
- `hover` without `scroll`, `signal`
- `press` without `signal`
- `screenshot` without `signal`
- `scrollIntoViewIfNeeded` without `signal`
- `selectOption` without `signal`
- `selectText` without `signal`
- `setChecked` without `scroll`, `signal`
- `setInputFiles` without `signal`
- `tap` without `scroll`, `signal`
- `type` without `signal`
- `uncheck` without `scroll`, `signal`
- `waitForElementState` without `signal`
- `evaluate` without `exposeFunctions`
- `evaluateHandle` without `exposeFunctions`

## JSHandle

- `evaluate` without `exposeFunctions`
- `evaluateHandle` without `exposeFunctions`

## BrowserContext

Missing: `credentials`, `debugger`, `setStorageState`.

- `addInitScript` without `exposeFunctions`
- `storageState` without `credentials`, `indexedDB`, `opfs`
- `waitForEvent` without `signal`

## Browser

Missing: `bind`, `unbind`.

- `newContext` without `clientCertificates`, `logger`
- `newPage` without `clientCertificates`, `logger`

## BrowserType

- `connectOverCDP` without `artifactsDir`, `wsEndpoint`
- `connect` without `exposeNetwork`
- `launch` without `artifactsDir`, `firefoxUserPrefs`, `logger`
- `launchPersistentContext` without `artifactsDir`, `clientCertificates`, `firefoxUserPrefs`, `logger`
- `launchServer` without `artifactsDir`, `firefoxUserPrefs`, `host`, `logger`, `wsPath`

## Route

- `fetch` without `signal`

## WebSocket

- `waitForEvent` without `signal`

## APIRequestContext

Missing: `tracing`.

- `delete` without `signal`
- `fetch` without `signal`
- `get` without `signal`
- `head` without `signal`
- `patch` without `signal`
- `post` without `signal`
- `put` without `signal`
- `storageState` without `indexedDB`, `opfs`

## ConsoleMessage

Missing: `worker`.

## FileChooser

- `setFiles` without `signal`

## Worker

None of it.

## Tracing

Missing: `startHar`, `stopHar`.

- `group` without `location`
- `start` without `live`, `name`, `screenshots`, `snapshots`, `sources`, `title`
- `startChunk` without `name`, `title`
- `stop` without `path`
- `stopChunk` without `path`

## Coverage

None of it.

## Screencast

None of it.

## Credentials

None of it.

## Debugger

None of it.

## TestInfo

- `snapshotPath` without `kind`

## TestStepInfo

None of it.

## TestType

- `only` without `lock`
- `describe` without `lock`
- `skip` without `lock`
- `fixme` without `lock`
- `fail` without `lock`
- `step` without `location`, `params`, `subtitle`

## LocatorAssertions

- `toBeAttached` without `signal`
- `toBeChecked` without `signal`
- `toBeDisabled` without `signal`
- `toBeEditable` without `signal`
- `toBeEmpty` without `signal`
- `toBeEnabled` without `signal`
- `toBeFocused` without `signal`
- `toBeHidden` without `signal`
- `toBeInViewport` without `signal`
- `toBeVisible` without `signal`
- `toContainClass` without `signal`
- `toContainText` without `signal`
- `toHaveAccessibleDescription` without `signal`
- `toHaveAccessibleErrorMessage` without `signal`
- `toHaveAccessibleName` without `signal`
- `toHaveAttribute` without `signal`
- `toHaveClass` without `signal`
- `toHaveCount` without `signal`
- `toHaveCSS` without `signal`
- `toHaveId` without `signal`
- `toHaveJSProperty` without `signal`
- `toHaveRole` without `signal`
- `toHaveScreenshot` without `signal`
- `toHaveText` without `signal`
- `toHaveValue` without `signal`
- `toHaveValues` without `signal`
- `toMatchAriaSnapshot` without `name`, `signal`, `timeout`

## PageAssertions

- `toHaveScreenshot` without `signal`
- `toHaveTitle` without `signal`
- `toHaveURL` without `signal`
- `toMatchAriaSnapshot` without `name`, `signal`, `timeout`

## GenericAssertions

Missing: `rejects`, `resolves`.

## TestConfig

Missing: `build`, `captureGitInfo`, `failOnFlakyTests`, `preserveOutput`, `reportSlowTests`, `respectGitIgnore`, `retryStrategy`, `tag`, `tsconfig`, `updateSourceMethod`.

## TestProject

Missing: `respectGitIgnore`.

## TestConfigWebServer

Missing: `wait`.

## PlaywrightTestOptions

Missing: `clientCertificates`.

## PlaywrightWorkerOptions

Missing: `connectOptions`, `reuseContext`.

## PlaywrightTestArgs

Missing: `mount`.
