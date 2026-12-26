# Contributing

The two most useful things you can send are a Playwright test that behaves differently in Bonker, and a place where
Bonker waits for nothing.

## Build and test

You need Node 22.15 or newer, pnpm, and FFmpeg for the films.

```sh
pnpm install
pnpm exec playwright install chromium webkit firefox
node scripts/build.mjs --fast    # or `pnpm build`, which writes the types too
pnpm typecheck
pnpm test                        # Bonker tests itself, in all three engines
```

While you work, run one file in one engine: `node dist/cli.js test early --project chromium`. Build first, because the
tests use `dist/`.

`pnpm exec playwright test -c tests/playwright.config.ts` runs every `*parity.spec.ts` on Playwright. The same files run
on Bonker, and both have to pass.

[AGENTS.md](AGENTS.md) says what each folder holds. [Decisions](docs/DECISIONS.md) says why things are the way they
are, with the numbers that settled them. Read the part about waiting before you change a wait.

## What a change needs

- **A difference from Playwright** starts as a test in a `*parity.spec.ts` that passes there. Where Bonker copies a name, it
  copies the behaviour.
- **A fix** comes with a test that fails without it.
- **A speedup** comes with a number before and after, from [`bench/`](bench/README.md), and both taken in the same run. A shared machine changes
  its mind every minute, so let the two builds take turns and give the median.
- **A shorter wait** needs the reason why the page can't need the time. "It passed" is no reason: run the test a few hundred
  times on a machine that is short of processor. We have put back more waits than we have removed.
- **A change in behaviour** updates the [spec](openspec/specs/bonker/spec.md) and the [changelog](docs/CHANGELOG.md).

One change per pull request. Say what was wrong first, then what you did.

CI runs the whole suite on Linux, macOS and Windows. A test that fails there at random counts as a bug in Bonker, so
please don't add a retry or a sleep to get past it.

## Written with an agent?

Fine. Most of Bonker was. Say so in the pull request, and check what it claims by hand before you send it.

## License

What you send is licensed under the [Apache License 2.0](LICENSE), like the rest of the project.
