import type { InstancedMesh } from '../engine3d/scene';
import type { Scene3D } from '../world3d/Scene3D';
import { randomSource, type TerrainField } from './terrain';

export interface VegetationOptions {
  /** Maximum number of trees. Placement stops early if suitable ground is scarce. */
  trees?: number;
  /** Maximum number of grass blades across all patches. */
  grass?: number;
  /** Return false to reserve paths or building plots. */
  where?: (x: number, z: number) => boolean;
}

export function treeSites(
  field: TerrainField,
  count: number,
  water: number,
  snow: number,
  where?: VegetationOptions['where'],
) {
  if (!Number.isInteger(count) || count < 0 || count > 1000000) throw RangeError("Invalid forest size");
  const random = randomSource(field.seed ^ 0x3e411);
  const sites: { x: number; y: number; z: number; height: number; color: string }[] = [];
  const cells = new Set<number>();
  const cols = Math.ceil(field.size / 1.35);
  for (let i = 0; i < count * 8 && sites.length < count; i++) {
    const x = (random() - 0.5) * field.size,
      z = (random() - 0.5) * field.size;
    const id = Math.floor((x + field.size / 2) / 1.35) + cols * Math.floor((z + field.size / 2) / 1.35);
    if (cells.has(id)) continue;
    const y = field.heightAt(x, z);
    if (y < water + 0.48 || y > snow - 0.7 || field.slopeAt(x, z) > 37 || (where && !where(x, z))) continue;
    cells.add(id);
    sites.push({
      x,
      y,
      z,
      height: 1.4 + random() * 3.2,
      color: ['#245a4b', '#235345', '#377258', '#42764d'][Math.floor(random() * 4)],
    });
  }
  return sites;
}

export async function plant(
  scene: Scene3D,
  field: TerrainField,
  water: number,
  snow: number,
  options: VegetationOptions,
) {
  const { trees = 480, grass = 30000, where } = options;
  const sites = treeSites(field, trees, water, snow, where);
  const forest: InstancedMesh[] = [];
  // The trunk and two overlapping crowns use three draws for the entire forest.
  if (sites.length)
    for (const [level, diameter, length] of [
      [0.13, 0.07, 0.44],
      [0.49, 0.53, 0.68],
      [0.76, 0.37, 0.58],
    ]) {
      const trunk = level === 0.13;
      const group = scene.many(
        trunk ? 'cylinder' : 'cone',
        sites.length,
        (i) => {
          const { x, y, z, height, color } = sites[i];
          return { x, y: y + height * level, z, scale: height, color: trunk ? '#594432' : color };
        },
        { shadows: false, rough: 1 },
      );
      const mesh = group.obj as InstancedMesh;
      for (let i = 0; i < sites.length; i++) {
        const m = mesh.instanceMatrix,
          k = i * 16;
        m[k] *= diameter;
        m[k + 5] *= length;
        m[k + 10] *= diameter;
      }
      mesh.instanceVersion++;
      forest.push(mesh);
    }
  const patches: { x: number; z: number; mesh: InstancedMesh; capacity: number }[] = [];
  const size = field.size / 4;
  for (let i = 0; i < 16; i++) {
    const x = ((i % 4) - 1.5) * size,
      z = (Math.floor(i / 4) - 1.5) * size;
    const count = Math.floor(grass / 16) + (i < grass % 16 ? 1 : 0);
    if (!count) continue;
    const actor = await scene.grass({
      centre: { x, z },
      area: size,
      count,
      height: 0.32,
      random: randomSource(field.seed + 101 * i),
      where: (a, b) => {
        const y = field.heightAt(a, b);
        return y > water + 0.28 && y < snow && field.slopeAt(a, b) < 43 && (!where || where(a, b));
      },
    });
    const mesh = actor.obj as InstancedMesh;
    patches.push({ x, z, mesh, capacity: mesh.count });
  }
  return { treeCount: sites.length, forest, patches };
}
