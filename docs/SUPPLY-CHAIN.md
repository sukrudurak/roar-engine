# Dependencies and supply chain

Checked on 12 December 2026 (stabilisation programme, phase 7; findings ROAR-026 and ROAR-029).

## Two audits, two different questions

| Command | What it checks | Result before | Result now |
|---|---|---|---|
| `npm audit --omit=dev` | What users install with `npm install roar-engine` | 0 vulnerabilities (Roar has **no runtime dependencies**: everything it needs is bundled into its own files) | 0 |
| `npm audit` | Everything, including the tools used to build, test and document Roar | **6** (1 low, 5 moderate) | **2 moderate, one advisory pair in one tool, a documented exception (below)** |

Earlier documents said "npm audit: 0 vulnerabilities". That was the production-only audit, and those documents now say so.
CI runs both audits on every change. The full audit fails on any high or critical finding.

## The six findings

| Package | Installed | Advisory | Severity | In the published package? | Reachable? | Users affected? | Fix and compatibility | Status |
|---|---|---|---|---|---|---|---|---|
| esbuild | 0.27.7 | GHSA-g7r4-m6w7-qqqr (development server can read files on Windows) | low | No: a build tool. Its output is in the package, its code is not | No: Roar never runs esbuild's development server (the demo uses Vite's own server) | No | 0.28.2. It is outside the ranges tsup and Vite ask for, so it is set with an npm `override`. Build, demo, players, unit tests, coverage, e2e, stress and renderer checks all pass with it | **Fixed** (0.28.2) |
| glob | 13.0.7 | GHSA-qxr8-q827-836c, GHSA-c6wh-w8c3-cv3g (`ignore` patterns) | moderate | No: used by c8 (coverage) | No: only Roar's own coverage patterns | No | 15.0.3 through an `override` scoped to c8's `test-exclude`. Coverage gives the same results | **Fixed** |
| test-exclude | 8.0.0 | (depends on glob and minimatch) | moderate | No | No | No | Fixed by the glob and minimatch overrides above | **Fixed** |
| c8 | 12.0.0 | (depends on test-exclude) | moderate | No | No | No | The same | **Fixed** |
| minimatch (under c8) | 10.2.6 | GHSA-g3hv-75wg-m249 (slow patterns), GHSA-c859-jr93-m5j4 (`escape()`) | moderate | No | No | No | 11.0.12 through the scoped override | **Fixed** |
| minimatch (under typedoc) | 10.2.6 | the same two | moderate | No: typedoc only writes the API documentation | No: typedoc matches only Roar's fixed entry points (`src/index.ts`, `src/3d.ts`, `src/motion.ts`). No outside input reaches it | No | typedoc 0.28.20, the newest, calls `Minimatch.matchOne`, which minimatch 11 removed. With the override, `npm run docs:api` stops with "mini.matchOne is not a function". npm's own suggestion is to go back to typedoc 0.23, which is older and breaking | **Accepted exception**, reviewed again when typedoc supports minimatch 11 (Dependabot proposes it) |

`npm audit` today lists the exception as 2 moderate findings: minimatch, and typedoc because it depends on it. No upgrade was made blindly. Each one was followed by the full set of checks, and the overrides in `package.json` are as narrow as possible.

## What is inside the published package

`npm run sbom` bundles Roar exactly as the release build does, asks esbuild which files went in, and writes
**`sbom.cdx.json`** (CycloneDX 1.5). That file is shipped in the npm package.

The same script fails the build if a bundled package has a licence outside the allowed list (MIT, ISC, Apache-2.0, BSD, 0BSD, Zlib, CC0, Unlicense) or is not credited in `THIRD_PARTY_NOTICES.md`.

| Bundled package | Version | Licence | Why it is inside |
|---|---|---|---|
| pixi.js | 8.23.0 | MIT | 2D renderer |
| @dimforge/rapier2d-compat, @dimforge/rapier3d-compat | 0.21.0 | Apache-2.0 | physics |
| draco3d | 1.5.9 | Apache-2.0 | Draco model decoder |
| meshoptimizer | 1.3.0 | MIT | meshopt model decoder |
| acorn | 8.19.2 | MIT | the loop guard for scripts |
| @xmldom/xmldom | 0.8.15 | MIT | used by PixiJS |
| colord | 2.14.1 | MIT | used by PixiJS |
| earcut | 3.2.4 | ISC | used by PixiJS |
| eventemitter3 | 5.0.4 | MIT | used by PixiJS |
| ismobilejs | 1.1.1 | MIT | used by PixiJS |
| parse-svg-path | 0.2.0 | MIT | used by PixiJS |
| tiny-lru | 11.4.7 | BSD-3-Clause | used by PixiJS |

**Licence finding, fixed.** The seven packages PixiJS brings with it were bundled but **not credited**: their licence texts were missing from `THIRD_PARTY_NOTICES.md`. Their licences require the notice to be kept, so their full licence texts are now included. The SBOM check stops this from happening again.

`npm audit` covers every bundled package, because they are development dependencies that are bundled in. None of them has an advisory.

## GitHub Actions and publishing

| Item | Before | Now |
|---|---|---|
| Third-party actions | Moving tags (`@v4`) | **Pinned to full commit hashes** with the version as a comment. Dependabot (github-actions) proposes updates |
| Permissions | Read-only by default per workflow. Pages gave `pages: write` and `id-token: write` to every job | Read-only by default. Only the Pages **deploy** job can publish, CodeQL can write security results, and the npm workflow can ask for an identity token |
| Checked-out Git credentials | Kept in every job | `persist-credentials: false` everywhere (no workflow pushes) |
| npm publishing | Trusted publishing (no token stored anywhere), stage-only. The owner approves each version on npmjs.com | Unchanged. Provenance is signed automatically by trusted publishing. npm is now **pinned** (11.21.3) instead of `npm@latest`, and the SBOM and licence check run before staging |
| Secrets | none used by any workflow | none |
| Lockfile | `package-lock.json`, `npm ci` everywhere | unchanged |
| CodeQL | JavaScript/TypeScript, workflows and Python; security-and-quality queries; weekly and on every change | unchanged |
| Dependabot | npm and github-actions, weekly | unchanged |

## Not done here

- **Signing the GitHub release itself.** No release is being made in this programme.
- **Verifying provenance on npm.** This needs a published version. After the next release, run `npm audit signatures` and check the provenance badge on npmjs.com.
