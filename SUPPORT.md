# Getting help

- **How do I write a test?** Bonker answers to Playwright's names, so
  [Playwright's documentation](https://playwright.dev/docs/intro) applies. What is missing is in
  [this list](docs/PLAYWRIGHT.md).
- **How do I use the commands?** `bonker help`, or `bonker help click` for one of them. `bonker doctor` says what is
  missing on your machine.
- **A test passes in Playwright and fails here.** That is a bug. [Open an issue](https://github.com/andreaskruszakin/Bonker/issues/new/choose)
  with the test.
- **A test fails at random.** `bonker flaky tests/cart.spec.ts:41` runs it alone, slowed down and next to the rest of its file, and
  says which of the three breaks it. Put that answer in the issue.
