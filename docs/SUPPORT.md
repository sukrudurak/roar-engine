# Support: browsers, versions and changes

## Browsers

| Browser | 2D games | 3D games | Editor | How it is checked |
|---|---|---|---|---|
| Chrome, Edge (desktop) | ✅ | ✅ WebGPU or WebGL 2 | ✅ | End-to-end tests on every change (Chromium); real Intel laptop |
| Firefox (desktop) | ✅ | ✅ WebGL 2 | ✅ | End-to-end tests on every change |
| Safari (Mac) | ✅ | ✅ WebGL 2 | ✅ | End-to-end tests on every change (WebKit) |
| iPhone and iPad (Safari) | ✅ touch | ✅ WebGL 2 | ✅ usable, best on a bigger screen | End-to-end tests with an iPhone 13 profile (WebKit, touch) |
| Android (Chrome) | ✅ touch | ✅ | ✅ usable, best on a bigger screen | Same engine as desktop Chrome |
| Chromebooks | ✅ | ✅ | ✅ | Same engine as desktop Chrome |

Needed: a browser from the last two years with WebGL 2 (every browser above has it). WebGPU is used when the device
has a real graphics card for it, and WebGL 2 otherwise; games do not need to care. Check any device with the
[device check](https://sukrudurak.github.io/roar-engine/check.html) page.

## Versions

Roar.js follows [semantic versioning](https://semver.org/). Until 1.0:

- **0.x.y → 0.x.(y+1)** (patch): fixes and additions only. Your games keep working.
- **0.x → 0.(x+1)** (minor): may change something that was marked *experimental* or *coming soon*. Every such change
  is listed in [CHANGELOG.md](../CHANGELOG.md) with what to do, and the old way keeps working with a console warning
  for at least one minor version before it is removed.
- **Project files** never break: newer editors open every older `.roar.json` file (version 1 and 2 files are checked by
  the tests), and a newer file in an older editor says so instead of opening wrongly.

From **1.0** the public API (everything in the [API reference](https://sukrudurak.github.io/roar-engine/api/)) only
changes in a major version.

## Releases

- Every release is built and published by GitHub (npm trusted publishing with signed provenance) after the full
  tests pass, and approved by the owner before it goes live on npm.
- Security fixes go into the newest version; see [SECURITY.md](../SECURITY.md) for how to report a problem.
- Release notes: `docs/RELEASE-*.md` and the [GitHub releases](https://github.com/sukrudurak/roar-engine/releases).

## Getting help

- Questions and ideas: [GitHub Discussions](https://github.com/sukrudurak/roar-engine/discussions)
- Something broken: [open an issue](https://github.com/sukrudurak/roar-engine/issues/new/choose) (include your
  device check results)
