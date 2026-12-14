# Roar Engine — Stabilisation Report

> [14 December recheck for 0.4.0](docs/STABILISATION-RECHECK-040.md) records new evidence and outstanding items. The status below is historical.

Programme: "Final Stabilisation, Security and Production Readiness". Baseline `affea8d0d055a6a7698881a3fe087f29f733c9e0`, reviewed version 0.3.2 (not released). Date: 12 December 2026.

**Pull requests** (stacked: each one builds on the one before it; all drafts, none merged):

| PR | Branch | Head SHA | Link | CI (Tests, CodeQL) |
|---|---|---|---|---|
| 1 Security | `stab/pr1-security` | fad30c9 | [#11](https://github.com/sukrudurak/roar-engine/pull/11) | passed |
| 2 Validation | `stab/pr2-validation` | a608597 | [#12](https://github.com/sukrudurak/roar-engine/pull/12) | passed |
| 3 Expressions and lifecycle | `stab/pr3-expr-lifecycle` | 945d641 | [#13](https://github.com/sukrudurak/roar-engine/pull/13) | passed |
| 4 Renderers and assets | `stab/pr4-renderer-assets` | 9ff6670 | [#14](https://github.com/sukrudurak/roar-engine/pull/14) | passed |
| 5 Supply chain | `stab/pr5-supply-chain` | eb31d00 | [#15](https://github.com/sukrudurak/roar-engine/pull/15) | passed |
| 6 Performance | `stab/pr6-performance` | 7b15cb7 | [#16](https://github.com/sukrudurak/roar-engine/pull/16) | passed |
| 7 Testing | `stab/pr7-testing` | f919d67 | [#17](https://github.com/sukrudurak/roar-engine/pull/17) | passed (and Roar Rig tests) |
| 8 Release and docs | `stab/pr8-release-docs` | 3fd0c39 | [#18](https://github.com/sukrudurak/roar-engine/pull/18) | passed |
| 9 Final integration | `stab/pr9-final-integration` | see the PR (latest commit) | [#19](https://github.com/sukrudurak/roar-engine/pull/19) | see the PR |

**Status words** used below:
- **Fixed but awaiting independent verification:** the fix has code, tests and evidence, but no independent reviewer has checked it yet.
- **Fixed and verified:** used only when an independent review has confirmed the fix, so no finding has it yet.

## Important note on scope

Three ChatGPT reviews were named as the source of findings ROAR-001…ROAR-034. Their full texts were **not** given to this programme: only a summary table (the rows in SECURITY.md), a cut-off partial review (ROAR-018, 021, 022 and an item marked "Not fully fixed" whose name was cut off) and the programme's phase descriptions.

- For ROAR-019, 020, 023, 025, 026, 027, 029, 030 and 034, the scope was **worked out from the phase descriptions**. Each PR says so.
- For ROAR-024, 028, 031, 032 and 033, **no text at all was available** when this report was written, so they were listed as Open (scope unconfirmed).

> **Update, 14 December 2026:** the texts of these findings, and the name of the cut-off "Not fully fixed" item (ROAR-019), were recovered and checked in [STABILISATION-RECHECK-040](docs/STABILISATION-RECHECK-040.md#findings-recovered-from-the-12-december-review). The rows below now follow that document. The recheck is technical evidence, not an independent sign-off.

## Summary

| Status | Count | Findings |
|---|---|---|
| Fixed but awaiting independent verification | 40 | 001–016, 018–034, 036–042 |
| Partially fixed | 1 | 017 (device check page and device list exist; no physical hardware tested) |
| Accepted limitation | 2 | 035, 043 |
| Fixed and verified | 0 | none yet: no independent review has taken place |

## Findings from the reviews (ROAR-001 to ROAR-034)

"Sev" means the original / current severity. The review's severity labels were not given for most findings, so the original severity is the one from SECURITY.md where known, and otherwise this programme's own assessment, marked *(assessed)*.

| ID | Sev (orig / now) | Component and main files | Root cause | Reproduction | Fix | Tests | Result | Commit | PR | Status | Limitations and release implications |
|---|---|---|---|---|---|---|---|---|---|---|---|
| ROAR-001 | High / Low | Editor Play: `editor/public/play-frame.html`, `editor/src/Play.tsx` | Play frame CSP still allowed workers and inner frames; the editor trusted any message | `scripts/probes.mjs`: 24 break-out attempts | Tighter CSP; only known message types; project sent once | `scripts/probes.mjs`, `scripts/e2e.mjs` | 24/24 blocked in 4 browser setups; 0 outside responses | fad30c9 | #11 | Fixed but awaiting independent verification | A hidden infinite loop (via `eval`) can still freeze the tab (same thread). Full fix needs Play on a separate site (docs/SANDBOX.md) |
| ROAR-002 | High / None | Events: `src/expr.ts` | Event values were run as JavaScript (before baseline); parser hardening needed | Attack list in tests | Parser only; blocked names; argument counts; limits on length and depth | `tests/expr.test.ts` (attack list, 20,000-sum fuzz) | pass | 945d641 | #13 | Fixed but awaiting independent verification | None known |
| ROAR-003 | Medium / Low | Validation: `src/validate.ts`, `src/eventschema.ts` | Three separate copies of the event schema; light file checks | Mismatching entries in tests | One shared schema; full project check | `tests/eventschema.test.ts`, `tests/validate.test.ts` (3,000-file fuzz) | pass | a608597 | #12 | Fixed but awaiting independent verification | Unknown future fields are reported, not rejected |
| ROAR-004 | Medium / None | 2D scenes: `src/Game.ts`, `src/Scene.ts` | Scene changes racing | Three quick changes in stress test | Change numbers (already on main); now tested | `scripts/stress.mjs` | pass in 3 browsers | 945d641 | #13 | Fixed but awaiting independent verification | None known |
| ROAR-005 | Medium / None | 3D scenes: `src/world3d/Scene3D.ts` | Abandoned 3D scene not cleaned | Leave a scene while loading | Signals, `ended`, late loads freed with `AbortError` | `scripts/stress.mjs` | pass | 945d641 | #13 | Fixed but awaiting independent verification | None known |
| ROAR-006 | Medium / Low | Renderer choice: `src/world3d/Game3D.ts` | WebGPU start-up error stopped a game; no context-loss handling | `demo/renderers.html` with forced failures | WebGPU tried first and WebGL 2 started lazily; context loss rebuilds | `scripts/renderers.mjs` | pass (software graphics) | 9ff6670 | #14 | Fixed but awaiting independent verification | Tested with software graphics only |
| ROAR-007 | High / Low | AI helper: `editor/src/AiHelper.tsx` | Game code shared the page with the AI key | Probes read storage | Game in its own origin; key memory-only unless remembered | `scripts/probes.mjs` | pass | fad30c9 | #11 | Fixed but awaiting independent verification | A remembered key is in the browser's storage by the user's choice |
| ROAR-008 | High / Low | Deploys: `.github/workflows/pages.yml`, `scripts/require-checks.mjs` | Site could deploy with only a smoke test | Workflow reading | Pages and publish require Tests and CodeQL on the exact SHA | `scripts/require-checks.mjs` (tested on main f11c7de and a failing SHA) | pass | 3fd0c39 | #18 | Fixed but awaiting independent verification | Branch protection still missing (ROAR-042) |
| ROAR-009 | Medium / Low | AI key storage | Key could be kept in the browser silently | Storage checks | Clear warning; Forget removes; `redactKeys` on errors | e2e AI-key checks (Chromium) | pass | fad30c9 | #11 | Fixed but awaiting independent verification | Accepted by design: remembering stays the user's choice |
| ROAR-010 | Low / None | Editor console | Editor's console patched during Play | 100 Play/Stop cycles | Console changed only inside the frame | e2e | pass in 3 browsers | 945d641 | #13 | Fixed but awaiting independent verification | None known |
| ROAR-011 | Low / None | `src/expr.ts` cache | Unbounded cache | 2,600 sums | LRU of 500 | `tests/expr.test.ts` "cache" | pass | 945d641 | #13 | Fixed but awaiting independent verification | None known |
| ROAR-012 | Medium / Low | Model loading: `src/engine3d/fetchfile.ts`, `gltf.ts`, `fbx.ts`, `loaders.ts` | No size limit or cancel; trusted file headers | `tests/loaderfuzz.test.ts` (about 2,300 damaged files) | `LoadBudget`; header and accessor checks; FBX unpack capped | `tests/loaderfuzz.test.ts`, `tests/fetchfile.test.ts` | pass | 9ff6670 | #14 | Fixed but awaiting independent verification | Budgets are defaults; very large real models need a raised budget |
| ROAR-013 | Low / None | Model paths | Paths joined by hand (already fixed on main) | `../`, spaces, `data:` | URL standard; tests added | `tests/fetchfile.test.ts` | pass | 9ff6670 | #14 | Fixed but awaiting independent verification | None known |
| ROAR-014 | Medium / None | Scene failures | Failed scenes not cleaned | Stress test | Cleared; reason shown | `scripts/stress.mjs` | pass | 945d641 | #13 | Fixed but awaiting independent verification | None known |
| ROAR-015 | Low / None | Package source maps | No source maps | `scripts/consumer.mjs` | Own-code maps shipped; third-party content trimmed | `scripts/consumer.mjs` (maps resolve) | pass | 3fd0c39 | #18 (verified; fix predates baseline) | Fixed but awaiting independent verification | None known |
| ROAR-016 | Low / None | Repository hygiene | Python cache file committed | `scripts/release-check.mjs` hygiene | Removed and ignored (before programme) | `scripts/release-check.mjs` | pass | 3fd0c39 | #18 (check added) | Fixed but awaiting independent verification | None known |
| ROAR-017 | Medium / Medium | Real devices | Graphics never checked on real devices | n/a | Device check page and device list | e2e device check (software) | software only | — | #14 | **Partially fixed** | **No physical devices or graphics cards tested.** Release notes must say so |
| ROAR-018 | High / Low | Script loops: `src/loopguard.ts` | Endless loop froze the page | e2e probe | Time check on every loop (acorn); hook switched off after 1.5 s | `tests/loopguard.test.ts`, e2e | pass in 4 setups | fad30c9 | #11 | Fixed but awaiting independent verification | Code hidden in `eval` is not guarded |
| ROAR-019 | Medium / Low  | `src/validate.ts` nested settings | Nested settings unchecked | Tests | Behaviours, physics, lights, particles, cameras, sky, tiles checked | `tests/validate.test.ts` | pass | a608597 | #12 | Fixed but awaiting independent verification (recovered: this was the cut-off "Not fully fixed" item; unknown conditions and actions are now tested) | Scope worked out from the phase text; please confirm |
| ROAR-020 | Medium / Low *(scope inferred)* | Event validation | Events not checked for types and ranges | Tests | Types, fields, ranges, keys, targets, scenes, sounds, length | `tests/validate.test.ts` | pass | a608597 | #12 | Fixed but awaiting independent verification | As above |
| ROAR-021 | Medium / None | `src/expr.ts` equality | `===` behaved like `==` | Test | Strict `===`/`!==`; friendly `==`/`!=` | `tests/expr.test.ts` | pass | 945d641 | #13 | Fixed but awaiting independent verification | None known |
| ROAR-022 | Medium / None | Validation of coordinates | Missing or `null` x/y passed | Test | x, y required; real numbers only; missing z warns | `tests/validate.test.ts` | pass | a608597 | #12 | Fixed but awaiting independent verification | None known |
| ROAR-023 | Medium / Low *(scope inferred)* | Lifecycle: `src/events.ts`, `Game.ts`, `Scene3D.ts`, audio | NaN/Infinity in actions; destroy during boot; leaks | `scripts/stress.mjs`; Firefox memory log | `num()` guard; safe destroy; full stage destroy (fixed a 2D leak) | `tests/events.test.ts`, stress in 3 browsers | pass; Firefox growth 59 → 16 MB per cycle and recovers | 945d641 | #13 | Fixed but awaiting independent verification | Garbage collection timing varies by browser |
| ROAR-024 | Medium / None | Gameplay smoke checks: `scripts/e2e.mjs` | Browser tests did not prove that games actually respond to input | Browser job records keyboard movement (120 → 156) and a positive Ball Catch score on all four browser profiles | Real-input gameplay checks | `scripts/e2e.mjs` | pass | f919d67 | #17 | Fixed but awaiting independent verification | Software graphics and device profiles only |
| ROAR-025 | Medium / Low *(scope inferred)* | Renderer reliability | No reference pictures; context loss untested | `scripts/renderers.mjs` | Reference pictures; loss and restore tested | `scripts/renderers.mjs`, `tests/visual/chromium` | pass (0% diff; 2D text replaced by a shape) | 9ff6670 | #14 | Fixed but awaiting independent verification | References for Chromium only |
| ROAR-026 | Medium / Low *(scope inferred)* | Dependencies | Audit findings; unpinned actions | `npm audit` | Overrides; pinned SHAs; CI audits | CI audit steps | prod 0; full 2 moderate (typedoc's minimatch, documented) | eb31d00 | #15 | Fixed but awaiting independent verification | 2 moderate dev-only findings accepted |
| ROAR-027 | Medium / Low *(scope inferred)* | Benchmarks: `demo/bench.ts` | "60 fps" rule allowed stutter | Re-measurement | True 60 fps rule; percentiles; repeats | `scripts/bench.mjs`, `docs/evidence/pr6-*` | done | 7b15cb7 | #16 | Fixed but awaiting independent verification | Software graphics only; noisy machine |
| ROAR-028 | High / Low | Preview isolation: `editor/public/play-frame.html`, `scripts/probes.mjs` | Code in a project could reach the editor from the Play preview | 24 break-out probes | Sandboxed Play frame (see ROAR-001, 034) | `scripts/probes.mjs`: 24 blocked in each desktop engine | pass | fad30c9 | #11 | Fixed but awaiting independent verification | Exported games still run their scripts as trusted code (ROAR-043) |
| ROAR-029 | Medium / None *(scope inferred)* | Licences: `THIRD_PARTY_NOTICES.md`, `scripts/sbom.mjs` | Bundled libraries not all credited | SBOM check | SBOM shipped; 7 PixiJS bundled libraries credited | `npm run sbom` in CI | pass | eb31d00 | #15 | Fixed but awaiting independent verification | None known |
| ROAR-030 | Medium / None *(scope inferred)* | Published figures | 0.3.2 figures from a weak method | Re-measurement | Figures withdrawn and replaced | Docs; release-check | done | 7b15cb7 | #16 | Fixed but awaiting independent verification | None known |
| ROAR-031 | Medium / None | Coverage enforcement: `scripts/coverage-gate.mjs`, `coverage-thresholds.json` | Coverage was measured but not enforced | CI reading | `npm run coverage:check` in Tests: totals 45% lines, 82% branches, 78% functions plus per-file floors | Tests workflow | pass | f919d67 | #17 | Fixed but awaiting independent verification | None known |
| ROAR-032 | High / None | Deployment requirements: `pages.yml`, `publish-npm.yml`, `scripts/require-checks.mjs`, `scripts/release-status.mjs` | Website and npm staging did not require the full checks on the same commit | Workflow reading | Gate requires Tests, CodeQL and Roar Rig on a push to main for that SHA; checks branch, event, workflow path and SHA | `tests/release-status.test.mjs` (missing, failed, stale, unrelated runs) | pass | 309f5d6 | #18, #28 | Fixed but awaiting independent verification | Merges are also guarded by the "Protect main" ruleset |
| ROAR-033 | Medium / None | Roar Rig tests: `.github/workflows/rig.yml` | Python rig tests ran only when rig files changed | Workflow reading | Runs on every push to main; deploys and npm staging require it | Blender job passed on 7f96490 and 309f5d6 | pass | 309f5d6 | #17, #28 | Fixed but awaiting independent verification | None known |
| ROAR-034 | Medium / Low *(scope inferred)* | Play limits: `Play.tsx`, `preview-core.ts`, `Scene.maxObjects` | No limits on floods, memory, objects or navigation | Probes | Rate limit; heartbeat; memory watchdog; object cap; navigation halt | `scripts/probes.mjs`, e2e | pass | fad30c9 | #11 | Fixed but awaiting independent verification | Memory watchdog verified only in Chromium with precise memory |

The partial review's cut-off **"Not fully fixed"** item has since been identified as ROAR-019 (unknown event conditions and actions); see [STABILISATION-RECHECK-040](docs/STABILISATION-RECHECK-040.md#findings-recovered-from-the-12-december-review).

## New findings from the independent audit (ROAR-035 onwards)

**How the audit was done (PR9):**
- Import graphs with madge, with type-only imports both included and excluded.
- Duplicate-code search with jscpd: 0 clones of 15+ lines.
- Searches for module-level mutable state, silent `catch`, `innerHTML`/`eval`/`new Function`, message handlers, listeners without removal, network calls and token handling.
- A reading of the save path, the id generator, audio ownership and the 2D/3D APIs.
- Each finding below was reproduced, by a test that fails before the fix where that was possible.

| ID | Sev (orig / now) | Component and files | Root cause | Reproduction | Fix | Tests | Result | Commit | PR | Status | Limitations |
|---|---|---|---|---|---|---|---|---|---|---|---|
| ROAR-035 | Low / Low | Engine audio: `src/two/sound.ts`, `src/world3d/Scene3D.ts` | 2D sound uses one page-wide AudioContext and `muteAll`; 3D scenes own one per scene. With two 2D games on a page, muting one mutes both while the other still reports `muted === false` | Code reading (the mute is a module-level flag) | None: the documented behaviour is "every sound off" (used for adverts) | — | — | — | PR9 (documented) | **Accepted limitation** | Documented here; a per-game mute would be an API change for a later version |
| ROAR-036 | Low / None | Engine API: `src/world3d/Game3D.ts` | `Game` had `isDestroyed`; `Game3D` did not | Type check | Getter added | `scripts/consumer.mjs`: both report `false` then `true` in Chromium, Firefox and WebKit | pass | 2f93a0e | PR9 | Fixed but awaiting independent verification | None |
| ROAR-037 | Low / None | Structure: `src/projectfile.ts`↔`src/validate.ts`, `editor/src/Inspector.tsx`↔`Inspector3D.tsx` | Two runtime import cycles (and 19 type-only cycles between scenes and actors) | madge (type imports skipped): 1 cycle in the engine, 1 in the editor | Constants moved to `src/projectformat.ts`; fields to `editor/src/fields.tsx` (old imports still work) | madge: "No circular dependency found" for both | pass | 2f93a0e | PR9 | Fixed but awaiting independent verification | Type-only cycles remain (harmless at runtime) |
| ROAR-038 | Medium / None | Roar Create: `demo/create.ts` | The Hugging Face token was sent as `Authorization` to whatever download URL the remote Space returned | Old logic sent the header for any URL when the token started with `hf_` | `demo/hfauth.ts`: the token only goes to https `huggingface.co`, `*.huggingface.co` or `*.hf.space` | `tests/hfauth.test.ts` (look-alike hosts, http, user@, fragments) | pass | 2f93a0e | PR9 | Fixed but awaiting independent verification | None |
| ROAR-039 | Medium / None | Editor autosave: `editor/src/idb.ts`, `store.ts`, `App.tsx` | Full storage aborts the IndexedDB transaction without an `error` event, so the save promise never settled; the old "Saved ✓" stayed on screen | `tests/editorsafety.test.ts` test 3 **failed before the fix** (hung) | `onabort` handled; editor shows "Not saved in this browser: press Save" | `tests/editorsafety.test.ts`; `scripts/e2e-editor.mjs` "Storage full" (real Chromium, transactions aborted) | pass | 2f93a0e | PR9 | Fixed but awaiting independent verification | None |
| ROAR-040 | Medium / None | Editor ids: `editor/src/store.ts` → `editor/src/ids.ts` | Ids restarted from `Date.now() % 100000` each session, so a reopened project could get an id it already used; the file then could not be reopened ("used twice") | `tests/editorsafety.test.ts` test 7 reproduces the clash with the old scheme | Random 8-character base36 ids (same `prefix-xxxx` shape) | 200,000 ids unique; shape test | pass | 2f93a0e | PR9 | Fixed but awaiting independent verification | Projects that already contain a duplicate still show the error, with its location |
| ROAR-041 | Low / None | Roar Create | Each new picture made an object URL that was never freed | Code reading | Previous picture URL revoked | Covered by type checks only | — | 2f93a0e | PR9 | Fixed but awaiting independent verification | No automated test (outside service) |
| ROAR-042 | High / None | Repository settings | `main` had no branch protection, so checks were not required for merging | `gh api …/rulesets` returned `[]` | The owner created the active ruleset "Protect main" (13 December 2026): no deletion or force push, pull request required, and checks `checks`, `browsers`, `analyse (actions)`, `analyse (javascript-typescript)` and `analyse (python)` must pass | Checked with `gh api …/rulesets` on 14 December 2026 | active | — | — | Fixed but awaiting independent verification | Roar Rig is required for deploys and npm staging; adding it to the merge checks is recommended |
| ROAR-043 | Info / Info | Exported games: `src/scripting.ts` | Project scripts run with `new Function` and full page access in **exported** games | Code reading | None: the exported game is the author's own page | — | — | — | — | **Accepted limitation** | Documented in SECURITY.md; only the editor's Play is sandboxed |

Also noted, but not counted as findings:
- **Firefox needs a display for WebGL.** A local run without `xvfb-run` fails three 3D checks. CI already uses `xvfb-run`, and docs/TESTING.md now says so.
- **Two silent catches** (`editor/src/portals.ts`, `editor/src/scorm.ts`) are deliberate: optional advert and LMS APIs.
