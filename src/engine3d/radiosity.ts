import { DirectionalLight, PointLight, Mesh, InstancedMesh, type Scene, type Node3D } from './scene';
import { Vec3 } from './math';
import { triangle } from './pick';
import { localPose } from './pose';

interface Patch {
  mesh: Mesh;
  centre: Vec3;
  normal: Vec3;
  area: number;
  vertices: Float32Array;
  rgb: number[];
  links: [Patch, number][];
}

/** Opt-in diffuse radiosity for small dynamic scenes. One patch per face, area-weighted output per mesh. */
export function dynamicLighting(scene: Scene, bounces = 2) {
  if (!Number.isInteger(bounces) || bounces < 1 || bounces > 8) throw RangeError('Expected 1–8 bounces');
  if (scene.updateIndirect) throw Error('Indirect lighting already active');
  const areas = new Map<Mesh, number>();
  function clear() {
    for (const mesh of areas.keys()) delete mesh.indirect;
    areas.clear();
  }
  function solve() {
    clear();
    const patches: Patch[] = [],
      lights: (DirectionalLight | PointLight)[] = [];
    function collect(node: Node3D) {
      if (!node.visible) return;
      if (node instanceof DirectionalLight || node instanceof PointLight) lights.push(node);
      if (node instanceof Mesh && !(node instanceof InstancedMesh) && !node.material.transparent) {
        const p = localPose(node),
          idx = node.geometry.index;
        function vertex(i: number) {
          const k = (idx ? idx[i] : i) * 3;
          return new Vec3(p[k], p[k + 1], p[k + 2]).applyMat4(node.worldMatrix);
        }
        for (let i = 0; i + 2 < (idx?.length ?? p.length / 3); i += 3) {
          const a = vertex(i),
            b = vertex(i + 1),
            c = vertex(i + 2);
          const normal = b.clone().sub(a).cross(c.clone().sub(a)),
            area = normal.length() / 2;
          if (area < 1e-10) continue;
          const vertices = new Float32Array([a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z]);
          patches.push({
            mesh: node,
            centre: a
              .add(b)
              .add(c)
              .scale(1 / 3),
            normal: normal.normalize(),
            area,
            vertices,
            rgb: [],
            links: [],
          });
          areas.set(node, (areas.get(node) ?? 0) + area);
        }
      }
      node.children.forEach(collect);
    }
    collect(scene);
    const visible = (a: Patch, d: Vec3, length: number, b?: Patch) =>
      !patches.some((t) => {
        if (t === a || t === b) return false;
        const hit = triangle(a.centre, d, t.vertices, 0, 3, 6);
        return hit !== null && hit < length - 1e-5;
      });
    for (const a of patches) {
      const m = a.mesh.material;
      a.mesh.indirect = [0, 0, 0];
      a.rgb = m.emissive.map((x) => x * m.emissiveIntensity);
      for (const l of lights) {
        const sun = l instanceof DirectionalLight;
        const d = l.worldPosition().sub(sun ? l.target.worldPosition() : a.centre);
        const r = d.length();
        d.normalize();
        const cos = a.normal.dot(d);
        if (cos <= 0 || !visible(a, d, sun ? Infinity : r)) continue;
        const falloff = sun
          ? 1
          : Math.max(0, 1 - (l.range ? r / l.range : 0) ** 4) ** 2 / Math.max(0.01, r * r);
        for (let k = 0; k < 3; k++)
          a.rgb[k] += (cos * falloff * l.color[k] * l.intensity * m.color[k] * (1 - m.metalness)) / Math.PI;
      }
      let total = 0;
      for (const b of patches) {
        if (a === b) continue;
        const d = b.centre.clone().sub(a.centre),
          r = d.length();
        d.normalize();
        const weight =
          (Math.max(0, d.dot(a.normal)) * Math.max(0, -d.dot(b.normal)) * b.area) /
          (Math.PI * r * r + b.area);
        if (weight > 0 && visible(a, d, r, b)) {
          a.links.push([b, weight]);
          total += weight;
        }
      }
      if (total > 1) for (const link of a.links) link[1] /= total;
    }
    for (let step = 0; step < bounces; step++) {
      const next = patches.map((a) => {
        const m = a.mesh.material;
        const rgb = [0, 0, 0];
        for (const [b, w] of a.links)
          for (let k = 0; k < 3; k++) rgb[k] += b.rgb[k] * w * m.color[k] * (1 - m.metalness);
        for (let k = 0; k < 3; k++) a.mesh.indirect![k] += (rgb[k] * a.area) / areas.get(a.mesh)!;
        return rgb;
      });
      patches.forEach((a, i) => (a.rgb = next[i]));
    }
  }
  scene.updateIndirect = solve;
  return {
    update() {
      scene.updateWorld();
      if (scene.updateIndirect === solve) solve();
    },
    dispose() {
      if (scene.updateIndirect === solve) delete scene.updateIndirect;
      clear();
    },
  };
}
