/**
 * The Roar 3D player: plays an exported 3D Roar game (game.mode '3d').
 * The game itself is in window.ROAR_PROJECT (from project.js), so it works even
 * when someone double-clicks index.html on their computer.
 */
import { playProject3D } from '../../src/world3d/project3d';
import type { RoarProject } from '../../src/projectfile';

const project = (window as unknown as { ROAR_PROJECT?: RoarProject }).ROAR_PROJECT;
const box = document.getElementById('game')!;
if (!project) {
  box.textContent = 'This game could not find its project file (project.js).';
} else {
  try {
    (window as any).roarGame = playProject3D(project, { parent: box });
  } catch (e) {
    box.textContent = (e as Error).message;
  }
}
