# Releasing Roar Engine

How a version reaches npm and the website, which checks it must pass on the way, and the settings only the repository owner can change.

## What must pass, and where it is enforced

| Check | Where it runs | Enforced by |
|---|---|---|
| Type checks (engine and editor) | Tests → checks | the gate below |
| Unit tests with the **coverage floor** | Tests → checks | the gate; also re-run by the publish workflow |
| Size budget | Tests → checks | the gate; also re-run by publish |
| Security audits: production and full (fails on high or critical) | Tests → checks | the gate; also re-run by publish |
| Software bill of materials and licence check | Tests → checks | the gate; also re-run by publish |
| Release check: version, changelog, metadata, licences, notices, links between documents, repository hygiene, provenance settings, package contents | Tests → checks | the gate; re-run by publish with the release tag |
| End-to-end tests (four browser setups), editor and real input, lifecycle stress, renderer pictures, every export (the desktop app run with Electron), clean-consumer install | Tests → browsers | the gate; the clean-consumer test is also re-run by publish |
| CodeQL (JavaScript/TypeScript, workflows, Python) | CodeQL | the gate |
| Roar Rig (Python, Blender) | Every push to main and every pull request | the gate on main, and the "Protect main" ruleset (check `rig`) before merging |
| Phone and desktop app builds (Android `.apk`, iPhone simulator, Windows/macOS/Linux installers) | Phone app check, Desktop app check, on `main` when their files change | not gated (they are slow and need macOS runners): check that the latest runs are green before a release |

**The gate** is `scripts/require-checks.mjs`. It runs first in:
- `publish-npm.yml` (staging on npm);
- `pages.yml` (the website, which now deploys only after the Tests workflow has finished successfully on `main`).

It fails unless **Tests**, **CodeQL** and **Roar Rig tests** have passed **on that exact commit**. Only push runs on main count. A missing run keeps the gate waiting for up to 45 minutes. A failed, cancelled or skipped result stops it.

## Steps for a release

1. Merge the changes to `main` only after independent review approval.
2. Bump `version` in `package.json` and `VERSION` in `src/version.ts`.
3. Rename `## Next` in `CHANGELOG.md` to `## <version> — <date>`, write `docs/RELEASE-<version>.md`, then run `npm run sbom`.
4. Run `node scripts/release-check.mjs` locally. It must say "Ready to release".
5. Push to main and wait for Tests, CodeQL and Roar Rig tests to pass on that commit.
6. Create the GitHub release `v<version>`. The publish workflow:
   - waits for the gate;
   - re-runs the key checks;
   - checks that the tag matches the version (`RELEASE_TAG`);
   - **stages** the version on npm with trusted publishing, which signs provenance automatically and needs no stored token.
7. The owner approves the staged version at npmjs.com → Account settings → Staged Packages. Then run `npm audit signatures` in a project that installs it, and check the provenance badge on npmjs.com.

## Settings only the owner can change (not possible from automation)

The automation used in this programme can read the repository but **cannot read or change branch protection** (GitHub answers "Resource not accessible by integration"). There are no rulesets today, so `main` has **no required checks**.

To make the checks above required for every merge, the owner should go to **Settings → Rules → Rulesets → New ruleset → New branch ruleset**:

1. **Name:** "main". **Enforcement:** Active. **Target branches:** Include default branch.
2. **Restrict deletions** and **Block force pushes**.
3. **Require a pull request before merging:**
   - required approvals: 1;
   - dismiss stale approvals when new commits are pushed;
   - require review from someone other than the last pusher (the independent review).
4. **Require status checks to pass** (choose "Require branches to be up to date before merging"), then add:
   - `checks` and `browsers` (from the Tests workflow);
   - `analyse (javascript-typescript)`, `analyse (actions)` and `analyse (python)` (CodeQL).
   - `rig` (from the Roar Rig tests workflow).
5. **Require code scanning results:** CodeQL, alerts "High or higher".
6. Save. Then open a test pull request and confirm that merging is blocked until the checks pass.

On npm, trusted publishing for `roar-engine` is already set to this repository and `publish-npm.yml`. Keep **"Require two-factor authentication and disallow tokens"** switched on in the package settings, so only the workflow can publish.
