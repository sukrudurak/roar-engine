# The Play sandbox: what it protects and what it does not

When you press **Play** in the editor, the game runs in a separate, locked page (`editor/public/play-frame.html`)
inside a sandboxed frame. This page lists exactly what that protects, how each point is tested, and the limits that
remain. Tests: `scripts/e2e.mjs` with the hostile projects in `scripts/probes.mjs`, in Chromium, Firefox, WebKit and an
iPhone profile (browser engines on a test machine, not physical phones).

## How it is built

| Layer | What it does |
|---|---|
| `sandbox="allow-scripts allow-pointer-lock"` | The game page gets its own, opaque origin: no access to the editor's page, storage or cookies; no pop-ups, no forms, no top-level navigation |
| Content security policy (in the page) | No network at all (`connect-src`, `img-src`, `media-src`, `font-src` only `data:` and `blob:`); scripts only from the site itself; no workers, no inner frames, no forms, no manifest |
| Messages | The editor accepts only messages from that frame, only known types (`ready`, `started`, `stop`, `alive`, `log`), sends the project once, and shows text as text, never HTML |
| Loop guard (`src/loopguard.ts`) | Every loop in a Roar.js script has a time check: after 1.5 s it is stopped and that hook is switched off |
| Limits | 200,000 objects per 2D scene and 100,000 per 3D scene (`Scene.maxObjects`); at most 300 messages a second to the editor; 20 log lines a second shown |
| Watchdogs | The game page sends a heartbeat four times a second with its memory use (where the browser reports it); the editor stops a game that uses more than 1.5 GB, that leaves its page, or that floods it with messages, and says when a game stops responding |
| Stop | Unloads the game page, which ends everything running in it (timers, sounds, physics, WebAssembly) |

## Tested: every one of these is blocked

From the `breakout` probe, in all four browser profiles (24 attempts):
`localStorage`, `sessionStorage`, `indexedDB`, Cache Storage, cookies, the editor's document, the top page's address,
the editor's storage, `fetch`, `XMLHttpRequest`, WebSocket, EventSource, `sendBeacon` (checked by the network monitor),
pictures from outside, scripts from outside, `import()` from outside, CSS `@import` and `url()` from outside, frames,
workers, service workers, pop-ups, moving the editor to another page, form posts and `BroadcastChannel` to the editor.
The test's network monitor also checks that **no request reached the outside address** at all, and fake messages to
the editor (HTML in a log line, a second `ready`, unknown types) change nothing.

Also tested: a loop that never ends (stopped, game continues, Stop works, in the editor and in exported games), endless
recursion (reported, game continues), making objects for ever (stops at the limit with a message), a flood of messages
(stopped), the game navigating its own page (stopped), filling the memory (stopped; see the limit below).

## The AI key

- Not remembered (the default): kept only in the editor page's memory, gone on reload; never written to browser
  storage. Tested.
- Remembered: kept in the browser for this website until **Forget key**, with a warning. Tested, including Forget.
- Never in exported games (tested by searching every exported file), never in error messages (anything that looks like
  a key is hidden, `redactKeys` in `editor/src/ai.ts`), never in logs.
- Game code cannot read it either way: games run in their own origin.

## Limits that remain (said plainly)

1. **A deliberately hidden endless loop can still freeze the tab.** The loop guard covers every loop in Roar.js
   scripts, but code built at run time (for example with `eval` or `new Function`) is not seen by it, and browsers run
   the sandboxed frame on the same thread as the editor (measured in Chromium, Firefox and WebKit), so the editor
   cannot step in. The game still cannot read or change anything; the project is saved before Play, and the editor
   notices next time and asks before playing it again. The real cure is serving the Play page from a **different
   site** (another domain), which modern browsers put in a separate process; that needs a second domain or Pages site.
2. **Memory.** Only Chromium tells a page its memory use, and normally only coarsely, so a fast leak can crash the tab
   before the 1.5 GB limit notices (the test passes with Chromium's `--enable-precise-memory-info`). Firefox and Safari
   do not report memory to pages at all. Saved work is not lost.
3. **CPU.** A game that is slow on purpose (heavy but finite work every frame) is not stopped; it only slows itself.
4. **Running scripts in a worker** was investigated: Roar.js scripts change objects directly every frame
   (`self.x += 4 * dt`), so a worker would need every object copied back and forth each frame and would break the
   current API. Not worth a rewrite at this stage; the different-site option above gives the same protection.
5. **Exported games run their own code on purpose.** The sandbox protects the editor; an exported game is a program
   like any other, so only play games from people you trust.
6. Timing side channels between frames in the same process are not addressed.
