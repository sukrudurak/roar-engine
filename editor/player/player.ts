/**
 * The Roar player: plays an exported Roar game.
 * The game itself is in window.ROAR_PROJECT (from project.js), so it works even
 * when someone double-clicks index.html on their computer.
 */
import { playProject, type RoarProject } from '../../src/index';

const project = (window as unknown as { ROAR_PROJECT?: RoarProject }).ROAR_PROJECT;
const box = document.getElementById('game')!;
if (!project) {
  box.textContent = 'This game could not find its project file (project.js).';
} else {
  try {
    (window as any).roarGame = playProject(project, { parent: box });
  } catch (e) {
    box.textContent = (e as Error).message;
  }
}
