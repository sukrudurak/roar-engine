/**
 * The script runner shared by the 2D and 3D project players: turns script text into create / update / onHit,
 * reports mistakes without stopping the game, and gives scripts lms (SCORM) and portal (games websites).
 * @internal
 */
import type { Value } from './events';

/** What a script can use. */
export interface ScriptHooks {
  create?: () => void | Promise<void>;
  update?: (dt: number) => void;
  onHit?: (other: any) => void;
}

let guard: typeof import('./loopguard') | undefined;
let guardLoading: Promise<void> | undefined;

/**
 * Load the loop guard (a JavaScript reader) before scripts are compiled. Players call this when a project has
 * scripts, so games without scripts do not download it.
 */
export function prepareScripts(): Promise<void> {
  return (guardLoading ??= import('./loopguard').then((m) => { guard = m; }));
}

/** Wrap a hook so a loop that never ends switches that hook off instead of freezing every frame. */
function guarded<T extends (...a: any[]) => any>(f: T | undefined, name: string): T | undefined {
  if (typeof f !== 'function') return undefined;
  let off = false;
  const stop = (e: unknown) => {
    if ((e as Error)?.name !== 'LoopTooLong') return e;
    off = true;
    return new Error(`${(e as Error).message} Its ${name}() is switched off until the game starts again.`);
  };
  return ((...a: unknown[]) => {
    if (off) return undefined;
    try {
      const r = f(...a);
      return r && typeof (r as Promise<unknown>).then === 'function' ? (r as Promise<unknown>).catch((e) => { throw stop(e); }) : r;
    } catch (e) {
      throw stop(e);
    }
  }) as T;
}

/**
 * Turn script text into hooks. The code can use: self, scene, input, game, find(name), findAll(tag),
 * goTo(sceneName), asset(name), vars, lms (SCORM) and portal (games websites).
 */
export function compile(code: string | undefined, where: string, vars: Record<string, unknown>): ScriptHooks {
  if (!code || !code.trim()) return {};
  // Every loop gets a time check, so a loop that never ends cannot freeze the page (see loopguard.ts).
  const loops = guard?.loopHelpers();
  const body = (loops && guard!.guardLoops(code)) || code;
  const names = Object.keys(vars);
  try {
    const fn = new Function(
      ...names, '__roarLoopStart', '__roarLoopTick',
      `"use strict";\n${body}\n;return {
        create: typeof create === 'function' ? create : undefined,
        update: typeof update === 'function' ? update : undefined,
        onHit: typeof onHit === 'function' ? onHit : undefined,
      };`,
    );
    const hooks = fn(...names.map((n) => vars[n]), loops?.start ?? (() => [0, 0]), loops?.tick ?? (() => undefined)) as ScriptHooks;
    return { create: guarded(hooks.create, 'create'), update: guarded(hooks.update, 'update'), onHit: guarded(hooks.onHit, 'onHit') };
  } catch (e) {
    console.error(`[Roar.js] The script of "${where}" has a mistake: ${(e as Error).message}`);
    return {};
  }
}

/** Run a script hook, and report (once) instead of stopping the game when it fails. */
export function safe(where: string, fn: () => unknown, told: Set<string>): void {
  try {
    const r = fn();
    if (r && typeof (r as Promise<unknown>).catch === 'function') (r as Promise<unknown>).catch((e) => report(where, e, told));
  } catch (e) {
    report(where, e, told);
  }
}

export function report(where: string, e: unknown, told: Set<string>): void {
  if (told.has(where)) return;
  told.add(where);
  console.error(`[Roar.js] Error in the script of "${where}": ${(e as Error)?.message ?? e}`);
}

export function hex(c: string | undefined, fallback: string): string {
  return c && c.trim() ? c : fallback;
}

/** Game-wide variables live on the game, so they last from scene to scene. */
export function gameVars(game: object, project: { variables?: Record<string, Value> }): Record<string, Value> {
  const g = game as { roarVars?: Record<string, Value> };
  return (g.roarVars ??= { ...(project.variables ?? {}) });
}

/** Talks to a learning platform when the game runs inside a SCORM package. */
export function lmsHelper() {
  const lms = () => (globalThis as { roarLMS?: { complete(): void; score(raw: number, max?: number): void } }).roarLMS;
  return {
    complete: () => lms()?.complete(),
    score: (raw: number, max?: number) => lms()?.score(raw, max),
  };
}

/**
 * A games website the game is published on (itch.io, Poki, CrazyGames…), set by the export as
 * window.roarPortal. Without one every call does nothing.
 */
export interface Portal {
  ready?(game: unknown): void;
  gameplayStart?(): void;
  gameplayStop?(): void;
  adBreak?(): Promise<void>;
  rewarded?(): Promise<boolean>;
  happy?(): void;
  between?(go: () => Promise<void>): Promise<void>;
}
export const portal = () => (globalThis as { roarPortal?: Portal }).roarPortal;

/** For scripts: talk to the games website. Safe to call anywhere — it does nothing when there is none. */
export function portalHelper() {
  return {
    /** The player is playing again (after a menu, pause or game over). */
    gameplayStart: () => portal()?.gameplayStart?.(),
    /** Play has stopped: game over, a menu or a pause. */
    gameplayStop: () => portal()?.gameplayStop?.(),
    /** A natural break: the website may show an advert. The game is paused and quiet until it ends. */
    adBreak: (): Promise<void> => portal()?.adBreak?.() ?? Promise.resolve(),
    /** Offer a reward for watching an advert. Resolves true only if the player earned it. Tell the player first! */
    rewarded: (): Promise<boolean> => portal()?.rewarded?.() ?? Promise.resolve(false),
    /** A big moment (beat a boss, new high score): some websites celebrate it. */
    happy: () => portal()?.happy?.(),
  };
}


/** @internal Show why a game could not start, on the page where the game would be (the reason is already in the console). */
export function showStartError(canvas: HTMLElement | undefined, e: unknown): void {
  const box = canvas?.parentElement;
  if (!box) return;
  const note = document.createElement('div');
  note.setAttribute('role', 'alert');
  note.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;font:16px system-ui,sans-serif;color:#fff;background:#05060ccc;z-index:5';
  note.textContent = `This game could not start: ${String((e as Error)?.message ?? e).replace('[Roar.js] ', '')}`;
  if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
  box.appendChild(note);
}
