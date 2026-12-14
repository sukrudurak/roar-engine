# Helping with Roar.js

Thank you for wanting to help! Roar.js is made for learners first, so every change should keep things **simple
to use, light to load and clear to read**.

## Getting started

```sh
git clone https://github.com/sukrudurak/roar-engine
cd roar-engine
npm ci
npm run dev            # the demo, using the engine's source code
npm run editor         # the editor (if you change it)
```

The root project uses TypeScript 7. The private workspace in `scripts/compiler` keeps TypeScript 5.9 for
TypeDoc, tsup and the checks that read declaration files. A single `npm ci` installs both versions.
Neither compiler is a runtime dependency of a game. Use `npm run check --workspace scripts/compiler`
to check compatibility with the older compiler as well.

Before you send a change:

```sh
npm run check          # types
npm test               # tests
npm run build          # the npm package
npm run demo:build     # the demos and the editor
```

## The house rules

1. **One package.** Users only install `roar-engine`. Other libraries are bundled inside it, never added as
   peer dependencies.
2. **Roar's own names.** The public API uses friendly Roar names (`Game`, `Scene`, `Actor`); other projects'
   names stay inside the code. Credit every bundled library in `THIRD_PARTY_NOTICES.md`.
3. **Light by design.** Big features (physics, 3D extras, effects) download only when a game uses them.
4. **Plain British English** in docs and messages, written so a beginner understands them.
5. **Test it.** Add a test for engine logic, and try your change in a real browser with no console errors.
6. **Licences.** Only MIT, Apache 2.0, BSD or similar code. Say where any code or asset came from.

## Reporting bugs and ideas

Use the issue templates. For a bug, a tiny project file or code that shows it is the most helpful thing.
For security problems see [SECURITY.md](SECURITY.md).

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).
