import { shapes, Geometry, StandardMaterial, InstancedMesh } from '../engine3d/scene';
import { mat4, quat, Vec3, colorToLinear, DEG } from '../engine3d/math';
import { randomSource } from './terrain';
import { Actor3D } from '../world3d/Actor3D';
import type { Scene3D } from '../world3d/Scene3D';

export type StreetModel =
  | 'bench'
  | 'hydrant'
  | 'bin'
  | 'lamp'
  | 'signal'
  | 'tree'
  | 'car'
  | 'person'
  | 'tower'
  | 'pavement'
  | 'road';
export interface Placement {
  x: number;
  y: number;
  z: number;
  yaw?: number;
  width?: number;
  height?: number;
  depth?: number;
}
export interface DistrictOptions {
  blocksX?: number;
  blocksZ?: number;
  lotsX?: number;
  lotsZ?: number;
  lot?: number;
  street?: number;
  seed?: number;
}

/** Bake material zones into vertex colours so repeated props share a single instanced draw. */
export function streetModel(kind: StreetModel, seed = 1) {
  if (!Number.isSafeInteger(seed)) throw RangeError('Invalid model seed');
  const random = randomSource(seed);
  const positions: number[] = [],
    normals: number[] = [],
    uv: number[] = [],
    colours: number[] = [],
    ids: number[] = [],
    zones: number[] = [];
  const palette = new Map<number, number>();
  function add(g: Geometry, c: number, x: number, y: number, z: number, roll = 0) {
    const rgb = colorToLinear(c),
      base = positions.length / 3,
      cs = Math.cos(roll),
      sn = Math.sin(roll);
    if (!palette.has(c)) palette.set(c, palette.size);
    for (let i = 0; i < g.position.length; i += 3) {
      const p = g.position,
        n = g.normal!;
      positions.push(x + cs * p[i] - sn * p[i + 1], y + sn * p[i] + cs * p[i + 1], z + p[i + 2]);
      normals.push(cs * n[i] - sn * n[i + 1], sn * n[i] + cs * n[i + 1], n[i + 2]);
      colours.push(...rgb);
      zones.push(palette.get(c)!);
    }
    uv.push(...g.uv!);
    for (const id of g.index!) ids.push(id + base);
  }
  const box = (c: number, w: number, h: number, d: number, x: number, y: number, z: number) =>
    add(shapes.box(w, h, d), c, x, y, z);
  const pole = (c: number, r: number, h: number, x = 0, y = h / 2, z = 0) =>
    add(shapes.cylinder(r, r, h, 12), c, x, y, z);
  const metal = 0x31414b,
    wood = 0xac6941,
    glass = 0x80b3cb,
    light = 0xffedb5;
  switch (kind) {
    case 'bench':
      for (const x of [-0.78, 0.78]) {
        for (const z of [-0.2, 0.2]) box(metal, 0.07, 0.44, 0.07, x, 0.22, z);
        box(metal, 0.07, 0.46, 0.07, x, 0.62, -0.2);
        box(metal, 0.09, 0.06, 0.55, x, 0.4, 0);
      }
      for (let i = -2; i <= 2; i++) box(wood, 1.8, 0.05, 0.091, 0, 0.45, i * 0.11);
      for (const h of [0.62, 0.78]) box(wood, 1.8, 0.13, 0.045, 0, h, -0.16);
      break;
    case 'hydrant':
      pole(0xca3e25, 0.13, 0.68);
      pole(metal, 0.18, 0.08);
      pole(metal, 0.16, 0.065, 0, 0.66);
      add(shapes.sphere(0.13, 12, 6), 0xca3e25, 0, 0.69, 0);
      add(shapes.cylinder(0.067, 0.067, 0.47, 10), metal, 0, 0.43, 0, Math.PI / 2);
      break;
    case 'bin':
      pole(0x457461, 0.26, 0.77);
      pole(metal, 0.28, 0.08, 0, 0.76);
      pole(0x151c23, 0.22, 0.01, 0, 0.8);
      break;
    case 'lamp':
    case 'signal': {
      const lamp = kind === 'lamp',
        h = lamp ? 9 : 6.5,
        arm = lamp ? 2.4 : 5.5;
      pole(metal, 0.1, h);
      pole(metal, 0.18, 0.42);
      box(metal, 0.14, 0.14, arm, 0, h - 0.07, arm / 2);
      if (lamp) box(light, 0.44, 0.17, 0.85, 0, h - 0.2, arm);
      else {
        box(metal, 0.59, 1.55, 0.47, 0, h - 0.85, arm);
        [0xe64830, 0xf5b135, 0x38ad67].forEach((c, i) =>
          add(shapes.sphere(0.187, 10, 6), c, 0, h - 0.38 - i * 0.46, arm + 0.2),
        );
      }
      break;
    }
    case 'tree':
      pole(0x684838, 0.17, 3.15);
      for (let i = 0; i < 6; i++) {
        const a = i * 2.4;
        add(
          shapes.cylinder(0.05, 0.11, 1.65, 7),
          wood,
          0.48 * Math.cos(a),
          2.52 + i * 0.16,
          0.46 * Math.sin(a),
          -0.6 * Math.cos(a),
        );
        add(
          shapes.sphere(0.88 + random() * 0.45, 9, 6),
          i % 2 ? 0x578e45 : 0x33704b,
          0.8 * Math.cos(a),
          3.3 + i * 0.27,
          0.78 * Math.sin(a),
        );
      }
      break;
    case 'car': {
      const paint = [0xc34232, 0x2c6d97, 0xf0a82b, 0xe9e3d6][Math.floor(random() * 4)];
      box(paint, 1.77, 0.64, 4.1, 0, 0.65, 0);
      box(glass, 1.53, 0.58, 2.22, 0, 1.17, -0.17);
      box(paint, 1.6, 0.1, 2.26, 0, 1.48, -0.17);
      for (const side of [-1, 1]) {
        box(light, 0.42, 0.16, 0.04, 0.58 * side, 0.75, 2.05);
        box(0xbd2219, 0.41, 0.14, 0.04, 0.58 * side, 0.7, -2.05);
        for (const z of [-1.29, 1.29]) {
          add(shapes.cylinder(0.34, 0.34, 0.22, 16), 0x18212a, 0.85 * side, 0.34, z, Math.PI / 2);
          add(shapes.cylinder(0.18, 0.18, 0.235, 16), 0xbac1c8, 0.86 * side, 0.34, z, Math.PI / 2);
        }
      }
      break;
    }
    case 'person':
      for (const s of [-1, 1]) {
        box(metal, 0.145, 0.79, 0.19, 0.1 * s, 0.48, 0);
        box(0x221e1c, 0.16, 0.1, 0.29, 0.1 * s, 0.05, 0.04);
        pole(0x426282, 0.072, 0.61, 0.27 * s, 1.12);
      }
      box(0x426282, 0.41, 0.66, 0.28, 0, 1.15, 0);
      add(shapes.sphere(0.17, 10, 7), 0xb97d55, 0, 1.58, 0);
      break;
    case 'tower':
      box(0x536878, 0.94, 0.98, 0.94, 0, 0.49, 0);
      for (let i = 0; i < 20; i++)
        box(i % 5 === 0 ? 0x334456 : glass, 0.95, 0.026, 0.95, 0, 0.035 + i * 0.048, 0);
      box(metal, 0.65, 0.02, 0.65, 0, 0.99, 0);
      break;
    case 'pavement':
      box(0xacada8, 1, 1, 1, 0, 0.5, 0);
      break;
    case 'road':
      box(0x414850, 1, 1, 1, 0, -0.5, 0);
      for (let i = 0; i < 10; i++) box(0xffdc91, 0.012, 0.01, 0.047, 0, 0.005, -0.45 + i * 0.1);
      break;
    default:
      throw RangeError('Unknown street model');
  }
  const geometry = new Geometry(new Float32Array(positions), {
    index: new Uint16Array(ids),
    normal: new Float32Array(normals),
    uv: new Float32Array(uv),
  });
  geometry.color = new Float32Array(colours);
  return { geometry, zones: new Uint16Array(zones) };
}

export function streetBatch(kind: StreetModel, placements: Placement[], seed = 1) {
  if (placements.length > 100000) throw RangeError('Too many placements');
  const { geometry } = streetModel(kind, seed),
    material = new StandardMaterial();
  material.vertexColors = true;
  const mesh = new InstancedMesh(geometry, material, placements.length);
  const matrix = mat4.create(),
    q = quat.create(),
    up = new Vec3(0, 1, 0);
  placements.forEach(({ x, y, z, width = 1, height = 1, depth = 1, yaw = 0 }, i) => {
    if (![x, y, z, width, height, depth, yaw].every(Number.isFinite) || Math.min(width, height, depth) <= 0)
      throw RangeError('Invalid placement');
    mat4.compose(
      matrix,
      new Vec3(x, y, z),
      quat.fromAxisAngle(q, up, yaw * DEG),
      new Vec3(width, height, depth),
    );
    mesh.setMatrixAt(i, matrix);
  });
  mesh.visible = placements.length > 0;
  mesh.castShadow = kind !== 'road' && kind !== 'pavement';
  mesh.receiveShadow = true;
  return mesh;
}

/** Centre the district at the origin. Tower lots and public furniture share the same layout. */
export function districtPlan(options: DistrictOptions = {}) {
  const { blocksX = 2, blocksZ = 2, lotsX = 3, lotsZ = 2, lot = 30, street = 22, seed = 1 } = options;
  if (
    ![blocksX, blocksZ, lotsX, lotsZ].every((n) => Number.isInteger(n) && n >= 1 && n <= 32) ||
    blocksX * blocksZ * lotsX * lotsZ > 16384 ||
    ![lot, street].every((n) => Number.isFinite(n) && n >= 8 && n <= 10000) ||
    lot < 16 ||
    !Number.isSafeInteger(seed)
  )
    throw RangeError('Invalid district layout');
  const w = lotsX * lot,
    d = lotsZ * lot,
    width = blocksX * (w + street) - street,
    depth = blocksZ * (d + street) - street;
  const batches = new Map<StreetModel, Placement[]>(),
    random = randomSource(seed);
  function put(kind: StreetModel, p: Placement) {
    if (!batches.has(kind)) batches.set(kind, []);
    batches.get(kind)!.push(p);
  }
  for (let i = 0; i <= blocksX; i++)
    put('road', {
      x: i * (w + street) - (width + street) / 2,
      y: 0,
      z: 0,
      width: street,
      height: 0.1,
      depth: depth + 2 * street,
    });
  for (let i = 0; i < blocksX; i++) {
    const x = i * (w + street) + (w - width) / 2;
    for (let j = 0; j <= blocksZ; j++)
      put('road', {
        x,
        y: 0,
        z: j * (d + street) - (depth + street) / 2,
        width: street,
        height: 0.1,
        depth: w,
        yaw: 90,
      });
    for (let j = 0; j < blocksZ; j++) {
      const z = j * (d + street) + (d - depth) / 2,
        y = 0.15;
      put('pavement', { x, y: 0, z, width: w, height: y, depth: d });
      const dx = (w - 8) / lotsX,
        dz = (d - 8) / lotsZ;
      for (let a = 0; a < lotsX; a++)
        for (let b = 0; b < lotsZ; b++)
          put('tower', {
            x: x + dx * (a - (lotsX - 1) / 2),
            y,
            z: z + dz * (b - (lotsZ - 1) / 2),
            width: dx * 0.92,
            height: 18 + random() ** 2 * 120,
            depth: dz * 0.92,
          });
      for (const side of [-1, 1]) {
        const yaw = side === 1 ? 0 : 180,
          edge = z + side * (d / 2 - 1.2);
        const items: StreetModel[] = ['lamp', 'bench', 'bin', 'person', 'tree', 'hydrant'];
        items.forEach((kind, k) =>
          put(kind, { x: x + w * ((k + 0.5) / items.length - 0.5), y, z: edge, yaw }),
        );
        put('car', { x, y: 0, z: z + side * (d / 2 + 1.6), yaw: 90 * side });
        put('signal', { x: x + side * (w / 2 - 0.5), y, z: z + side * (d / 2 - 0.5), yaw });
      }
    }
  }
  return { width, depth, batches };
}

export function createDistrict(scene: Scene3D, options: DistrictOptions = {}) {
  const plan = districtPlan(options),
    actors = new Map<StreetModel, Actor3D>();
  function dispose() {
    for (const actor of actors.values()) actor.destroy();
    actors.clear();
  }
  try {
    for (const [kind, placements] of plan.batches) {
      const mesh = streetBatch(kind, placements, options.seed);
      actors.set(kind, scene.add(new Actor3D(mesh), mesh.geometry));
    }
  } catch (error) {
    dispose();
    throw error;
  }
  return { width: plan.width, depth: plan.depth, actors, dispose };
}
