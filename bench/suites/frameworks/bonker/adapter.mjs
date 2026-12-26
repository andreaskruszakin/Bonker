import { join, resolve } from 'node:path';
import { passedTests, playwrightFiles } from '../playwright-port.mjs';

/** The checkout this file is in, or another one that is built. */
const checkout = resolve(process.env.BONKER_DIR ?? join(import.meta.dirname, '../../../..'));

export default {
  label: 'Bonker',
  package: 'bonker-browser',
  manifest: join(checkout, 'package.json'),
  /** The files Playwright gets, down to the import of `@playwright/test`. */
  files: playwrightFiles,
  command: ({ workers, node }) => ({ command: node, args: [join(checkout, 'dist/cli.js'), 'test', `--workers=${workers}`], env: {} }),
  passed: passedTests,
};
