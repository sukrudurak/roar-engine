# Roar Engine — Security Audit Report

Date: 12 December 2026. Code: `stab/pr9-final-integration`. Related documents: [SECURITY.md](SECURITY.md) (threat model), [docs/SANDBOX.md](docs/SANDBOX.md), [docs/SUPPLY-CHAIN.md](docs/SUPPLY-CHAIN.md).

## 1. Dependency audits

| Audit | Command | Result |
|---|---|---|
| Production dependencies | `npm audit --omit=dev` | **0** findings (0 low, 0 moderate, 0 high, 0 critical) |
| Full tree (development tools included) | `npm audit` | **2 moderate**: minimatch 10.2.6 under typedoc, and typedoc itself because it depends on it. 0 high, 0 critical |
| Bundled code (what ships inside the package) | `npm run sbom` → `sbom.cdx.json` | 13 components: rapier2d-compat 0.21.0, rapier3d-compat 0.21.0, @xmldom/xmldom 0.8.15, acorn 8.19.2, colord 2.14.1, draco3d 1.5.9, earcut 3.2.4, eventemitter3 5.0.4, ismobilejs 1.1.1, meshoptimizer 1.3.0, parse-svg-path 0.2.0, pixi.js 8.23.0, tiny-lru 11.4.7. All have allowed licences and all are credited in THIRD_PARTY_NOTICES.md. None appears in `npm audit` |

**Before the programme:** the full audit showed 6 findings (1 low, 5 moderate).
- esbuild was raised to 0.28.2.
- glob and minimatch under c8 were raised through scoped overrides.
- The typedoc pair stays as a **documented exception**:
  - minimatch 11 breaks typedoc's `matchOne`;
  - typedoc only reads Roar's three fixed entry points;
  - it is not in the published package.
- CI fails on any high or critical finding.

## 2. Supply chain

- Every GitHub Action is pinned to a commit SHA; `persist-credentials: false`; the Pages write permissions are limited to the deploy job.
- npm publishing uses trusted publishing, which gives signed provenance and stores no token. Versions are staged and the owner approves each one.
- Publishing and the website deploy are gated: Tests and CodeQL must have passed on the same commit (`scripts/require-checks.mjs`).
- **Done:** the "Protect main" ruleset is active (ROAR-042): no deletion or force push, pull requests required, and Tests and CodeQL checks must pass. The steps are in [docs/RELEASING.md](docs/RELEASING.md).

## 3. Threat model (summary)

| Asset | Threat | Control | Tested by |
|---|---|---|---|
| Editor storage, AI key, saved work | Code in a shared project | Play runs in a sandboxed iframe with its own origin; strict CSP (no network, workers or frames); only known messages; rate limit; heartbeat; navigation halt | `scripts/probes.mjs`: 24 attempts blocked in Chromium, Firefox, WebKit and the iPhone profile |
| Editor and browser responsiveness | Endless loops, floods, huge projects | Loop guard (1.5 s); object cap; message limit; memory watchdog (Chromium) | e2e probes |
| Event sheets | Hidden code in values | Maths-only expression parser; blocked names; length and depth limits | `tests/expr.test.ts` fuzz |
| Editor stability | Damaged or hostile files | Full project validation; model load budgets; header checks | `tests/validate.test.ts` (3,000-file fuzz), `tests/loaderfuzz.test.ts` (about 2,300 damaged models) |
| Users' Hugging Face token | A changed or hostile remote Space returning a download URL elsewhere | Token sent only to https `huggingface.co`, `*.huggingface.co`, `*.hf.space` (ROAR-038) | `tests/hfauth.test.ts` |
| Users' work | Storage full or blocked | Autosave reports failure; the editor warns (ROAR-039) | `tests/editorsafety.test.ts`, e2e-editor "Storage full" |
| npm package integrity | Stolen credentials; unreviewed code | Trusted publishing; owner approval; check gates | release-check; require-checks |

**Out of scope:** exported games run their own code with full page access (ROAR-043, accepted). An exported game is the author's own page.

## 4. Security findings and status

| ID | Finding | Status |
|---|---|---|
| ROAR-001 | Project code had the editor's access | Fixed but awaiting independent verification |
| ROAR-002 | Event values run as JavaScript | Fixed but awaiting independent verification |
| ROAR-003 | Light file checks | Fixed but awaiting independent verification |
| ROAR-007 | Game code could reach the AI key | Fixed but awaiting independent verification |
| ROAR-008 | Deploy without tests | Fixed but awaiting independent verification |
| ROAR-009 | AI key kept in the browser | Fixed but awaiting independent verification (remembering is still the user's choice) |
| ROAR-012 | No limits when loading models | Fixed but awaiting independent verification |
| ROAR-018 | Endless loops freeze the page | Fixed but awaiting independent verification (code hidden in `eval` is not guarded) |
| ROAR-026 | Dependency findings, unpinned actions | Fixed but awaiting independent verification (2 moderate dev-only findings accepted) |
| ROAR-029 | Bundled licences not all credited | Fixed but awaiting independent verification |
| ROAR-034 | No resource limits in Play | Fixed but awaiting independent verification |
| ROAR-038 | Token sent to a server-supplied URL | Fixed but awaiting independent verification |
| ROAR-042 | No branch protection | Fixed but awaiting independent verification (ruleset active) |
| ROAR-043 | Exported games have full page access | Accepted limitation |

## 5. Regression tests for security

- `scripts/probes.mjs`: 24 break-out attempts, run inside `npm run e2e` in four browser setups.
- `tests/expr.test.ts`: attack list and fuzz.
- `tests/validate.test.ts` and `tests/eventschema.test.ts`.
- `tests/loaderfuzz.test.ts` and `tests/fetchfile.test.ts`.
- `tests/loopguard.test.ts`.
- `tests/hfauth.test.ts`.
- `tests/editorsafety.test.ts`.
- The CI audit, SBOM and licence steps, plus CodeQL (JavaScript/TypeScript, workflows, Python).

## 6. Accepted risks

1. The typedoc minimatch pair: development only, not reachable with Roar's inputs.
2. A loop hidden inside `eval` in the editor's Play can still freeze that tab, because the game runs on the same thread. The real fix is serving Play from a separate site, a future architecture change (docs/SANDBOX.md).
3. Fast memory growth can crash the tab in browsers that do not report memory (Firefox, WebKit).
4. A remembered AI key is kept in the browser's storage, by the user's choice.
5. Exported games run with full page access (ROAR-043).

## 7. Unresolved

- ROAR-042: done; the ruleset was checked on 14 December 2026.
- No independent security review of these changes has taken place yet.
