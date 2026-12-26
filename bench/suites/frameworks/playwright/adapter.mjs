// From the benchmark of Flashwright, Apache-2.0. See NOTICE at the root of this repository.
import { passedTests, playwrightFiles } from '../playwright-port.mjs';

export default {
  label: 'Playwright',
  package: '@playwright/test',
  files: playwrightFiles,
  command: ({ workers, node }) => ({ command: node, args: ['node_modules/@playwright/test/cli.js', 'test', `--workers=${workers}`], env: {} }),
  passed: passedTests,
};
