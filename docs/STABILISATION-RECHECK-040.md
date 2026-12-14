# Stabilisation recheck for 0.4.0

14 December 2026. This is a second technical review of the repository after the original stabilisation work. The original report describes the earlier version. This review does not confer third-party certification or approve an npm release.

## Evidence

The combined working tree includes the ID fix from #25 and the animation work from #24. The local run passed 249 unit tests, 33 native tests and 57 Studio tests. These are separate suites with some overlapping features. The build, size check, release script and strict consumer type checks passed. GitHub's checks on the final commit are the record for the hosted runners.

| Findings | Evidence and remaining limits |
|---|---|
| 001, 007, 009, 010, 018, 034 | Reviewed the Play iframe permissions, source check and AI storage path. The frame lacks same-origin access. Remember is explicit and clearing it removes the stored key. Loop and editor safety tests passed. The loop guard is a limit on accidental hangs. Only run trusted projects. |
| 002, 003, 011, 019–022 | Expression, event schema and validation tests passed. Checked strict equality and the 500-entry expression cache. The report inferred parts of the original scope. |
| 004–006, 014, 023, 025, 036 | Checked the pending-scene and destruction paths in Game3D. The browser stress and renderer jobs cover repeated transitions and fallback. Software graphics cannot establish physical GPU behaviour. |
| 008, 026 | The Pages gate now requires Tests, CodeQL and Roar Rig tests on the main push for the requested SHA. Action references are pinned. The root audit returned zero known vulnerabilities. TypeDoc still needs the earlier compiler API. |
| 012, 013 | File and loader tests passed including malformed input. Checked the separate byte and expanded-resource budgets. |
| 015, 016, 029, 037 | Package and release checks passed. Type checks cover the engine and editor. The optional archive includes licences and notices separately from the npm package. |
| 027, 030 | Checked the benchmark aggregation for loading. No fresh performance figures are claimed. |
| 038, 039, 041 | Checked the download header helper call, object URL cleanup and IndexedDB transaction completion, error and abort paths. Authentication and editor safety tests passed. |
| 040 | The original random uniqueness assertion failed in [Pages](https://github.com/sukrudurak/roar-engine/actions/runs/49280027467). The new generator discards bytes 252–255. Each accepted symbol has seven representations. Controlled bytes test rejection, retry and 200,000 distinct inputs. Random IDs still have a non-zero collision probability. |

## Findings recovered from the 12 December review

The following summaries replace the inferred scope in the original report where the numbering differs. They are technical findings from the earlier review, not a new independent sign-off.

| Finding | Evidence |
|---|---|
| 019, incomplete event validation | The cut-off item concerns unrecognised conditions and actions. The shared schema in `src/validate.ts` checks own keys, fields and ranges. `tests/validate.test.ts` now covers both an unknown condition and an unknown action. The original report grouped event validation under 020. |
| 024, gameplay smoke checks | [Browser job](https://github.com/sukrudurak/roar-engine/actions/runs/49287947173/job/151647515446) recorded keyboard movement from 120 to 156 in one run and a positive Ball Catch score on all four browser profiles. |
| 028, preview isolation | The same job recorded 24 blocked preview probes in each of the three desktop engines. These tests cover the editor preview. Exported project scripts remain trusted code. |
| 031, coverage enforcement | The Tests workflow runs `npm run coverage:check`. The total minimums are 45% lines, 82% branches and 78% functions plus file-specific minimums in `coverage-thresholds.json`. |
| 032, deployment requirements | [Pages](https://github.com/sukrudurak/roar-engine/actions/runs/49290013974) deployed after the full Tests workflow. The revised gate also checks the branch, event, workflow path and SHA. `tests/release-status.test.mjs` checks missing, failed, stale and unrelated results. |
| 033, Python rig tests | The [Blender job](https://github.com/sukrudurak/roar-engine/actions/runs/49287947092) passed on 7f96490. Previously it ran on changes to rig files. It now runs on every main push. Pages and npm staging require a successful result even when the rig itself did not change. |

## Outstanding evidence

- 017 needs physical devices. Browser emulation cannot close it.
- 035 and 043 remain documented design decisions around audio and trusted exported scripts.
- 042 requires repository administration. Workflow checks alone do not enforce branch protection. Confirm the rules for main with the owner.

For reproduction use the checks in the Tests workflow including the pinned optional sources. Run `npm run docs:api` to generate the three API modules. Use `node scripts/optional/verify-pack.mjs` after assembling the archive and `node scripts/test-browser.mjs pages` after installing Chromium.
