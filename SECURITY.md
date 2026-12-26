# Security

Please report a security problem through
[the private form](https://github.com/andreaskruszakin/Bonker/security/advisories/new) and not in a public issue. Say
what is affected, how to reproduce it, and which version you have (`bonker --version`). One person looks after Bonker, so give it a few days.

The newest release gets the fixes. Older ones don't.

## What Bonker trusts

- **The pages you open.** A page can run scripts and reach whatever your machine can reach. Chromium runs without its
  sandbox, as it does in Playwright, so point Bonker at your own apps and at sites you trust.
- **The test files and the config you run.** They are programs and run with your rights.
- **Your user account.** The browser hangs on a private pipe and opens no port. The shell commands reach their browser
  through a socket, which on Linux and macOS only your user can open.

So these are bugs we want to hear about: a page that gets out of the browser through Bonker, another user on the machine who can
drive your browser, a saved login or a trace that ends up where it shouldn't, and an install step that runs anything
but the files in the package.

If Playwright's own browser builds have the problem, report it to
[Microsoft](https://github.com/microsoft/playwright/security/policy).
