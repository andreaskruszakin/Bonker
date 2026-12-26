# What Bonker has of Playwright

Written by `node scripts/compare-playwright.mjs`, which reads the type files of Playwright 1.66.1. Don't edit it by hand: a test fails when it stops being true.

Bonker has 799 of 850 methods and properties, and 1114 of the 1336 options those methods take. Everything below is missing. Using it throws an error that names it.

## Page

Missing: `ariaSnapshotJSON`, `cancelPickLocator`, `pickLocator`, `screencast`, `webmcp`.

- `evaluate` without `exposeFunctions`
- `evaluateHandle` without `exposeFunctions`
- `addInitScript` without `exposeFunctions`
- `waitForFunction` without `signal`
- `waitForSelector` without `signal`
- `ariaSnapshot` without `signal`
- `check` without `signal`
- `click` without `signal`
- `dblclick` without `signal`
- `dispatchEvent` without `signal`
- `dragAndDrop` without `signal`
- `fill` without `signal`
- `focus` without `signal`
- `getAttribute` without `signal`
- `goBack` without `signal`
- `goForward` without `signal`
- `goto` without `signal`
- `hover` without `signal`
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
- `setChecked` without `signal`
- `setContent` without `signal`
- `setInputFiles` without `signal`
- `tap` without `signal`
- `textContent` without `signal`
- `type` without `signal`
- `uncheck` without `signal`
- `waitForEvent` without `signal`
- `waitForLoadState` without `signal`
- `waitForNavigation` without `signal`
- `waitForRequest` without `signal`
- `waitForResponse` without `signal`
- `waitForURL` without `signal`

## Frame

Missing: `webmcp`.

- `evaluate` without `exposeFunctions`
- `evaluateHandle` without `exposeFunctions`
- `waitForFunction` without `signal`
- `waitForSelector` without `signal`
- `check` without `signal`
- `click` without `signal`
- `dblclick` without `signal`
- `dispatchEvent` without `signal`
- `dragAndDrop` without `signal`
- `fill` without `signal`
- `focus` without `signal`
- `getAttribute` without `signal`
- `goto` without `signal`
- `hover` without `signal`
- `innerHTML` without `signal`
- `innerText` without `signal`
- `inputValue` without `signal`
- `isChecked` without `signal`
- `isDisabled` without `signal`
- `isEditable` without `signal`
- `isEnabled` without `signal`
- `press` without `signal`
- `selectOption` without `signal`
- `setChecked` without `signal`
- `setContent` without `signal`
- `setInputFiles` without `signal`
- `tap` without `signal`
- `textContent` without `signal`
- `type` without `signal`
- `uncheck` without `signal`
- `waitForLoadState` without `signal`
- `waitForNavigation` without `signal`
- `waitForURL` without `signal`

## Locator

Missing: `ariaSnapshotJSON`.

- `evaluate` without `exposeFunctions`, `signal`
- `evaluateHandle` without `exposeFunctions`, `signal`
- `waitForFunction` without `signal`
- `elementHandle` without `signal`
- `ariaSnapshot` without `signal`
- `blur` without `signal`
- `boundingBox` without `signal`
- `check` without `signal`
- `clear` without `signal`
- `click` without `signal`
- `dblclick` without `signal`
- `dispatchEvent` without `signal`
- `dragTo` without `signal`
- `drop` without `signal`
- `fill` without `signal`
- `focus` without `signal`
- `getAttribute` without `signal`
- `hover` without `signal`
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
- `setChecked` without `signal`
- `setInputFiles` without `signal`
- `tap` without `signal`
- `textContent` without `signal`
- `type` without `signal`
- `uncheck` without `signal`
- `waitFor` without `signal`

## ElementHandle

- `waitForSelector` without `signal`
- `check` without `signal`
- `click` without `signal`
- `dblclick` without `signal`
- `fill` without `signal`
- `hover` without `signal`
- `press` without `signal`
- `screenshot` without `signal`
- `scrollIntoViewIfNeeded` without `signal`
- `selectOption` without `signal`
- `selectText` without `signal`
- `setChecked` without `signal`
- `setInputFiles` without `signal`
- `tap` without `signal`
- `type` without `signal`
- `uncheck` without `signal`
- `waitForElementState` without `signal`
- `evaluate` without `exposeFunctions`
- `evaluateHandle` without `exposeFunctions`

## JSHandle

- `evaluate` without `exposeFunctions`
- `evaluateHandle` without `exposeFunctions`

## BrowserContext

Missing: `credentials`, `debugger`.

- `addInitScript` without `exposeFunctions`
- `newPage` without `background`
- `storageState` without `credentials`
- `waitForEvent` without `signal`

## Browser

Missing: `bind`, `unbind`.

- `newContext` without `clientCertificates`, `logger`
- `newPage` without `clientCertificates`, `logger`

## BrowserType

- `connectOverCDP` without `artifactsDir`
- `connect` without `exposeNetwork`, `launchOptions`
- `launch` without `artifactsDir`, `firefoxUserPrefs`, `logger`
- `launchPersistentContext` without `artifactsDir`, `clientCertificates`, `firefoxUserPrefs`, `logger`
- `launchServer` without `allowedHosts`, `artifactsDir`, `firefoxUserPrefs`, `host`, `logger`, `wsPath`

## Route

- `fetch` without `signal`

## WebSocket

- `waitForEvent` without `signal`

## APIRequestContext

Missing: `addCookies`, `clearCookies`, `cookies`, `tracing`.

- `delete` without `signal`
- `fetch` without `signal`
- `get` without `signal`
- `head` without `signal`
- `patch` without `signal`
- `post` without `signal`
- `put` without `signal`
- `storageState` without `indexedDB`, `opfs`

## FileChooser

- `setFiles` without `signal`

## Worker

- `waitForEvent` without `signal`

## CDPSession

- `send` without `signal`, `timeout`

## Tracing

Missing: `startHar`, `stopHar`.

## Screencast

None of it.

## Credentials

None of it.

## Debugger

None of it.

## TestInfo

- `snapshotPath` without `kind`

## TestType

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

## TestConfig

Missing: `build`, `captureGitInfo`, `reportSlowTests`, `respectGitIgnore`, `tag`, `updateSourceMethod`.

## TestProject

Missing: `respectGitIgnore`, `webServer`.

## PlaywrightTestOptions

Missing: `clientCertificates`.

## PlaywrightWorkerOptions

Missing: `reuseContext`.

## PlaywrightTestArgs

Missing: `mount`.
