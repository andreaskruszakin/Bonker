/**
 * The browser every tool gets, so that a difference is the tool's own: Chromium from the installed Playwright.
 * CHROME_PATH, BENCH_CHROMIUM and CHROMEDRIVER_PATH name others.
 */
import { globSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const here = import.meta.dirname;
function installed(name, tool = 'playwright') {
  try {
    const { registry } = createRequire(import.meta.url)(`./engines/${tool}/node_modules/playwright-core/lib/coreBundle`).registry;
    return registry.findExecutable(name).executablePathOrDie('javascript');
  } catch (error) {
    throw new Error('A browser or a tool is missing. Run: sh bench/suites/setup.sh', { cause: error });
  }
}
/** The one without a window, which Playwright, Flashwright and Bonker take by themselves. */
export const headlessShell = () => process.env.BENCH_CHROMIUM ?? installed('chromium-headless-shell');
/** WebKit and Firefox, which speak a protocol of Playwright's own that changes with its version. Flashwright gets its own build, and Bonker the one of Playwright. */
export const otherBrowser = (name, tool) => installed(name, tool.startsWith('flashwright') ? 'flashwright' : 'playwright');
/** The whole browser. Cypress and the tools that speak WebDriver can't use the other one. */
export const wholeChrome = () => process.env.CHROME_PATH ?? installed('chromium');
export function chromedriver() {
  const [found] = process.env.CHROMEDRIVER_PATH ? [process.env.CHROMEDRIVER_PATH] : globSync('.browsers/chromedriver/*/*/chromedriver{,.exe}', { cwd: here }).map(file => join(here, file));
  if (!found)
    throw new Error('ChromeDriver is missing. Run: sh bench/suites/setup.sh');
  return found;
}
