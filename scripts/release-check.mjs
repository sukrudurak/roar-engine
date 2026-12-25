// Release checks (stabilisation programme, phase 11). Fails if the repository is not in a state to release.
//   node scripts/release-check.mjs                 (any time: everything except the tag)
//   RELEASE_TAG=v0.3.3 node scripts/release-check.mjs   (in the publish workflow: the tag must match too)
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (f) => readFileSync(join(root, f), 'utf8');
const pkg = JSON.parse(read('package.json'));
let failed = 0;
const check = (ok, what) => { console.log(`  ${ok ? '✓' : '✗'} ${what}`); if (!ok) failed++; };

console.log('Version');
const srcVersion = /VERSION = '([^']+)'/.exec(read('src/version.ts'))?.[1];
check(srcVersion === pkg.version, `package.json (${pkg.version}) and src/version.ts (${srcVersion}) agree`);
const tag = process.env.RELEASE_TAG;
if (tag) check(tag.replace(/^v/, '') === pkg.version, `the release tag ${tag} is the package version`);
const changelog = read('CHANGELOG.md');
check(new RegExp(`^## ${pkg.version.replace(/\./g, '\\.')}\\b`, 'm').test(changelog), `CHANGELOG.md has a section for ${pkg.version}`);
if (tag) {
  const top = /^## (.+)$/m.exec(changelog)?.[1] ?? '';
  check(top.startsWith(pkg.version), `the newest CHANGELOG section is the version being released (it is "${top}")`);
  check(existsSync(join(root, `docs/RELEASE-${pkg.version}.md`)), `docs/RELEASE-${pkg.version}.md exists`);
} else check(/^## Next\b/m.test(changelog) || /^## \d/m.test(changelog), 'CHANGELOG.md lists unreleased changes under "Next" (or starts with a version)');

console.log('Package metadata');
const repo = 'github.com/sukrudurak/roar-engine';
check(pkg.name === 'roar-engine', 'name is roar-engine');
check(pkg.license === 'MIT', 'licence is MIT');
check(String(pkg.repository?.url ?? pkg.repository).includes(repo) && String(pkg.homepage).includes(repo) && String(pkg.bugs?.url ?? pkg.bugs).includes(repo), 'repository, homepage and bugs point to sukrudurak/roar-engine');
check(['dist', 'README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'sbom.cdx.json'].every((f) => pkg.files.includes(f)), 'files: dist, README, LICENSE, THIRD_PARTY_NOTICES.md and the SBOM');
check(!pkg.dependencies || Object.keys(pkg.dependencies).length === 0, 'no runtime dependencies (one package; third-party code is bundled)');
const exp = pkg.exports ?? {};
check(['.', './3d', './motion', './kinetic', './animation', './landscape', './geometry', './studio'].every((k) => exp[k]?.import?.types && exp[k]?.require?.types?.endsWith('.d.cts')), 'every entry point has ES-module and CommonJS types');

console.log('Licences and notices');
const licence = read('LICENSE');
check(/MIT License/.test(licence) && /Sukru Durak/.test(licence), 'LICENSE is the MIT licence, with the author');
const sbom = existsSync(join(root, 'sbom.cdx.json')) ? JSON.parse(read('sbom.cdx.json')) : null;
check(!!sbom && sbom.metadata?.component?.version === pkg.version, `sbom.cdx.json exists and is for ${pkg.version} (run npm run sbom)`);
const notices = read('THIRD_PARTY_NOTICES.md');
check(!!sbom && sbom.components.every((c) => notices.includes(c.name)), 'every bundled package in the SBOM is credited in THIRD_PARTY_NOTICES.md');

console.log('Documentation');
const mdFiles = ['README.md', 'SECURITY.md', 'CHANGELOG.md', ...readdirSync(join(root, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];
const broken = [];
for (const f of mdFiles) {
  const text = read(f).replace(/```[\s\S]*?```/g, '');
  for (const m of text.matchAll(/\]\(([^)\s#]+)(#[^)]*)?\)/g)) {
    const target = m[1];
    if (/^(https?:|mailto:|data:)/.test(target)) continue;
    if (!existsSync(resolve(dirname(join(root, f)), decodeURIComponent(target)))) broken.push(`${f} → ${target}`);
  }
}
check(broken.length === 0, `links between documents work (${mdFiles.length} files)${broken.length ? `: ${broken.slice(0, 5).join(', ')}` : ''}`);
const support = read('docs/SUPPORT.md');
check(['Chrome', 'Firefox', 'Safari', 'iPhone', 'Android'].every((b) => support.includes(b)), 'docs/SUPPORT.md has the browser and device table');
for (const doc of ['docs/TESTING.md', 'docs/SANDBOX.md', 'docs/SUPPLY-CHAIN.md', 'docs/PERFORMANCE.md', 'docs/RENDERERS.md', 'docs/ASSETS.md', 'docs/LIFECYCLE.md', 'docs/FEATURES.md']) check(existsSync(join(root, doc)), `${doc} exists`);

console.log('Repository hygiene');
const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
check(!tracked.some((f) => /__pycache__|\.pyc$|\.DS_Store$|(^|\/)node_modules\//.test(f)), 'no caches, .pyc files, .DS_Store or node_modules are committed');
const big = tracked.filter((f) => existsSync(join(root, f)) && statSync(join(root, f)).size > 5 * 1024 * 1024);
check(big.length === 0, `no committed file is over 5 MB${big.length ? `: ${big.join(', ')}` : ''}`);
check(!tracked.some((f) => /(^|\/)\.env(\.|$)|\.npmrc$|id_rsa|\.pem$/.test(f)), 'no secret files (.env, .npmrc, keys) are committed');

console.log('Publishing');
const publish = read('.github/workflows/publish-npm.yml');
check(/id-token: write/.test(publish) && /npm stage publish/.test(publish) && !/NPM_TOKEN|NODE_AUTH_TOKEN/.test(publish), 'trusted publishing (signed provenance, no stored token), stage-only');
check(/release-check/.test(publish) && /coverage:check/.test(publish) && /consumer/.test(publish), 'the publish workflow runs the release check, the coverage floor and the clean-consumer test');
check(/check-runs|required checks/i.test(publish), 'the publish workflow requires the "Tests" and CodeQL checks to have passed on the commit');

console.log('Package integrity');
const packed = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json'], { cwd: root, encoding: 'utf8' }))[0];
check(packed.files.length > 0 && packed.files.every((f) => !/^(src|tests|demo|editor|scripts|rig)\//.test(f.path)), `${packed.files.length} files would be published, none from src, tests, demo, editor, scripts or rig`);
check(packed.files.every(f=>! /^(graphics|fixtures|\.upstream|atlas)\//.test(f.path)), 'the npm package excludes generated course assets and compatibility code');
const fileHash = createHash('sha256').update(packed.files.map((f) => `${f.path}:${f.size}`).join('\n')).digest('hex').slice(0, 16);
console.log(`  (package ${(packed.size / 1048576).toFixed(1)} MB packed; file list fingerprint ${fileHash}; npm's own integrity: ${packed.integrity.slice(0, 30)}…)`);

console.log(failed ? `\n${failed} release check(s) failed.` : '\nReady to release (as far as these checks can tell: independent review is still required).');
process.exit(failed ? 1 : 0);
