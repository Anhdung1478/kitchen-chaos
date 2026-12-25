import { BufferAttribute, BufferGeometry } from "three";
import { DIMENSIONS } from "../style/proportions";

const QUANTUM = 1e4;
const clamp = (value: number): number => Math.min(Math.max(value, -1), 1);

/**
 * The band round the top of a counter. A hull shows only where it stands out over something lower, and the counters of
 * a row are level and touch: their tops cover the hull of the one between them, and a wall covers its back. The band
 * lies on the edge of the top, so nothing beside the counter can cover it. In front, where the hull shows below the
 * edge, the band hangs over the rounded lip and meets it, so that both read as one line.
 */
const BAND = {
  half: 0.5,
  inside: 0.045,
  outside: 0.03,
  frontInside: 0.01,
  frontOutside: 0.065,
  lift: 0.012,
  /** What stands so high over the edge of the counter top is its lip. */
  lipLeast: 0.005,
  lipMost: 0.03,
} as const;

/** Whether a geometry fills its tile up to the counter top: it has both back corners of the counter's slab. */
function hasCounterTop(source: BufferGeometry): boolean {
  const position = source.getAttribute("position");
  // The slab's own top is up to 5 mm under the counter top: the coloured inset lies on it.
  const near = (value: number, wanted: number): boolean => Math.abs(value - wanted) < 6e-3;
  let left = false;
  let right = false;
  for (let i = 0; i < position.count; i += 1) {
    if (!near(position.getY(i), DIMENSIONS.counterTop) || !near(position.getZ(i), -BAND.half))
      continue;
    left ||= near(position.getX(i), -BAND.half);
    right ||= near(position.getX(i), BAND.half);
  }
  return left && right;
}

/**
 * How high the edge of the top stands: the counter top, or the lip on it (a sink with its dish rack has one), which
 * would cover a band laid under it.
 */
function edgeTop(source: BufferGeometry): number {
  const position = source.getAttribute("position");
  let top: number = DIMENSIONS.counterTop;
  for (let i = 0; i < position.count; i += 1) {
    const y = position.getY(i);
    const out = Math.max(Math.abs(position.getX(i)), Math.abs(position.getZ(i)));
    if (
      y > Math.max(top, DIMENSIONS.counterTop + BAND.lipLeast) &&
      y < DIMENSIONS.counterTop + BAND.lipMost &&
      out > BAND.half - BAND.inside
    )
      top = y;
  }
  return top;
}

/** Adds the band to a hull: eight triangles that face down, because the hull's material draws back faces. */
function addBand(hull: BufferGeometry, edge: number): void {
  const position = hull.getAttribute("position");
  const smooth = hull.getAttribute("aSmooth");
  const count = position.count;
  const y = edge + BAND.lift;
  const out = BAND.half + BAND.outside;
  const into = BAND.half - BAND.inside;
  // A lip is covered whole: the hull shows behind it, and would draw a second line.
  const front = BAND.half - (edge > DIMENSIONS.counterTop ? BAND.inside : BAND.frontInside);
  const lip = BAND.half + BAND.frontOutside;
  const corners = [
    [-out, -out],
    [out, -out],
    [out, lip],
    [-out, lip],
    [-into, -into],
    [into, -into],
    [into, front],
    [-into, front],
  ] as const;
  const points = new Float32Array((count + corners.length) * 3);
  // The band stays where it is laid: its outline direction is zero.
  const directions = new Float32Array(points.length);
  for (let i = 0; i < count; i += 1) {
    points.set([position.getX(i), position.getY(i), position.getZ(i)], i * 3);
    directions.set([smooth.getX(i), smooth.getY(i), smooth.getZ(i)], i * 3);
  }
  corners.forEach(([x, z], i) => points.set([x, y, z], (count + i) * 3));
  const index = hull.index;
  const indices = Array.from({ length: index?.count ?? count }, (_, i) => index?.getX(i) ?? i);
  for (let side = 0; side < 4; side += 1) {
    const a = count + side;
    const b = count + ((side + 1) % 4);
    indices.push(a, b, b + 4, a, b + 4, a + 4);
  }
  hull.setAttribute("position", new BufferAttribute(points, 3));
  hull.setAttribute("aSmooth", new BufferAttribute(directions, 3));
  hull.setIndex(indices);
}

/** Outline directions that are known without welding, by source geometry. */
const KNOWN = new WeakMap<BufferGeometry, () => Float32Array>();

/**
 * For a geometry joined from pieces that touch nowhere: says how to get its outline directions from those of the
 * pieces. Welding a full pile of dishes takes longer than a frame may, and a pile changes while its station is faced.
 */
export function provideDirections(source: BufferGeometry, directions: () => Float32Array): void {
  KNOWN.set(source, directions);
}

/**
 * A geometry for the outline hull: it shares `position` and `index` with `source` and adds `aSmooth`, the outline
 * direction of every vertex. Vertices at the same place (quantised to 1e-4) are welded, and their face normals are
 * added with the corner angle as weight (area weights let the big faces of a thin plate drown its rim), so a box corner grows along its diagonal instead of splitting into three faces, and
 * the rim of a thin plate points outwards and not only up or down.
 * A geometry that fills its tile up to the counter top gets a band round that top too, and then its own positions.
 * Built once per source geometry (the caller caches it); it is a snapshot: a source whose vertices move needs a new one.
 */
export function buildSmoothHull(source: BufferGeometry): BufferGeometry {
  const position = source.getAttribute("position");
  const index = source.index;
  const count = position.count;
  const known = KNOWN.get(source);
  if (known !== undefined) {
    const hull = new BufferGeometry();
    hull.setAttribute("position", position);
    if (index !== null) hull.setIndex(index);
    hull.setAttribute("aSmooth", new BufferAttribute(known(), 3));
    return hull;
  }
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
  if (hasCounterTop(source)) addBand(hull, edgeTop(source));
  return hull;
}
