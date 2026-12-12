# Exporting a Roar game

In the Roar Engine editor press **Export**. Every download shows its name, its size and what is inside first.
Web exports contain only game files for a web browser. The phone and desktop exports are app *projects* (your game plus a small app shell and a build workflow): nothing installs or runs itself.

What each export has been verified to do is in [FEATURES.md](FEATURES.md#exports). In short:

- Web, one-file, PWA, website packs and SCORM are run in a browser on every change.
- The desktop app is run on Linux with Electron, and its installers are built on Windows, macOS and Linux runners.
- The Android `.apk` and the iPhone simulator app are built on GitHub's runners.
- **Not verified:** installing and running the phone apps or the Windows and Mac installers on real devices, and opening the Unity starter in Unity.

| Export | What you get | Good for |
|---|---|---|
| **Web game (.zip)** | `index.html`, `project.js` (your game), `roar-player.js` (the engine), `LICENSES.txt`, `README.txt` | itch.io, GitHub Pages, any website, or double-click `index.html` to play offline |
| + **Installable app (PWA)** | adds `manifest.webmanifest`, `sw.js` and two icons | "Add to Home Screen" on phones and tablets, plays offline after the first visit — free, no app store |
| **One HTML file** | everything in one `.html` | emailing, sharing on a USB stick, a quick test |
| **Phone app** | an app project (Capacitor 8) with your game, icon, splash, a free GitHub cloud build, `codemagic.yaml` and `GUIDE.md` | an Android app (.apk) and iPhone/TestFlight (the `.apk` and an iPhone simulator build are **built on GitHub's runners**; installing on a phone is **not tested**); and the stores with developer accounts |
| **Desktop app** | an Electron project with your game, an icon, a free GitHub cloud build and `GUIDE.md` | a Windows `.exe`, a Mac `.dmg` and a Linux AppImage (about 110–125 MB each) when you build it (the installers are **built on GitHub's Windows, macOS and Linux runners** but not installed or run there; the app itself is run on Linux in the tests) |
| **Moodle (SCORM)** | a SCORM 1.2 package (`imsmanifest.xml` at the top) that also speaks SCORM 2004 | a Moodle activity that sends the score and completion to the gradebook |
| **Embed code** | an `<iframe>` for your hosted game | putting the game inside a school site, blog or portfolio |

**3D games** export in every way above, including a Unity 3D starter: the editor puts the Roar 3D
player in `roar-player.js` for you.

## Size

The player without physics is about 650 KB (about 200 KB when a web server compresses it).
Games that use physics get the full player with the physics engine (about 4 MB, 1.5 MB compressed) — the editor chooses for you.
The 3D player is about 740 KB, or about 5 MB with 3D physics.

## Put it online (free)

- **itch.io:** New project → *Kind of project: HTML* → upload the `.zip` → tick *This file will be played in the browser*.
- **GitHub Pages:** put the files in a repository → Settings → Pages → deploy from the main branch.
- **Any website:** upload all the files into one folder.

An installable app needs the game online on `https`; then open its address on the phone and choose *Add to Home Screen*.

## Games websites (itch.io, Poki, CrazyGames)

Choose **Export → Games websites** and pick the website. Each pack has `index.html` at the top of the zip and is checked
against the website's limits before download (itch.io: 1,000 files, 500 MB; CrazyGames: 1,500 files, first download 50 MB or
less, 20 MB or less for the mobile home page). The panel and `README.txt` show the upload steps.

- **itch.io:** the web game as it is, plus the embed settings to choose (viewport size, fullscreen button, mobile friendly).
- **Poki** and **CrazyGames:** the web game plus the website's own game SDK (a script tag that loads it from the website,
  not copied into your game) and `portal.js`, which:
  - tells the website when the game has loaded and when play starts and stops
    (Poki: play starts with the first click, tap or key; CrazyGames: as soon as the game has loaded);
  - asks for an **advert break each time the scene changes or restarts**, with the game paused and quiet until it ends.

Scripts can talk to the website too, with the same words on every site:

| In a script | What it does |
|---|---|
| `portal.adBreak()` | a natural break; the website may show an advert (returns a promise) |
| `portal.rewarded()` | offer a reward for watching an advert; resolves `true` only if the player earned it — tell the player first |
| `portal.happy()` | a big moment (beat a boss, new high score); CrazyGames celebrates it |
| `portal.gameplayStop()` / `portal.gameplayStart()` | play stopped (menu, pause, game over) / started again |

On other websites, on your own computer or with an ad blocker the SDK is missing, so every call simply does nothing and the
game plays normally. Each website decides if an advert really plays and reviews games before they go live.

**Proof it works:** the packs were played in a real browser with pretend Poki and CrazyGames SDKs that record every call:
loading → play start → (R) play stop → advert with the game paused and muted → play start, and rewarded adverts return the
right answer. With the SDK blocked there were no errors. The same checks run as tests (`tests/portals.test.ts`).

## How it works

`project.js` sets `window.ROAR_PROJECT` and `roar-player.js` calls `playProject()` on it. Both are ordinary scripts, so the game
also works when opened straight from a computer's disk (no web server needed). The player is built by
`node editor/build-player.mjs` (in two versions: without and with physics) and the licences of the code inside go into `LICENSES.txt`.

## Moodle and other learning platforms (SCORM)

Choose **Export → Moodle (SCORM)**: pick the variable that holds the score (for example `score`), the highest possible score,
when the activity counts as complete (when opened, when the score reaches a target, or when a scene such as "Win" starts) and
an optional pass mark. In Moodle: *Add an activity or resource* → **SCORM package** → drop in the zip.

The bridge reports the score as a percentage (SCORM 1.2) or raw/max/scaled (SCORM 2004), marks the attempt *incomplete* at the
start and *completed* / *passed* / *failed* when the rule is met, and saves when the learner leaves.
Scripts can report too: `lms.score(7, 10)` and `lms.complete()` (they do nothing outside an LMS).
Tested against pretend SCORM 1.2 and 2004 platforms that record every call.

## Phone apps (Android and iPhone)

Choose **Export → Phone app**, give the app a name and an id (like `com.yourname.mygame`) and download the app project.
The **Export Guide** in the same window shows one path for your computer and phone, one step at a time, with ticks it remembers
and a Print button. The cloud path is the default because it is the same on every computer:

1. Upload the unzipped project to a new GitHub repository (free).
2. The included workflow builds an **Android app (.apk)** and an **iPhone test build** on GitHub's computers.
3. Download `app-debug.apk` from the run's Artifacts and install it on any Android phone.

Real iPhones need signed apps: a free Apple account on a Mac works for your own iPhone (7 days at a time);
TestFlight and the App Store need the Apple Developer Program (99 USD a year; schools can ask for a fee waiver) and the
included `codemagic.yaml` (Codemagic gives personal accounts free macOS build minutes each month, so no Mac is needed).
Google Play needs a developer account (25 USD once). The installable web app (PWA) stays the free route on every phone.

**Proof it works:** the roar-engine repository runs the *Phone app check* workflow, which makes the app project for the
starter game exactly like the editor and builds both the Android `.apk` and the iPhone simulator app.

## Desktop apps (Windows, Mac, Linux)

Choose **Export → Desktop app**, upload the unzipped project to a GitHub repository and open **Actions → Build desktop apps**.
About 5–10 minutes later you can download **windows-app** (.exe, runs without installing), **mac-app** (.dmg) and **linux-app** (AppImage).
The apps are not signed, so the first time Windows asks *More info → Run anyway* and macOS needs *System Settings → Privacy &
Security → Open Anyway*. F11 switches full screen. The game runs in a locked-down window (no access to the computer's files).

**Proof it works:** the *Desktop app check* workflow builds all three from the starter game. The Linux AppImage was also started
here and the game was running inside it.

## Unity starter (Unity 6)

Choose **Export → Unity starter**. In Unity Hub make a new **Universal 2D** project with Unity 6, copy the zip's **Assets**
folder into it, wait for the import, then choose the menu **Roar → Build scenes** and press **Play**.

It is a **starter**, not a perfect copy:

- Scenes, objects, pictures, sounds, tags, solids, physics, the camera and the ready-made behaviours come across.
- Each scene's **event sheet becomes readable C#** (`Assets/Roar/Events`), one `if (conditions) { actions }` block per event.
- Roar.js scripts arrive as **comments inside C# classes**, ready to rewrite (`Assets/Roar/Scripts`).
- Positions: 100 pixels = 1 Unity unit and y goes up.
- It works with both of Unity's input systems (the new Input System package and the old Input Manager).

**Proof it works:** the starter game was exported, opened in a new Unity 6 (6000.0) project on a Windows laptop and built
with **Roar → Build scenes**. It compiled with no errors. In Play mode the player ran and jumped, touching a coin destroyed it
with a burst and changed the text to *Coins: 1 / 5*, and **R** restarted the game.

### 3D games

A 3D project makes a starter for a **Universal 3D** project instead. **Roar → Build scenes** rebuilds every scene with
its shapes (Unity has no cone, so the builder makes one), colours and shine, models (.glb, read by Unity's free
**glTFast** package: Package Manager → + → Add package by name → `com.unity.cloud.gltfast`), lights, 3D text, particles,
real physics (Rigidbody and colliders, bounce and friction), the sun for the sky's time of day and the game camera
(fixed, following an object or turned with the mouse). Roar's z comes towards you and Unity's goes away, so the export
turns z round for you. Event sheets and Roar.js scripts arrive as **comments inside C# classes** to rewrite.

**Checked so far:** the C# it makes compiles against Unity's reference libraries (the only names those older files do
not know are Unity 6's `PhysicsMaterial` and `FindObjectsByType`). A run in real Unity 6 is still to do.
