/**
 * The loop guard as its own small file for exported games: added in front of the player only when a game has
 * Roar.js scripts (the players themselves read it from here, so games without scripts stay small).
 */
import * as guard from '../../src/loopguard';

(globalThis as { __roarLoopGuard?: typeof guard }).__roarLoopGuard = guard;
