# Exporting a Roar game

In the Roar Engine editor press **Export**. Every download shows its name, its size and what is inside first.
Exports contain only game files for a web browser: no programs that install themselves.

| Export | What you get | Good for |
|---|---|---|
| **Web game (.zip)** | `index.html`, `project.js` (your game), `roar-player.js` (the engine), `LICENSES.txt`, `README.txt` | itch.io, GitHub Pages, any website, or double-click `index.html` to play offline |
| + **Installable app (PWA)** | adds `manifest.webmanifest`, `sw.js` and two icons | "Add to Home Screen" on phones and tablets, plays offline after the first visit — free, no app store |
| **One HTML file** | everything in one `.html` | emailing, sharing on a USB stick, a quick test |
| **Embed code** | an `<iframe>` for your hosted game | putting the game inside a school site, blog or portfolio |

## Size

The player without physics is about 650 KB (about 200 KB when a web server compresses it).
Games that use physics get the full player with the physics engine (about 4 MB, 1.5 MB compressed) — the editor chooses for you.

## Put it online (free)

- **itch.io:** New project → *Kind of project: HTML* → upload the `.zip` → tick *This file will be played in the browser*.
- **GitHub Pages:** put the files in a repository → Settings → Pages → deploy from the main branch.
- **Any website:** upload all the files into one folder.

An installable app needs the game online on `https`; then open its address on the phone and choose *Add to Home Screen*.

## How it works

`project.js` sets `window.ROAR_PROJECT` and `roar-player.js` calls `playProject()` on it. Both are ordinary scripts, so the game
also works when opened straight from a computer's disk (no web server needed). The player is built by
`node editor/build-player.mjs` (in two versions: without and with physics) and the licences of the code inside go into `LICENSES.txt`.

## Coming next (Phase 6)

Android and iPhone app projects (Capacitor) with a step-by-step guide, Windows/Mac/Linux apps, a SCORM package for Moodle,
and a Unity starter export.
