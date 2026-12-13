import { finish } from './finish';
import {
  Node3D,
  AmbientLight,
  HemisphereLight,
  PointLight,
  DirectionalLight,
  SpotLight,
  InstancedMesh,
  Mesh,
  SkinnedMesh,
  Skeleton,
  StandardMaterial,
} from './scene';
import { Clip, type Track } from './animation';
import { copyTriangles, type TriangleBuffer } from './buffer';
import { mat4 } from './math';
import { budgetFor } from './fetchfile';
import type { LoadedModel } from './gltf';

type RGB = { r: number; g: number; b: number };
type XYZ = { x: number; y: number; z: number };
type Attribute = NonNullable<TriangleBuffer['attributes']['position']>;
interface Source {
  name?: string;
  uuid?: string;
  children?: Source[];
  visible?: boolean;
  isLight?: boolean;
  isAmbientLight?: boolean;
  isHemisphereLight?: boolean;
  isDirectionalLight?: boolean;
  isPointLight?: boolean;
  isSpotLight?: boolean;
  color?: RGB;
  groundColor?: RGB;
  intensity?: number;
  distance?: number;
  castShadow?: boolean;
  target?: Source;
  angle?: number;
  penumbra?: number;
  count?: number;
  instanceMatrix?: { array: ArrayLike<number>; itemSize: number };
  instanceColor?: Attribute | null;
  morphTexture?: unknown;
  isCamera?: boolean;
  isInstancedMesh?: boolean;
  isPoints?: boolean;
  isLine?: boolean;
  position?: XYZ;
  quaternion?: XYZ & { w: number };
  scale?: XYZ;
  rotation?: XYZ;
  matrixAutoUpdate?: boolean;
  matrix?: { elements: number[] };
  geometry?: TriangleBuffer & {
    attributes: { skinIndex?: Attribute; skinWeight?: Attribute };
    morphAttributes?: object;
  };
  material?: {
    color?: RGB;
    emissive?: RGB;
    emissiveIntensity?: number;
    roughness?: number;
    metalness?: number;
    clearcoat?: number;
    clearcoatRoughness?: number;
    ior?: number;
    transmission?: number;
    thickness?: number;
    iridescence?: number;
    iridescenceThicknessRange?: number[];
    anisotropy?: number;
    anisotropyRotation?: number;
    opacity?: number;
    alphaTest?: number;
    depthTest?: boolean;
    depthWrite?: boolean;
    transparent?: boolean;
    side?: number;
    wireframe?: boolean;
    isMeshBasicMaterial?: boolean;
    map?: unknown;
    roughnessMap?: unknown;
    metalnessMap?: unknown;
    alphaMap?: unknown;
    aoMap?: unknown;
    normalMap?: unknown;
    emissiveMap?: unknown;
    isShaderMaterial?: boolean;
    vertexColors?: boolean;
  };
  skeleton?: { bones: Source[]; boneInverses: { elements: number[] }[] };
  bindMatrix?: { elements: number[] };
  animations?: SourceClip[];
}
interface SourceClip {
  name: string;
  tracks: {
    name: string;
    times: ArrayLike<number>;
    values: ArrayLike<number>;
    getInterpolation?: () => number;
    createInterpolant?: { isInterpolantFactoryMethodGLTFCubicSpline?: boolean };
  }[];
}
class NeedsAdapter extends Error {}
function rgb(c: RGB): [number, number, number] {
  return [c.r, c.g, c.b];
}

/** Import ordinary transform trees, triangle meshes, bone weights and TRS clips directly. */
export function convertObject(input: unknown, animations?: unknown[]): LoadedModel | null {
  const source = input as Source;
  if (
    !source ||
    typeof source !== 'object' ||
    Array.isArray(source) ||
    !('geometry' in source || 'children' in source || 'position' in source || 'isObject3D' in source)
  )
    throw TypeError('Expected a mesh, a scene tree, an actor or GLB data');
  const nodes = new Map<Source, Node3D>(),
    names = new Map<string, Node3D>();
  const budget = budgetFor();
  function visit(s: Source, depth: number): Node3D {
    if (!s || typeof s !== 'object' || nodes.has(s) || depth > 256 || nodes.size >= 100000)
      throw Error('Invalid scene hierarchy');
    if (s.isCamera || s.isLine || s.isPoints || s.morphTexture) throw new NeedsAdapter();
    let node: Node3D;
    if (s.isLight) {
      const power = s.intensity ?? 1;
      const light = s.isAmbientLight
        ? new AmbientLight(0xffffff, power)
        : s.isHemisphereLight
          ? new HemisphereLight(0xffffff, 0xffffff, power)
          : s.isPointLight
            ? new PointLight(0xffffff, power, s.distance ?? 0)
            : s.isDirectionalLight
              ? new DirectionalLight(0xffffff, power)
              : s.isSpotLight
                ? new SpotLight(0xffffff, power, s.distance ?? 0)
                : null;
      if (!light) throw new NeedsAdapter();
      if (s.color) light.color = rgb(s.color);
      if (light instanceof HemisphereLight && s.groundColor) light.groundColor = rgb(s.groundColor);
      if (light instanceof SpotLight) {
        light.angle = s.angle ?? Math.PI / 3;
        light.penumbra = s.penumbra ?? 0;
      }
      light.castShadow = !!s.castShadow;
      node = light;
    } else if (s.geometry) {
      const g = s.geometry,
        m = s.material;
      if (
        Array.isArray(m) ||
        m?.roughnessMap ||
        m?.metalnessMap ||
        m?.alphaMap ||
        m?.aoMap ||
        m?.map ||
        m?.normalMap ||
        m?.emissiveMap ||
        m?.isShaderMaterial ||
        Object.keys(g.morphAttributes ?? {}).length
      )
        throw new NeedsAdapter();
      const count = g.attributes.position?.count ?? 0;
      budget.spend('vertices', count);
      budget.spend('indices', g.index?.count ?? count);
      const geo = copyTriangles(g),
        mat = new StandardMaterial();
      if (m?.color) mat.color = rgb(m.color);
      if (m?.emissive) mat.emissive = rgb(m.emissive);
      mat.emissiveIntensity = m?.emissiveIntensity ?? 1;
      mat.roughness = m?.roughness ?? 0.6;
      mat.metalness = m?.metalness ?? 0;
      mat.finish = finish({
        clearcoat: m?.clearcoat, coatRoughness: m?.clearcoatRoughness,
        ior: m?.ior, transmission: m?.transmission, thickness: m?.thickness, iridescence: m?.iridescence,
        filmThickness: m?.iridescenceThicknessRange?.[1], anisotropy: m?.anisotropy,
        anisotropyRotation: m?.anisotropyRotation
      });
      mat.opacity = m?.opacity ?? 1;
      mat.transparent = m?.transparent ?? mat.opacity < 1;
      mat.vertexColors = !!geo.color && (m?.vertexColors ?? true);
      mat.doubleSided = m?.side === 2;
      mat.unlit = !!m?.isMeshBasicMaterial;
      mat.wireframe = !!m?.wireframe;
      mat.depthWrite = m?.depthWrite ?? true;
      mat.depthTest = m?.depthTest ?? true;
      mat.alphaCutoff = m?.alphaTest ?? 0;
      if (s.isInstancedMesh) {
        if (s.skeleton) throw new NeedsAdapter();
        const count = s.count ?? 0,
          matrices = s.instanceMatrix,
          colors = s.instanceColor;
        if (
          !Number.isSafeInteger(count) ||
          count < 0 ||
          !matrices ||
          matrices.itemSize !== 16 ||
          matrices.array.length < count * 16 ||
          (colors && (colors.count < count || colors.itemSize !== 3))
        )
          throw Error('Invalid instance attributes');
        budget.spend('vertices', count * 4);
        const group = new InstancedMesh(geo, mat, count);
        if (colors) group.instanceColor = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
          for (let j = 0; j < 16; j++) group.instanceMatrix[16 * i + j] = matrices.array[16 * i + j];
          if (colors) group.instanceColor!.set([colors.getX(i), colors.getY(i), colors.getZ(i)], 3 * i);
        }
        if (
          !group.instanceMatrix.every(Number.isFinite) ||
          group.instanceColor?.some((x) => !Number.isFinite(x))
        )
          throw Error('Invalid instance values');
        node = group;
      } else node = s.skeleton ? new SkinnedMesh(geo, mat) : new Mesh(geo, mat);
      if (s.skeleton) {
        const { skinIndex: j, skinWeight: w } = g.attributes;
        if (!j || !w || [j, w].some((a) => a.count !== count || a.itemSize !== 4))
          throw Error('Invalid skin attributes');
        geo.joints = new Uint16Array(count * 4);
        geo.weights = new Float32Array(count * 4);
        for (let i = 0; i < count; i++) {
          const ids = [j.getX(i), j.getY(i), j.getZ(i), j.getW(i)];
          const weights = [w.getX(i), w.getY(i), w.getZ(i), w.getW(i)];
          if (
            ids.some(
              (id) => !Number.isInteger(id) || id < 0 || id >= s.skeleton!.bones.length || id > 65535,
            ) ||
            weights.some((v) => !Number.isFinite(v) || v < 0)
          )
            throw Error('Invalid bone influence');
          geo.joints.set(ids, 4 * i);
          geo.weights.set(weights, 4 * i);
        }
      }
    } else node = new Node3D();
    nodes.set(s, node);
    node.name = s.name ?? '';
    node.visible = s.visible ?? true;
    if (s.name) names.set(s.name, node);
    if (s.uuid) names.set(s.uuid, node);
    if (s.position) node.position.copy(s.position);
    if (s.scale) node.scale.copy(s.scale);
    if (s.quaternion) {
      const q = s.quaternion;
      node.useQuaternion = true;
      node.quaternion.set([q.x, q.y, q.z, q.w]);
    } else if (s.rotation) node.rotation.set(s.rotation.x, s.rotation.y, s.rotation.z);
    if (s.matrixAutoUpdate === false && s.matrix) {
      node.matrixAuto = false;
      node.matrix.set(s.matrix.elements);
    }
    for (const child of s.children ?? []) node.add(visit(child, depth + 1));
    return node;
  }
  try {
    const root = visit(source, 0);
    for (const [s, node] of nodes) {
      if ((node instanceof DirectionalLight || node instanceof SpotLight) && s.target) {
        const target = nodes.get(s.target);
        if (target) node.target = target;
        else if (s.target.position) node.target.position.copy(s.target.position);
      }
      if (!(node instanceof SkinnedMesh) || !s.skeleton) continue;
      const { bones, boneInverses } = s.skeleton;
      if (bones.length !== boneInverses.length || bones.some((b) => !nodes.has(b))) throw new NeedsAdapter();
      const bind = s.bindMatrix ? new Float32Array(s.bindMatrix.elements) : mat4.create();
      node.skeleton = new Skeleton(
        bones.map((b) => nodes.get(b)!),
        boneInverses.map((m) => mat4.multiply(mat4.create(), new Float32Array(m.elements), bind)),
      );
    }
    const clips = ((animations ?? source.animations ?? []) as SourceClip[]).map((clip, i) => {
      const tracks = clip.tracks.map((track): Track => {
        const match = /^(.*)\.(position|scale|quaternion)$/.exec(track.name);
        if (!match) throw new NeedsAdapter();
        // Read the final bone selector without backtracking over repeated malformed prefixes.
        const binding = match[1];
        const start = binding.lastIndexOf('.bones[');
        const target = start >= 0 && start + 7 < binding.length - 1 && binding.endsWith(']') &&
          binding.indexOf(']', start + 7) === binding.length - 1
          ? binding.slice(start + 7, -1) : binding;
        const node = target ? names.get(target) : root;
        const cubic = track.createInterpolant?.isInterpolantFactoryMethodGLTFCubicSpline;
        const mode = cubic ? 2301 : (track.getInterpolation?.() ?? 2301);
        if (!node || ![2300, 2301].includes(mode)) throw new NeedsAdapter();
        const path =
          match[2] === 'quaternion' ? 'rotation' : match[2] === 'position' ? 'translation' : 'scale';
        budget.spend('animationValues', track.values.length);
        if (
          !track.times.length ||
          track.values.length !== track.times.length * (cubic ? 3 : 1) * (path === 'rotation' ? 4 : 3)
        )
          throw Error('Invalid animation dimensions');
        const times = Float32Array.from(track.times),
          values = Float32Array.from(track.values);
        if (
          !values.every(Number.isFinite) ||
          times.some((time, k) => !Number.isFinite(time) || time < 0 || (k > 0 && time <= times[k - 1]))
        )
          throw Error('Invalid animation samples');
        return {
          node,
          path,
          times,
          values,
          interpolation: cubic ? 'CUBICSPLINE' : mode === 2300 ? 'STEP' : 'LINEAR',
        };
      });
      return new Clip(clip.name || String(i), tracks);
    });
    const scene = new Node3D();
    scene.add(root);
    return { scene, clips };
  } catch (error) {
    if (error instanceof NeedsAdapter) return null;
    throw error;
  }
}
