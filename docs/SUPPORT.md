# Support: browsers, versions and changes

## Browsers

| Browser | 2D games | 3D games | Editor | How it is checked |
|---|---|---|---|---|
| Chrome, Edge (desktop) | ✅ | ✅ WebGPU or WebGL 2 | ✅ | Automatic tests on every change (Chromium on Linux, software graphics); the device check on the owner's Intel UHD laptop (Windows, Chrome 158) |
| Firefox (desktop) | ✅ | ✅ WebGL 2 | ✅ | Automatic tests on every change (Firefox on Linux, software graphics) |
| Safari (Mac) | expected ✅ | expected ✅ WebGL 2 | expected ✅ | Automatic tests use **WebKit, Safari's engine, as Playwright builds it on Linux** — not Safari itself. **Not tested on a real Mac** |
| iPhone and iPad (Safari) | expected ✅ | expected ✅ WebGL 2 | usable, best on a bigger screen | The editor opens and plays with an iPhone 13 **screen profile** in WebKit on Linux. **Touch is not verified**: Playwright's WebKit taps did not reach the game, and no real iPhone was used ([TESTING.md](TESTING.md#needs-physical-hardware-not-tested-here)) |
| Android (Chrome) | ✅ touch | expected ✅ | usable, best on a bigger screen | Real touch events reach games on a Pixel 7 **profile** in Chromium on Linux. **Not tested on a real Android phone** |
| Chromebooks | expected ✅ | expected ✅ | expected ✅ | **Not tested**; they use the same engine as Chrome |

"Expected" means the same browser engine passes the automatic tests, but that device or browser itself was not tested. What is and is not tested is listed in [TESTING.md](TESTING.md), and each feature's readiness in [FEATURES.md](FEATURES.md).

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
