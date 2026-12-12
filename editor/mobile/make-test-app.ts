/**
 * Makes the phone app project for the starter game, exactly as the editor would,
 * so GitHub can check that it really builds (see .github/workflows/mobile-app-check.yml).
 * Run: node editor/mobile/make-test-app.mjs <output folder>
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { mobileFiles, defaultAppId } from '../src/mobile';
import { starterProject } from '../src/starter';

const out = process.argv[2] ?? 'test-app';
const here = (f: string) => new URL(f, import.meta.url);
const project = starterProject();
const files = mobileFiles(project, { appName: 'Roar Test', appId: defaultAppId('Roar Test'), version: '1.0.0' }, {
  player: readFileSync(here('../public/player/roar-player.js'), 'utf8'),
  licences: readFileSync(here('../public/player/LICENSES.txt'), 'utf8'),
  icon: readFileSync(here('./test-icon.png')),
  splash: readFileSync(here('./test-splash.png')),
});
for (const [path, data] of Object.entries(files)) {
  const full = join(out, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, data);
}
console.log(`App project written to ${out} (${Object.keys(files).length} files).`);
