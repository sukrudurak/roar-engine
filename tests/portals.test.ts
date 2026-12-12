// Games website packs (itch.io, Poki, CrazyGames): files, page and portal.js behaviour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siteFiles, portalScript, SITES, type Site } from '../editor/src/portals';

const project = {
  format: 'roar-project', version: 1, name: 'Test Game', startScene: 's1',
  game: { width: 960, height: 540 }, assets: [], variables: {},
  scenes: [{ id: 's1', name: 'Main', objects: [] }],
} as never;

const parts = { player: '/* player */', licences: 'MIT' };

test('every pack has index.html at the top and stays inside the limits', () => {
  for (const site of Object.keys(SITES) as Site[]) {
    const files = siteFiles(project, site, parts);
    assert.ok(files['index.html'].includes('<script src="project.js"></script>'));
    assert.ok(Object.keys(files).length <= SITES[site].maxFiles);
    assert.ok(!Object.keys(files).some((f) => f.includes('/')), 'no folders: index.html at the root');
    assert.equal('portal.js' in files, site !== 'itch');
  }
  assert.ok(siteFiles(project, 'poki', parts)['index.html'].includes('poki-sdk.js'));
  assert.ok(siteFiles(project, 'crazygames', parts)['index.html'].includes('crazygames-sdk-v3.js'));
  assert.ok(siteFiles(project, 'itch', parts)['README.txt'].includes('960 × 540'));
});

/** Run portal.js with a pretend website SDK and return what it called. */
async function runPortal(site: Site, sdk: (log: string[], game: { paused: boolean; muted: boolean }) => object) {
  const log: string[] = [];
  const game = { paused: false, muted: false };
  const win: Record<string, unknown> = { addEventListener: () => {}, removeEventListener: () => {} };
  if (site === 'poki') win.PokiSDK = sdk(log, game);
  else win.CrazyGames = { SDK: sdk(log, game) };
  new Function('window', 'console', portalScript(site))(win, console);
  const portal = win.roarPortal as { ready(g: object): void; between(go: () => Promise<void>): Promise<void>; rewarded(): Promise<boolean>; gameplayStart(): void };
  portal.ready(game);
  await new Promise((r) => setTimeout(r, 10));
  portal.gameplayStart();
  await portal.between(async () => { log.push('scene changed'); });
  const reward = await portal.rewarded();
  return { log, game, reward };
}

test('Poki: loading, gameplay and an advert between scenes with the game paused and quiet', async () => {
  const { log, game, reward } = await runPortal('poki', (log, game) => ({
    init: () => { log.push('init'); return Promise.resolve(); },
    gameLoadingFinished: () => log.push('loaded'),
    gameplayStart: () => log.push('start'),
    gameplayStop: () => log.push('stop'),
    commercialBreak: () => { log.push(`ad paused=${game.paused} muted=${game.muted}`); return Promise.resolve(); },
    rewardedBreak: () => Promise.resolve(true),
  }));
  assert.deepEqual(log, ['init', 'loaded', 'start', 'stop', 'ad paused=true muted=true', 'scene changed', 'start']);
  assert.deepEqual(game, { paused: false, muted: false });
  assert.equal(reward, true);
});

test('CrazyGames: loading, gameplay, midgame advert and a failed rewarded advert', async () => {
  const { log, game, reward } = await runPortal('crazygames', (log, game) => ({
    init: () => { log.push('init'); return Promise.resolve(); },
    game: {
      loadingStart: () => log.push('loadingStart'), loadingStop: () => log.push('loadingStop'),
      gameplayStart: () => log.push('start'), gameplayStop: () => log.push('stop'), happytime: () => log.push('happy'),
    },
    ad: {
      requestAd: (kind: string, cb: { adStarted(): void; adFinished(): void; adError(e: unknown): void }) => {
        cb.adStarted();
        log.push(`${kind} paused=${game.paused} muted=${game.muted}`);
        if (kind === 'rewarded') cb.adError('no fill'); else cb.adFinished();
      },
    },
  }));
  assert.deepEqual(log, ['init', 'loadingStart', 'loadingStop', 'start', 'stop', 'midgame paused=true muted=true', 'scene changed', 'start', 'rewarded paused=true muted=true']);
  assert.deepEqual(game, { paused: false, muted: false });
  assert.equal(reward, false, 'no reward when the advert did not play');
});

test('without the website SDK (ad blocker, own computer) everything still works', async () => {
  for (const site of ['poki', 'crazygames'] as Site[]) {
    const win: Record<string, unknown> = { addEventListener: () => {}, removeEventListener: () => {} };
    new Function('window', 'console', portalScript(site))(win, console);
    const portal = win.roarPortal as { ready(g: object): void; between(go: () => Promise<void>): Promise<void>; rewarded(): Promise<boolean> };
    const game = { paused: false, muted: false };
    portal.ready(game);
    let changed = false;
    await portal.between(async () => { changed = true; });
    assert.equal(changed, true);
    assert.equal(await portal.rewarded(), false);
    assert.deepEqual(game, { paused: false, muted: false });
  }
});
