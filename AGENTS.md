# Bonker

A browser driver for agents and tests, in one TypeScript package. It drives Chromium, WebKit
and Firefox over a private pipe, runs Playwright test files unchanged, and has commands an agent types in a shell.

## Run

- `pnpm install`, then `pnpm build` (types included) or `node scripts/build.mjs --fast` while you work.
- `pnpm typecheck`, then `pnpm test`: Bonker tests itself, in all three engines.
- `pnpm exec playwright test -c tests/playwright.config.ts` runs every `*parity.spec.ts` on Playwright.
  What those files expect has to be true there first, so a new Playwright feature starts as a test in one.
- `node scripts/compare-playwright.mjs` after a change to the API. It rewrites [the list of what is
  missing](docs/PLAYWRIGHT.md), which a test checks against the code. Build again after it.
- A release holds the starter for four systems, which needs [Zig](https://ziglang.org) as `zig`, or in `ZIG`. `npm pack`
  fails without it. Any C compiler will do while you work.
- `node scripts/try-package.mjs` packs Bonker, installs it in an empty folder and follows the README.
- The [spec](openspec/specs/bonker/spec.md) passes
  `npx --yes @fission-ai/openspec@1.14.3 validate --specs --strict`.

## Where things are

| Folder | What it holds |
| --- | --- |
| `src/engine/` | The pipe and the three protocols. `driver.ts` is the contract every engine meets |
| `src/page/` | Code that runs inside the page: finding, waiting, roles and names, the clock |
| `src/api/` | `Page`, `Locator`, `Frame` and the rest, with Playwright's names and behaviour. `motion.ts` is ours |
| `src/runner/` | `bonker test`: config, fixtures, workers, `expect`, reporters |
| `src/trace/` | `trace.zip` in Playwright's format, `bonker trace` and the HTML report. Loads when a trace or a report is asked for |
| `src/agent/` | The shell commands, the background session, before and after pictures, MCP |
| `starter/` | The C program that sends a command to that session on Linux and macOS. `src/agent/remote.ts` says the same in TypeScript, so change both |
| `src/media/` | PNG decoding and naming a curve from samples |
| `bench/` | The same script on both tools, the raw rows, and the charts drawn from them |

## Decisions that hold

- Where Bonker copies a Playwright name, it copies the behaviour too. A difference is a bug.
- A test that fails at random is worse than a slow one. Speed comes from fewer round trips and from
  waiting inside the page, never from skipping a check. The waiting rules are in [DECISIONS](docs/DECISIONS.md).
- Every length of time is in milliseconds.
- Never bundle a browser, FFmpeg, a font or a private design asset.
- Quote a speed only next to what it was measured against, and draw it from `bench/`.
- The repo is public since 25-12-2026, so nothing private goes in it: no internal hosts, home paths or app
  names. Uploading to npm needs Andreas's decision.
- It is under the Apache License 2.0 from 0.4.0 on, and MIT before that. Code taken from another project is named in [NOTICE](NOTICE).
- The version in the README's badge and install line changes in the release and never before it. It once named
  a release that wasn't out, and everybody who followed it got a 404.
- Video masters stay in `exports/` through Git LFS. The film's scene lives in `film/`.
