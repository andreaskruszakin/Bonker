# What an agent reads, and how long it waits

Four command line tools an agent can drive a browser with, in the same Chromium, on one busy Linux machine on
26 December 2026: Bonker 0.4.2, [agent-browser](https://github.com/vercel-labs/agent-browser) 0.45.1,
[FlashBrowse](https://github.com/nhrbuilds/flashbrowse) 1.14.1 and Playwright CLI 0.1.27.

## Tokens

`node bench/agents/tokens.mjs 3` writes `tokens.jsonl`. It opens four public pages and counts what each tool prints of
the whole page, and then clicks one button on a page with 400 rows, [rows.html](rows.html).

| Tool | Hacker News, a GitHub repo, a Wikipedia article and an MDN page | After a click among 400 rows |
| --- | ---: | ---: |
| agent-browser, only buttons and links | 28,994 | 52 |
| FlashBrowse | 35,200 | 69 |
| Bonker | 35,303 | 91 |
| agent-browser | 56,487 | 74 |
| Playwright CLI | 81,018 | 214 |

Each number is the median of three rounds, and the first column adds up the four pages.

- Tokens are counted with OpenAI's `o200k`, because Claude's tokenizer isn't public. Compare the tools with it and don't read a bill off it.
- Playwright CLI prints the name of a file with the page in it. An agent has to open that file, so it counts.
- `bonker open` shows the first 200 lines of a page. The table counts `bonker look --all`, the whole page, so it is
  the same job for every tool. An agent that only opens a page reads less.
- The first row leaves the text of the page out. It is enough to click on something, and too little to answer a question about the page.
- The four pages change every day, so your numbers will differ from ours.

## Time

`node bench/agents/time.mjs 10` writes `time.jsonl`: open [checkout.html](../../examples/checkout.html), fill in a name,
place the order, close. The tools take turns.

| Tool | Time |
| --- | ---: |
| Bonker | 0.50 s |
| agent-browser | 0.57 s |
| FlashBrowse | 2.35 s |
| Playwright CLI | 3.67 s |

agent-browser needs a `snapshot` before it can act and another to see what happened, and both are in its time.

## Run it yourself

```sh
cd bench/agents && npm install && cd ../..
BONKER=./dist/bonker-linux-x64 FLASHBROWSE=/path/to/flashbrowse node bench/agents/tokens.mjs 3
```

FlashBrowse is installed from its own repo. The scripts look for the Chromium that Playwright downloads on Linux.
