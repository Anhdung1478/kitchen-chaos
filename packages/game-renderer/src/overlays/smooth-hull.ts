import { BufferAttribute, BufferGeometry } from "three";

const QUANTUM = 1e4;
const clamp = (value: number): number => Math.min(Math.max(value, -1), 1);

/**
 * A geometry for the outline hull: it shares `position` and `index` with `source` and adds `aSmooth`, the outline
 * direction of every vertex. Vertices at the same place (quantised to 1e-4) are welded, and their face normals are
 * added with the corner angle as weight (area weights let the big faces of a thin plate drown its rim), so a box corner grows along its diagonal instead of splitting into three faces, and
 * the rim of a thin plate points outwards and not only up or down.
 * Built once per source geometry (the caller caches it); it is a snapshot: a source whose vertices move needs a new one.
 */
export function buildSmoothHull(source: BufferGeometry): BufferGeometry {
  const position = source.getAttribute("position");
  const index = source.index;
  const count = position.count;
  const welds = new Map<string, number>();
  const weldOf = new Int32Array(count);
  for (let i = 0; i < count; i += 1) {
    const key = `${Math.round(position.getX(i) * QUANTUM)},${Math.round(position.getY(i) * QUANTUM)},${Math.round(position.getZ(i) * QUANTUM)}`;
    let id = welds.get(key);
    if (id === undefined) {
      id = welds.size;
      welds.set(key, id);
    }
    weldOf[i] = id;
  }

  const sums = new Float64Array(welds.size * 3);
  const triangles = (index === null ? count : index.count) / 3;
  const at = (corner: number): number => (index === null ? corner : index.getX(corner));
  for (let t = 0; t < triangles; t += 1) {
    const a = at(t * 3);
    const b = at(t * 3 + 1);
    const c = at(t * 3 + 2);
    const ax = position.getX(a);
    const ay = position.getY(a);
    const az = position.getZ(a);
    const bx = position.getX(b);
    const by = position.getY(b);
    const bz = position.getZ(b);
    const cx = position.getX(c);
    const cy = position.getY(c);
    const cz = position.getZ(c);
    const abx = bx - ax;
    const aby = by - ay;
    const abz = bz - az;
    const acx = cx - ax;
    const acy = cy - ay;
    const acz = cz - az;
    const bcx = cx - bx;
    const bcy = cy - by;
    const bcz = cz - bz;
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const normalLength = Math.hypot(nx, ny, nz);
    if (normalLength < 1e-12) continue;
    // The interior angle at each corner, from the edge lengths (law of cosines).
    const lab = Math.hypot(abx, aby, abz);
    const lac = Math.hypot(acx, acy, acz);
    const lbc = Math.hypot(bcx, bcy, bcz);
    const angles = [
      Math.acos(clamp((lab * lab + lac * lac - lbc * lbc) / (2 * lab * lac))),
      Math.acos(clamp((lab * lab + lbc * lbc - lac * lac) / (2 * lab * lbc))),
      Math.acos(clamp((lac * lac + lbc * lbc - lab * lab) / (2 * lac * lbc))),
    ];
    const corners = [a, b, c];
    for (let k = 0; k < 3; k += 1) {
      const w = (weldOf[corners[k] ?? 0] ?? 0) * 3;
      const weight = (angles[k] ?? 0) / normalLength;
      sums[w] = (sums[w] ?? 0) + nx * weight;
      sums[w + 1] = (sums[w + 1] ?? 0) + ny * weight;
      sums[w + 2] = (sums[w + 2] ?? 0) + nz * weight;
    }
  }

  const sourceNormal = source.getAttribute("normal");
  const smooth = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const w = (weldOf[i] ?? 0) * 3;
    let x = sums[w] ?? 0;
    let y = sums[w + 1] ?? 0;
    let z = sums[w + 2] ?? 0;
    let length = Math.hypot(x, y, z);
    if (length < 1e-12) {
      // Faces that cancel exactly (a closed zero-thickness sheet): fall back to the source's own normal, else up.
      x = sourceNormal?.getX(i) ?? 0;
      y = sourceNormal?.getY(i) ?? 1;
      z = sourceNormal?.getZ(i) ?? 0;
      length = Math.hypot(x, y, z) || 1;
    }
    smooth[i * 3] = x / length;
    smooth[i * 3 + 1] = y / length;
    smooth[i * 3 + 2] = z / length;
  }

  const hull = new BufferGeometry();
  hull.setAttribute("position", position);
  if (index !== null) hull.setIndex(index);
  hull.setAttribute("aSmooth", new BufferAttribute(smooth, 3));
  return hull;
}
