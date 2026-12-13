/** Static world-space export of triangle meshes including instances and mirrored transforms. */
import { Vec3, mat4, type Mat4 } from './math';
import { Mesh, Node3D, InstancedMesh, type Geometry } from './scene';

export type MeshFormat = 'obj' | 'ply' | 'stl' | 'glb' | 'vtk';
export async function exportMesh(root: Node3D, format: MeshFormat): Promise<Blob> {
  if (format === 'glb') return (await import('./exportglb')).exportGLB(root);
  if (!['obj', 'stl', 'ply', 'vtk'].includes(format)) throw Error('Unsupported export format');
  root.updateWorldFromRoot();
  let points = 0,
    faces = 0;
  const parts: { geo: Geometry; transform: Mat4; reverse: boolean }[] = [];
  function visit(node: Node3D) {
    if (!node.visible) return;
    if (node instanceof Mesh) {
      const geo = node.geometry,
        count = node instanceof InstancedMesh ? node.count : 1;
      const n = geo.index?.length ?? geo.vertexCount;
      if (n % 3) throw Error('Expected complete triangles');
      points += geo.vertexCount * count;
      faces += (n / 3) * count;
      if (points > 5_000_000 || faces > 5_000_000 || parts.length + count > 100_000)
        throw RangeError('Export exceeds the mesh limit');
      for (let i = 0; i < count; i++) {
        const m =
          node instanceof InstancedMesh
            ? mat4.multiply(mat4.create(), node.worldMatrix, node.instanceMatrix.subarray(i * 16, i * 16 + 16))
            : node.worldMatrix;
        const det =
          m[0] * (m[5] * m[10] - m[6] * m[9]) -
          m[4] * (m[1] * m[10] - m[2] * m[9]) +
          m[8] * (m[1] * m[6] - m[2] * m[5]);
        parts.push({ geo, transform: m, reverse: det < 0 });
      }
    }
    for (const child of node.children) visit(child);
  }
  visit(root);
  if (!faces) throw Error('No visible triangles to export');
  const binary = format === 'stl' ? new DataView(new ArrayBuffer(84 + 50 * faces)) : undefined;
  const lines: string[] = [],
    triangles: string[] = [];
  if (binary) binary.setUint32(80, faces, true);
  if (format === 'vtk')
    lines.push('# vtk DataFile Version 3.0', 'Roar mesh', 'ASCII', 'DATASET POLYDATA', 'POINTS ' + points + ' float');
  if (format === 'ply')
    lines.push(
      'ply',
      'format ascii 1.0',
      'element vertex ' + points,
      'property float x',
      'property float y',
      'property float z',
      'element face ' + faces,
      'property list uchar int vertex_indices',
      'end_header',
    );
  let base = format === 'obj' ? 1 : 0,
    offset = 84;
  const write = (p: Vec3) => {
    for (const v of [p.x, p.y, p.z]) {
      binary!.setFloat32(offset, v, true);
      offset += 4;
    }
  };
  for (const { geo, transform, reverse } of parts) {
    const vertex = (i: number) =>
      new Vec3(geo.position[i * 3], geo.position[i * 3 + 1], geo.position[i * 3 + 2]).applyMat4(transform);
    if (!binary)
      for (let i = 0; i < geo.vertexCount; i++) {
        const p = vertex(i);
        lines.push((format === 'obj' ? 'v ' : '') + p.x + ' ' + p.y + ' ' + p.z);
      }
    const index = (i: number) => geo.index?.[i] ?? i;
    for (let k = 0; k < (geo.index?.length ?? geo.vertexCount); k += 3) {
      const i = index(k),
        j = index(k + (reverse ? 2 : 1)),
        l = index(k + (reverse ? 1 : 2));
      if (binary) {
        const a = vertex(i),
          b = vertex(j),
          c = vertex(l);
        write(b.clone().sub(a).cross(c.clone().sub(a)).normalize());
        write(a);
        write(b);
        write(c);
        offset += 2;
      } else triangles.push((format === 'obj' ? 'f ' : '3 ') + (base + i) + ' ' + (base + j) + ' ' + (base + l));
    }
    base += geo.vertexCount;
  }
  if (format === 'vtk') lines.push('POLYGONS ' + faces + ' ' + faces * 4);
  return binary
    ? new Blob([binary.buffer], { type: 'model/stl' })
    : new Blob([lines.join('\n'), '\n', triangles.join('\n'), '\n'], {
        type: format === 'obj' ? 'model/obj' : 'text/plain',
      });
}
