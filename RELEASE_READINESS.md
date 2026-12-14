# Roar Engine — Release Readiness

> **14 December 2026** · The [0.4.0 recheck](docs/STABILISATION-RECHECK-040.md) identifies the five previously missing findings and the incomplete event validation item. It records current evidence and the remaining checks. The 0.3.2 record below is historical.

Date: 12 December 2026. Candidate: version 0.3.2 plus the stabilisation programme (PR1–PR9, stacked drafts #11–#18 and the PR9 pull request). **Nothing is merged, published or released.**

> **Update, 12 December 2026, 23:45 (London):** the owner approved the release. PRs #11–#19 were merged into `main` in order and 0.3.2 was released. This happened **before** an independent review and **without** branch protection. Both remain recommended follow-ups (see below). Findings therefore stay "Fixed but awaiting independent verification".

## Recommendation

**Not ready to release yet. Ready for independent review.**

The engineering work is done and every automated check passes. Each fix has code, tests and evidence, and every PR head passed CI. Four things must still happen before a release:

1. **An independent review** of PR1–PR9. The programme requires it: no finding can be "Fixed and verified" until it happens.
2. **The owner turns on branch protection** for `main` (ROAR-042). Steps: [docs/RELEASING.md](docs/RELEASING.md). **Done:** the "Protect main" ruleset is active (checked 14 December 2026).
3. **The full texts of ROAR-024, 028, 031, 032 and 033** are needed, plus the name of the review item marked "Not fully fixed" that was cut off. Then they can be checked against the code. Their status is Open (scope unconfirmed). **Done:** recovered and checked in [STABILISATION-RECHECK-040](docs/STABILISATION-RECHECK-040.md); the cut-off item is ROAR-019.
4. **Merge in order** #11 → #12 → … → PR9. Then let the phone and desktop app checks run on `main`; they have not run on these branches.

After those steps, version 0.3.3 (or 0.4.0, the owner's choice) can be staged with the publish workflow. Its gates re-run the checks, and the owner approves the staged version on npm.

## Release blockers

| Blocker | Owner | Status |
|---|---|---|
| Independent review approval | Reviewer | Not started |
| Branch protection / ruleset on `main` (ROAR-042) | Repository owner | Done: "Protect main" active, 5 required checks |
| Unknown scope of ROAR-024, 028, 031, 032, 033 and one cut-off item | Owner | Done: recovered in docs/STABILISATION-RECHECK-040.md (cut-off item: ROAR-019) |

None of these is a known defect in the code.

## Requirements of the programme

| Requirement | Status |
|---|---|
| Investigate every finding against the latest source | Done for all findings with text; 5 IDs had no text |
| Code, reproducible tests and measured evidence for each fix | Done (see ROAR_STABILISATION_REPORT.md) |
| Preserve features, branding, design and UX | Done: no feature removed; e2e, editor and export suites pass |
| Backwards compatibility | Kept. Old imports keep working (`Num`/`Colour` from `Inspector`; `PROJECT_FORMAT` from `projectfile`). Two intended behaviour changes: scenes over 200,000 (2D) / 100,000 (3D) objects now throw; strict `===` in event values |
| No Three.js or Babylon.js; own 3D renderer; PixiJS and Rapier kept | Done |
| No tests weakened; no floors lowered; no errors hidden | Done. One harness change: a picture reference with text was replaced by a shape (fonts differ between machines) |
| No artificial performance gains | Done. Withdrawn figures are documented; gains within noise are not claimed |
| No unnecessary dependencies | Done. madge and jscpd were used for the audit outside the project and not added |
| No hardware claims | Done. Every report says software graphics and device profiles |
| Nine PRs with full descriptions | Done |
| Independent audit (ROAR-035+) | Done: 9 findings, 7 fixed, 2 accepted |
| Five reports | Done |
| No npm publish, release or merge | Done: none made |

## Compatibility

- **Public API:** all existing exports kept. Added: `Game3D.isDestroyed`, `explainExpr`, `validateProject` levels, `LoadBudget`, model `budget` option, `Scene.maxObjects`.
- **Project files:** format and version unchanged (2). Files that were wrong before (missing `x`/`y`, duplicate ids, bad event values) are now reported clearly.
- **Package:** one package; ESM and CJS; `exports` map with types; source maps for Roar's own code; no third-party names in public types.

## Security status

Production audit: 0. Full audit: 2 moderate (development only, documented). Details: [SECURITY_AUDIT_REPORT.md](SECURITY_AUDIT_REPORT.md).

## Test status

- 147 unit tests pass.
- 139 end-to-end checks pass in four browser setups.
- The editor, export, consumer, stress, renderer, rig, release and coverage checks pass.
- CI passes on every PR head.

Details: [TESTING_REPORT.md](TESTING_REPORT.md).

## Documentation status

Corrected to match the evidence:
- README, SECURITY, SUPPORT, EXPORT, QUALITY and PERFORMANCE;
- FEATURES (status matrix) and RELEASING (release steps and gates);
- TESTING (including the display note);
- the CHANGELOG.

The release notes for the next version still need writing (`docs/RELEASE-<version>.md`, checked by release-check).

## Manual verification still needed

- Physical devices: iPhone and iPad with Safari, Android phones, Chromebooks, Macs, Windows PCs with real graphics cards (ROAR-017).
- Installing the built Android `.apk`, iPhone app and Windows/Mac installers.
- A real Moodle course (SCORM), opening the Unity starter in Unity 6.
- Roar Create against the live Hugging Face service.
- After publishing: install the staged version and check its provenance (`npm audit signatures`).
