/**
 * Export → Games websites: itch.io, Poki and CrazyGames.
 * Every pack is the normal web game (index.html at the root of the zip) plus, for Poki and CrazyGames,
 * the website's own game SDK (loaded from the website, not bundled) and portal.js, which tells the
 * website when the game has loaded, when play starts and stops, and asks for advert breaks between scenes.
 * Scripts can use the same things through `portal` (see project.ts). The game never names a company.
 */
import type { RoarProject } from 'roar-engine';

export type Site = 'itch' | 'poki' | 'crazygames';

export interface SiteInfo {
  id: Site;
  name: string;
  /** Script tag for the website's SDK (empty for itch.io). */
  sdk: string;
  /** Limits we check before download. */
  maxFiles: number;
  maxMB: number;
  limitsText: string;
  steps: string[];
}

export const SITES: Record<Site, SiteInfo> = {
  itch: {
    id: 'itch',
    name: 'itch.io',
    sdk: '',
    maxFiles: 1000,
    maxMB: 500,
    limitsText: 'itch.io accepts up to 1,000 files, 500 MB in total and 200 MB per file.',
    steps: [
      'Sign in at itch.io → your name → Upload new project.',
      'Kind of project: HTML.',
      'Upload this .zip and tick "This file will be played in the browser".',
      'Embed options: "Embed in page", viewport {W} × {H} px, tick "Fullscreen button" and, if it works with touch, "Mobile friendly".',
      'Save as Draft, open the page and play it once, then set Visibility to Public.',
    ],
  },
  poki: {
    id: 'poki',
    name: 'Poki',
    sdk: '<script src="https://game-cdn.poki.com/scripts/v2/poki-sdk.js"></script>',
    maxFiles: 1500,
    maxMB: 50,
    limitsText: 'Poki reviews every game and likes a small first download; this pack is checked against 50 MB.',
    steps: [
      'Sign up for Poki for Developers and create a game.',
      'Upload this .zip in the Poki Inspector and test it there: loading, play, adverts between scenes.',
      'When it plays well, send it for review. Poki plays it and replies.',
      "Before you send it, read Poki's game requirements in Poki for Developers.",
    ],
  },
  crazygames: {
    id: 'crazygames',
    name: 'CrazyGames',
    sdk: '<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>',
    maxFiles: 1500,
    maxMB: 50,
    limitsText: 'CrazyGames asks for 1,500 files at most and a first download of 50 MB or less (20 MB or less to be shown on the mobile home page).',
    steps: [
      'Sign up on the CrazyGames Developer Portal and upload a new HTML5 game.',
      'Upload this .zip and open the preview: it shows the SDK events (loading, gameplay start and stop, adverts).',
      'Fill in the title, description, controls and pictures, then submit it.',
      'Rules to know: land straight in the game (no long menus) and keep it suitable for PEGI 12. Full list: docs.crazygames.com → Requirements.',
    ],
  },
};

/** portal.js for one website: the same small set of calls, each website's own words inside. */
export function portalScript(site: Site): string {
  if (site === 'itch') return '';
  const head = `/* Roar Engine — talks to ${SITES[site].name}. Made by the export, safe to read. */
(function () {
  var game = null, playing = false;
  function quiet(on) { if (game) { game.paused = on; game.muted = on; } }
  function safe(f) { try { return f(); } catch (e) { console.warn('[Roar.js] website SDK:', e); } }
`;
  const poki = `  var sdk = window.PokiSDK;
  var started = sdk ? sdk.init().catch(function () {}) : Promise.resolve();
  function start() { if (!playing && sdk) { playing = true; safe(function () { sdk.gameplayStart(); }); } }
  function stop() { if (playing && sdk) { playing = false; safe(function () { sdk.gameplayStop(); }); } }
  window.roarPortal = {
    ready: function (g) {
      game = g;
      started.then(function () {
        if (sdk) safe(function () { sdk.gameLoadingFinished(); });
        // Poki: gameplay starts with the player's first click, tap or key.
        var first = function () { start(); window.removeEventListener('pointerdown', first); window.removeEventListener('keydown', first); };
        window.addEventListener('pointerdown', first);
        window.addEventListener('keydown', first);
      });
    },
    gameplayStart: start,
    gameplayStop: stop,
    adBreak: function () {
      if (!sdk) return Promise.resolve();
      quiet(true);
      var done = function () { quiet(false); };
      return Promise.resolve(safe(function () { return sdk.commercialBreak(); })).then(done, done);
    },
    rewarded: function () {
      if (!sdk) return Promise.resolve(false);
      quiet(true);
      return Promise.resolve(safe(function () { return sdk.rewardedBreak({ size: 'medium' }); }))
        .then(function (ok) { quiet(false); return !!ok; }, function () { quiet(false); return false; });
    },
    happy: function () {},
    between: function (go) {
      var self = this, was = playing;
      stop();
      return self.adBreak().then(go).then(function () { if (was) start(); });
    }
  };
`;
  const crazy = `  var sdk = window.CrazyGames && window.CrazyGames.SDK;
  var started = sdk ? sdk.init().then(function () { safe(function () { sdk.game.loadingStart(); }); }).catch(function () { sdk = null; }) : Promise.resolve();
  function start() { if (!playing && sdk) { playing = true; safe(function () { sdk.game.gameplayStart(); }); } }
  function stop() { if (playing && sdk) { playing = false; safe(function () { sdk.game.gameplayStop(); }); } }
  function advert(kind) {
    return new Promise(function (resolve) {
      if (!sdk) return resolve(false);
      quiet(true);
      var end = function (ok) { quiet(false); resolve(ok); };
      try {
        sdk.ad.requestAd(kind, {
          adStarted: function () { quiet(true); },
          adFinished: function () { end(true); },
          adError: function () { end(false); }
        });
      } catch (e) { console.warn('[Roar.js] website SDK:', e); end(false); }
    });
  }
  window.roarPortal = {
    ready: function (g) {
      game = g;
      // CrazyGames: land straight in the game, so gameplay starts as soon as it has loaded.
      started.then(function () { if (sdk) safe(function () { sdk.game.loadingStop(); }); start(); });
    },
    gameplayStart: start,
    gameplayStop: stop,
    adBreak: function () { return advert('midgame').then(function () {}); },
    rewarded: function () { return advert('rewarded'); },
    happy: function () { if (sdk) safe(function () { sdk.game.happytime(); }); },
    between: function (go) {
      var self = this, was = playing;
      stop();
      return self.adBreak().then(go).then(function () { if (was) start(); });
    }
  };
`;
  return head + (site === 'poki' ? poki : crazy) + '})();\n';
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export function sitePage(p: RoarProject, site: Site): string {
  const info = SITES[site];
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, user-scalable=no">
<title>${esc(p.name || 'Roar game')}</title>
<meta name="generator" content="Roar Engine">
${info.sdk}
<style>
  html, body { margin: 0; height: 100%; background: #000; overflow: hidden; touch-action: none; }
  #game { width: 100vw; height: 100vh; display: flex; align-items: center; justify-content: center; color: #fff; font: 16px system-ui, sans-serif; }
</style>
</head>
<body>
<div id="game"></div>
${site === 'itch' ? '' : '<script src="portal.js"></script>\n'}<script src="project.js"></script>
<script src="roar-player.js"></script>
<script>
  // Keep the page still: arrow keys, space and the mouse wheel are for the game.
  window.addEventListener('keydown', function (e) { if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].indexOf(e.key) >= 0) e.preventDefault(); });
  window.addEventListener('wheel', function (e) { e.preventDefault(); }, { passive: false });
</script>
</body>
</html>
`;
}

export function siteReadme(p: RoarProject, site: Site): string {
  const info = SITES[site];
  const steps = info.steps.map((s, i) => `  ${i + 1}. ${s.replace('{W}', String(p.game.width)).replace('{H}', String(p.game.height))}`).join('\n');
  return `${p.name} — for ${info.name}
Made with Roar Engine — https://github.com/sukrudurak/roar-engine

HOW TO PUT IT ON ${info.name.toUpperCase()}
${steps}

LIMITS
  ${info.limitsText}
${site === 'itch' ? '' : `
WHAT THE GAME TELLS THE WEBSITE (portal.js)
  - when it has loaded and when play starts and stops;
  - a break for an advert each time the scene changes or restarts (the game is paused and quiet until it ends);
  - scripts can also use portal.adBreak(), portal.rewarded() (resolves true if the player earned a reward),
    portal.happy() and portal.gameplayStop() / portal.gameplayStart().
  The website decides if an advert really plays. On your own computer the website's SDK is missing,
  so every call simply does nothing and the game plays normally.
`}
FILES
  index.html     the page${site === 'itch' ? '' : `\n  portal.js      talks to ${info.name}`}
  project.js     your game
  roar-player.js the Roar engine that plays it
  LICENSES.txt   licences of the open-source code inside
`;
}

/** All files of the pack, at the root of the zip (index.html first level, as all three websites expect). */
export function siteFiles(p: RoarProject, site: Site, parts: { player: string; licences: string }): Record<string, string> {
  const files: Record<string, string> = {
    'index.html': sitePage(p, site),
    'project.js': `/* ${p.name} — made with Roar Engine */\nwindow.ROAR_PROJECT = ${JSON.stringify(p)};\n`,
    'roar-player.js': parts.player,
    'LICENSES.txt': parts.licences,
    'README.txt': siteReadme(p, site),
  };
  if (site !== 'itch') files['portal.js'] = portalScript(site);
  return files;
}
