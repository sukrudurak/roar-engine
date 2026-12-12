# Security

## Reporting a problem

If you find a security problem in Roar.js, the Roar Engine editor, Roar Create or Roar Rig, please **do not open a
public issue**. Use GitHub's private report instead:
**Security → Report a vulnerability** on https://github.com/sukrudurak/roar-engine/security

Please say what you found, how to make it happen and what it could affect. You will get a reply within a week.

## Supported versions

Only the newest version on npm (`npm install roar-engine`) gets security fixes.

## How Roar keeps you safe

- The npm package is published only by this repository's GitHub workflow (npm trusted publishing with signed
  provenance), and every version is approved by the owner before it goes live.
- Third-party code is bundled at fixed versions and listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- The editor keeps projects in your own browser. The AI helper's key stays in your browser and is only sent to
  Anthropic. See [Privacy](docs/PRIVACY.md).
- Exported desktop and phone apps are app *projects*: your game's files plus a small app shell (`main.js` or a Capacitor configuration), icons and a build workflow you can read. Nothing runs on its own when you download them. The desktop app uses secure window settings (no Node in the game page; checked by running it).
- **Play runs in a locked box.** The editor plays games in a sandboxed frame with its own origin and rules that block
  the network. In tests (24 break-out attempts in Chromium, Firefox, WebKit and an iPhone profile) game code could not
  reach the editor, your saved work, your AI key, cookies or the internet. A project opened from a file that contains
  code asks once before it plays. **Limits:** a game in the frame shares the editor's thread, so a deliberate endless
  loop written with `eval` can still freeze the tab until it is closed; memory use is checked only where the browser
  reports it (Chromium). Details and other limits: [docs/SANDBOX.md](docs/SANDBOX.md).
- **Event sheets never run code.** Values like `score + 1` are worked out by a tiny calculator that only knows maths,
  comparisons, game variables, the object's own values and a short list of maths functions.
- **Project files are checked** before they open or play: every part, including behaviours, physics, lights,
  particles, cameras, sky, tile maps and every event against one shared schema, with size limits
  ([docs/PROJECT-FORMAT.md](docs/PROJECT-FORMAT.md)). Saved work in your own browser always reopens.
- **Model files** have a download limit (256 MB, `maxMB`) and a limit on what they unpack into (corners, triangles, animation, picture size read before unpacking; `budget`). Damaged files stop with a clear message, and downloads stop when their scene ends ([docs/ASSETS.md](docs/ASSETS.md)).
- **Nothing reaches the public site or npm untested:** a deploy or a release goes ahead only when the full "Tests"
  workflow and CodeQL have passed on that exact commit (`scripts/require-checks.mjs`), not merely a smoke test.

## The Play sandbox

[docs/SANDBOX.md](docs/SANDBOX.md) lists exactly what the editor's Play sandbox blocks (24 tested break-out attempts,
in four browser engines), the limits, watchdogs and AI-key rules, and what remains outside its guarantees.

## Threat model

What Roar protects, from whom, and how. "Project" means a `.roar.json` file or a game made from one.

| Risk | Who | How Roar stops it |
|---|---|---|
| A project someone shares runs code that steals your AI key, saved work or cookies | Anyone who shares a game | Play runs in a sandboxed frame with its own origin: no access to the editor's storage, page or cookies. Opened files with code ask first |
| That code sends data away or loads more code | Same | The Play frame's security policy blocks every network request (tested: `fetch`, images and pages all refused) |
| A "no-code" event sheet hides code | Same | Event values are worked out by a small calculator that only does maths (`src/expr.ts`), never run as code |
| A script with a loop that never ends freezes the page | A mistake, or on purpose | Loops in scripts are stopped after 1.5 s (loop guard); work is saved before Play; a frozen tab is noticed next time |
| A broken or huge file freezes or crashes the editor | Same, or by accident | Every file is checked (shape, kinds, numbers, limits, ids) before it opens or plays; models have a size limit |
| An outside script is injected into the editor or site | A bug, or a compromised outside service | Every page has a content security policy: only this site's own code runs; the editor may contact only Anthropic's API (AI helper) and Roar Create only Hugging Face |
| A dependency has a known security hole | Upstream libraries | `npm audit` (production and full) runs on every push, with a software bill of materials and licence check; actions are pinned to commits; Dependabot proposes updates; CodeQL scans the code weekly and on every change |
| A changed or fake npm package | Someone with stolen credentials | Only this repository's workflow can publish (npm trusted publishing with signed provenance) and the owner approves every version |
| Untested code reaches the public site or npm | Mistakes | The website and npm releases go ahead only when the full Tests workflow and CodeQL passed on that exact commit (`scripts/require-checks.mjs`). Branch protection for `main` must still be turned on by the owner ([RELEASING.md](docs/RELEASING.md)) |
| A token reaches the wrong server | A changed or hostile outside service | Roar Create sends a Hugging Face token only to Hugging Face's own https addresses |

Out of scope: games you export run their own code on purpose (that is what a game is). Only open and play exported
games from people you trust, as with any program.

## Security review (December 2026)

An outside review of the code found 17 points, and a second look found three more (ROAR-018, 021, 022). All were fixed:

| Id | What was found | What changed |
|---|---|---|
| ROAR-001 | Project scripts ran with the editor's own access | Play runs in a sandboxed frame with no network; opened files with code ask first |
| ROAR-002 | Event values were run as JavaScript | A safe calculator works them out (`src/expr.ts`), with tests that try to break out |
| ROAR-003 | Project files were only lightly checked | Full check of shapes, kinds, numbers, limits, ids, events and tile maps; notes for missing pictures |
| ROAR-004 | Two quick 2D scene changes could finish in the wrong order | The newest change wins; abandoned scenes are cleared away |
| ROAR-005 | An abandoned 3D scene was not cleaned up | Abandoned and failed 3D scenes are cleaned up |
| ROAR-006 | A WebGPU start-up error could stop a game | Errors keep WebGL 2; a lost graphics card switches to WebGL 2 |
| ROAR-007 | Game code shared the page with the AI key | Game code runs in its own origin and cannot see the key |
| ROAR-008 | The site could deploy without tests | The website and npm releases go ahead only when the full Tests workflow and CodeQL passed on that exact commit (`scripts/require-checks.mjs`) |
| ROAR-009 | The AI key can be kept in the browser | Still your choice, now with a clear warning; games cannot read it |
| ROAR-010 | The editor changed the page's console during Play | The console is only changed inside the locked frame |
| ROAR-011 | The expression cache could grow without end | It keeps at most 500 sums |
| ROAR-012 | Model loading had no size limit or cancel | 256 MB limit and downloads stop when the scene ends |
| ROAR-013 | Model paths were joined by hand | Paths are joined with the URL standard |
| ROAR-014 | A scene that failed to load was not cleaned up | Failed scenes are cleared away and the game says why on screen |
| ROAR-015 | No source maps | The package has source maps for Roar.js's own code |
| ROAR-016 | A Python cache file was in the repository | Removed and ignored |
| ROAR-018 | A script loop that never ends could freeze the page | Every loop in a script gets a time check (`src/loopguard.ts`, using the acorn parser): after 1.5 s it is stopped with a clear message and that hook is switched off; tested in four browsers and in exported games. Work is saved before Play, and after a frozen tab the editor says so and asks before playing again. A deliberately hidden loop (for example through `eval`) can still freeze the tab, because browsers run the Play frame on the editor's thread; it cannot read or change anything, and nothing is lost |
| ROAR-021 | `===` and `!==` behaved like `==` and `!=` in event values | Now strict, as in JavaScript (`==` and `!=` stay friendly); a single `=` is left as text |
| ROAR-022 | Objects without `x`/`y`, or numbers set to `null`, passed the file check | `x` and `y` are required; numbers that are present must be real numbers |
| ROAR-017 | Graphics not checked on real devices | A [device check page](https://sukrudurak.github.io/roar-engine/check.html) and a [device list](docs/DEVICES.md) |
| ROAR-038 | Roar Create sent the Hugging Face token to any download address the remote service returned | The token only goes to Hugging Face's own https addresses (`demo/hfauth.ts`, tested) |
| ROAR-039 | A full browser storage made autosave hang and kept an old "Saved" label | Autosave reports the failure; the editor says "Not saved in this browser: press Save" |
| ROAR-043 | Exported games run their scripts with full page access | By design: an exported game is the author's own page. Only the editor's Play runs in the locked frame |

The full list, with evidence and status for every finding (ROAR-001 to ROAR-043), is in [ROAR_STABILISATION_REPORT.md](ROAR_STABILISATION_REPORT.md).

