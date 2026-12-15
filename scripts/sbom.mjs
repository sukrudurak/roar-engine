// Software bill of materials for the published package, and a licence check.
//   node scripts/sbom.mjs            → writes sbom.cdx.json (CycloneDX 1.5), shipped in the npm package
// The list is not guessed: the package is bundled exactly as tsup.config.ts does (same entries, settings and
// plugin), and esbuild reports every file that went in. Each third-party package found is listed with its
// version, licence and address. The script fails if a bundled package has a licence that is not allowed, or is
// not credited in THIRD_PARTY_NOTICES.md.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { wasmBytesEsbuild } from './wasm-bytes.mjs';

const root = new URL('..', import.meta.url).pathname;
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
/** Licences that allow Roar (MIT) to bundle the code, with the notice kept. */
const ALLOWED = new Set(['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'Zlib', 'CC0-1.0', 'Unlicense']);

const result = await build({
  entryPoints: ['src/index.ts', 'src/3d.ts', 'src/motion.ts', 'src/kinetic.ts', 'src/animation.ts', 'src/landscape.ts', 'src/geometry.ts'].map((e) => join(root, e)),
  bundle: true, splitting: true, format: 'esm', platform: 'node', target: 'es2020', write: false, metafile: true,
  outdir: join(root, '.sbom-tmp'), external: ['node:fs'], plugins: [wasmBytesEsbuild], logLevel: 'silent',
  loader: { '.wasm': 'binary' },
});

/** The folder of the npm package a bundled file belongs to (the nearest package.json with a name). */
function packageOf(file) {
  let dir = dirname(join(root, file));
  while (dir.includes(`${sep}node_modules${sep}`)) {
    const p = join(dir, 'package.json');
    if (existsSync(p)) { const j = JSON.parse(readFileSync(p, 'utf8')); if (j.name && j.version) return { dir, j }; }
    dir = dirname(dir);
  }
  return null;
}
const found = new Map();
for (const [file, info] of Object.entries(result.metafile.inputs)) {
  if (!file.includes('node_modules')) continue;
  const p = packageOf(file);
  if (!p) continue;
  const key = `${p.j.name}@${p.j.version}`;
  const entry = found.get(key) ?? { j: p.j, bytes: 0 };
  entry.bytes += info.bytes;
  found.set(key, entry);
}

const notices = readFileSync(join(root, 'THIRD_PARTY_NOTICES.md'), 'utf8');
const problems = [];
const licenceOf = (j) => (typeof j.license === 'string' ? j.license : j.license?.type ?? (Array.isArray(j.licenses) ? j.licenses.map((l) => l.type ?? l).join(' OR ') : 'UNKNOWN'));
const components = [...found.values()].sort((a, b) => a.j.name.localeCompare(b.j.name)).map(({ j, bytes }) => {
  const licence = licenceOf(j);
  const ok = licence.split(/\s+OR\s+|\s+AND\s+|[()]/).filter(Boolean).some((l) => ALLOWED.has(l.trim()));
  if (!ok) problems.push(`${j.name}@${j.version}: licence "${licence}" is not on the allowed list`);
  if (!notices.includes(j.name)) problems.push(`${j.name}@${j.version}: not credited in THIRD_PARTY_NOTICES.md`);
  const repo = typeof j.repository === 'string' ? j.repository : j.repository?.url;
  return {
    type: 'library',
    'bom-ref': `pkg:npm/${j.name}@${j.version}`,
    name: j.name,
    version: j.version,
    purl: `pkg:npm/${j.name.replace('@', '%40')}@${j.version}`,
    licenses: [{ expression: licence }],
    ...(repo ? { externalReferences: [{ type: 'vcs', url: repo.replace(/^git\+/, '') }] } : {}),
    properties: [{ name: 'roar:bundled', value: 'true' }, { name: 'roar:source-bytes', value: String(bytes) }],
  };
});

const me = `pkg:npm/${pkg.name}@${pkg.version}`;
const bom = {
  bomFormat: 'CycloneDX',
  specVersion: '1.5',
  serialNumber: `urn:uuid:${randomUUID()}`,
  version: 1,
  metadata: {
    timestamp: new Date().toISOString(),
    tools: { components: [{ type: 'application', name: 'roar-engine scripts/sbom.mjs', version: pkg.version }] },
    component: { type: 'library', 'bom-ref': me, name: pkg.name, version: pkg.version, purl: me, licenses: [{ license: { id: pkg.license } }], description: pkg.description },
  },
  components,
  dependencies: [{ ref: me, dependsOn: components.map((c) => c['bom-ref']) }],
};
writeFileSync(join(root, 'sbom.cdx.json'), `${JSON.stringify(bom, null, 2)}\n`);
console.log(`Bundled third-party packages (${components.length}):`);
for (const c of components) console.log(`  ${c.name}@${c.version}  ${c.licenses[0].expression}`);
if (problems.length) { console.log('\nLicence problems:'); for (const p of problems) console.log(`  ${p}`); process.exit(1); }
console.log('\nsbom.cdx.json written; every bundled package has an allowed licence and is credited.');
