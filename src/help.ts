export const help = `Bonker drives a real browser: Chromium, the WebKit in Safari, or Firefox.

Open a page, act on it, prove it. The browser stays open between commands.

  bonker open <url>                 a fresh browser on this page, and its outline. Waits for a server that
                                    is still starting, 10 s or --wait 60s
      --size 390x844  --phone  --device "Pixel 7"  --browser webkit
      --scale 1                 pictures and films are 2x without it
      --dark  --reduced-motion  --login login.json  --headed
      --attach http://127.0.0.1:9222    a tab in a browser that is already open, logins included
  bonker look [target]              the page as an outline. e12 is a ref you can act on
  bonker click <target>             also dblclick, tap, hover, focus, check, uncheck
      --accept ["text"]             say OK to the confirm or prompt it opens
      --right  --with Shift
      --timeout 10s             for one that is still on its way. A still page fails at once without it
  bonker fill <target> <text>       also select <target> <option>, upload <target> <file>
  bonker press <key...>             Enter, Control+K. Also type <text>
  bonker drag <target> <target>     or --by 120,0
  bonker scroll [down|up|top|bottom|pixels|target]
  bonker goto <url>                 also back, reload, tabs, tab <n>, size 768x900, dark, light
  bonker wait <text|time>           up to 10 s for a text to appear
  bonker text [target]              what it says, as plain text
  bonker eval <js>

A target is a ref (e12), the words on the control ("Place order"), or a CSS selector.
Every action answers with what changed, console errors and failed requests.

  bonker expect "Paid by Alex"      waits up to 5 s for it, exit code 1 when it isn't so
  bonker expect <target> <text>     --exact --gone --count 3 --value x --checked --focused --disabled --url /done
  bonker save tests/checkout.spec.ts     everything since open, as a test that runs without an agent
  bonker login login.json           cookies and storage, for --login next time

  bonker shot [file.png] [target]   once motion has ended and images are in. --full, --live
  bonker proof before <url>         pictures at 390 and 1440 wide, then make the change, then
  bonker proof after                the same again, side by side.  --widths  --both  --full  --do "click Menu"
  bonker track <target...>          how it moves, frame by frame: distance, time and easing
      --do "click Open"  --for 600  --json frames.json
  bonker film out.mp4 --for 6s      every frame at its exact time. --at "500 click Save"  --fps 60

  bonker do                         several commands from stdin, one per line, stops at the first failure
  bonker close                      also closes itself after 20 quiet minutes
  bonker sessions                   what is open

  bonker test [files...]            run a project's tests, Playwright files included. bonker test --help
  bonker run <script> [arguments]   a script written for Playwright, as it is, on Bonker
  bonker trace <trace.zip>          what a recorded test did and where it failed, as text
  bonker flaky <file:line>          why a test only sometimes passes: alone, on a slow machine, next to others
      --times 30  --project webkit      10 times each way without it, and it stops once it knows
  bonker servers [stop]             test servers that bonker test --warm left up
  bonker mcp                        the same commands as MCP tools on stdio
  bonker doctor                     what is installed

  --session <name>                  a browser of your own, for agents that work side by side
  --on <url>                        open, run one command, close: bonker shot --on localhost:3000 home.png
`

/** The part of the help that is about one command. A line can name more of them after "also". */
export function helpFor(command: string): string | undefined {
  const lines = help.split('\n')
  const names = (line: string) => [line.trim().split(' ')[1], ...(line.split(/\balso\b/i)[1] ?? '').split(',').map((part) => part.trim().split(/[ .]/)[0])]
  const at = lines.findIndex((line) => line.startsWith('  bonker ') && names(line).includes(command))
  if (at < 0) return
  let end = at + 1
  while (/^ {6,}\S/.test(lines[end] ?? '')) end++
  return `${lines.slice(at, end).join('\n')}\n\nbonker help lists every command.\n`
}
