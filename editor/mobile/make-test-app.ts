/**
 * Makes the phone app project for the starter game, exactly as the editor would,
 * so GitHub can check that it really builds (see .github/workflows/mobile-app-check.yml).
 * Run: node editor/mobile/make-test-app.mjs <output folder>
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { mobileFiles, defaultAppId } from '../src/mobile';
import { desktopFiles } from '../src/desktop';
import { unityFiles } from '../src/unity';
import { starterProject } from '../src/starter';

const out = process.argv[2] ?? 'test-app';
const kind = process.argv[3] ?? 'mobile';
const here = (f: string) => new URL(f, import.meta.url);
const project = starterProject();
const settings = { appName: 'Roar Test', appId: defaultAppId('Roar Test'), version: '1.0.0' };
const parts = {
  player: readFileSync(here('../public/player/roar-player.js'), 'utf8'),
  licences: readFileSync(here('../public/player/LICENSES.txt'), 'utf8'),
  icon: readFileSync(here('./test-icon.png')),
  splash: readFileSync(here('./test-splash.png')),
};
const files =
  kind === 'desktop' ? desktopFiles(project, settings, parts)
  : kind === 'unity' ? unityFiles(project, { square: readFileSync(here('./test-square.png')), circle: readFileSync(here('./test-circle.png')) })
  : mobileFiles(project, settings, parts);
for (const [path, data] of Object.entries(files)) {
  const full = join(out, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, data);
}
console.log(`${kind} app project written to ${out} (${Object.keys(files).length} files).`);
