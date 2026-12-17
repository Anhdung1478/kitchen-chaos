import {
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  CatmullRomCurve3,
  CylinderGeometry,
  Euler,
  ExtrudeGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  Path,
  Quaternion,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Object3D,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { isDynamic } from "./meta.js";
import { createPrng } from "./prng.js";
import { PALETTE } from "./style/palette.js";
import { SEGMENTS } from "./style/proportions.js";
import type { ColorValue, Vec3 } from "./types.js";

export { createPrng };

export interface GeometryStats {
  readonly entries: number;
  readonly created: number;
  readonly disposed: number;
  readonly triangles: number;
}
export interface GeometryCache {
  /** Returns the cached geometry for id, or builds, normalises and caches it. */
  get(id: string, build: () => BufferGeometry): BufferGeometry;
  peek(id: string): BufferGeometry | undefined;
  stats(): GeometryStats;
  dispose(): void;
}

type Rgb = [number, number, number];
type Pair = readonly [number, number];

export type ShapeSpec =
  | { kind: "roundedBox"; size: Vec3; radius: number; segments?: number }
  | {
      kind: "capsule";
      radius: number;
      /** The straight section; the total length is length + 2 * radius. */
      length: number;
      capSegments?: number;
      radialSegments?: number;
    }
  | {
      kind: "sphere";
      radius: number;
      widthSegments?: number;
      heightSegments?: number;
      phiStart?: number;
      phiLength?: number;
      thetaStart?: number;
      thetaLength?: number;
    }
  | {
      kind: "cylinder";
      radiusTop: number;
      radiusBottom: number;
      height: number;
      radialSegments?: number;
      openEnded?: boolean;
      thetaStart?: number;
      thetaLength?: number;
    }
  | {
      kind: "lathe";
      points: readonly Pair[];
      segments?: number;
      phiStart?: number;
      phiLength?: number;
    }
  | {
      kind: "tube";
      points: readonly Vec3[];
      radius: number;
      radiusEnd?: number;
      tubularSegments?: number;
      radialSegments?: number;
      closed?: boolean;
    }
  | {
      kind: "extrude";
      outline: readonly Pair[];
      depth: number;
      bevel?: number;
      holes?: readonly (readonly Pair[])[];
      curveSegments?: number;
    }
  | {
      kind: "torus";
      radius: number;
      tube: number;
      radialSegments?: number;
      tubularSegments?: number;
      arc?: number;
    }
  | { kind: "icosahedron"; radius: number; detail?: number }
  | { kind: "geometry"; geometry: BufferGeometry };

export interface PartSpec {
  shape: ShapeSpec;
  /** Whole part. */
  color: ColorValue;
  /** Cylinder caps (groups 1 and 2), e.g. cut faces. */
  capColor?: ColorValue;
  /** Overrides color along the axis of the part's own bounding box. */
  gradient?: { axis: "x" | "y" | "z"; from: ColorValue; to: ColorValue };
  position?: Vec3;
  /** XYZ radians. */
  rotation?: Vec3;
  scale?: Vec3 | number;
}

/** How far charred vertices drift towards their original colour. Kept small so the result stays near black. */
const CHAR_TINT = 0.012;
const EMBER_SHARE = 0.045;

export function linearRgb(hex: ColorValue): Rgb {
  const c = new Color(hex);
  return [c.r, c.g, c.b];
}

const luminance = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Smooth normals per position, but only across faces within 60 degrees of each other, so hard edges stay hard. */
function computeSmoothNormals(g: BufferGeometry): void {
  const pos = g.getAttribute("position");
  const count = pos.count;
  const faceNormals: Vector3[] = [];
  const buckets = new Map<string, number[]>();
  const key = (i: number): string =>
    `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  for (let f = 0; f < count / 3; f += 1) {
    a.fromBufferAttribute(pos, f * 3);
    b.fromBufferAttribute(pos, f * 3 + 1);
    c.fromBufferAttribute(pos, f * 3 + 2);
    // Cross product length is twice the area, so the unnormalised normal is area-weighted.
    // A new vector per face: pushing the scratch vector would make every entry the last face.
    faceNormals.push(new Vector3().subVectors(c, b).cross(new Vector3().subVectors(a, b)));
    for (let k = 0; k < 3; k += 1) {
      const id = key(f * 3 + k);
      const list = buckets.get(id);
      if (list) list.push(f);
      else buckets.set(id, [f]);
    }
  }
  const out = new Float32Array(count * 3);
  const sum = new Vector3();
  for (let i = 0; i < count; i += 1) {
    const own = faceNormals[Math.floor(i / 3)];
    sum.set(0, 0, 0);
    if (own && own.lengthSq() > 0) {
      const ownDir = own.clone().normalize();
      for (const f of buckets.get(key(i)) ?? []) {
        const other = faceNormals[f];
        if (other && other.clone().normalize().dot(ownDir) > 0.5) sum.add(other);
      }
    }
    if (sum.lengthSq() === 0) sum.set(0, 1, 0);
    sum.normalize();
    out[i * 3] = sum.x;
    out[i * 3 + 1] = sum.y;
    out[i * 3 + 2] = sum.z;
  }
  g.setAttribute("normal", new BufferAttribute(out, 3));
}

/**
 * A new, non-indexed geometry with exactly position, normal, uv and color.
 * Groups are cleared unless keepGroups is true (cylinders that carry a capColor).
 */
export function normalizeGeometry(g: BufferGeometry, keepGroups = false): BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g.clone();
  for (const name of Object.keys(out.attributes)) {
    if (name !== "position" && name !== "normal" && name !== "uv" && name !== "color") {
      out.deleteAttribute(name);
    }
  }
  const count = out.getAttribute("position").count;
  if (!out.getAttribute("normal")) out.computeVertexNormals();
  if (!out.getAttribute("uv")) out.setAttribute("uv", new Float32BufferAttribute(count * 2, 2));
  if (!out.getAttribute("color")) {
    out.setAttribute("color", new Float32BufferAttribute(new Float32Array(count * 3).fill(1), 3));
  }
  if (!keepGroups) out.clearGroups();
  return out;
}

function bboxOf(g: BufferGeometry): { min: Vector3; max: Vector3 } {
  g.computeBoundingBox();
  const box = g.boundingBox;
  if (!box) throw new Error("geometry has no position data");
  return { min: box.min, max: box.max };
}

function rawShape(shape: ShapeSpec): BufferGeometry {
  switch (shape.kind) {
    case "roundedBox": {
      const segments =
        shape.segments ??
        (Math.min(...shape.size) < 0.2 ? SEGMENTS.roundedBoxSmall : SEGMENTS.roundedBoxLarge);
      const [w, h, d] = shape.size;
      return new RoundedBoxGeometry(w, h, d, segments, shape.radius);
    }
    case "capsule":
      return new CapsuleGeometry(
        shape.radius,
        shape.length,
        shape.capSegments ?? SEGMENTS.capsuleCap,
        shape.radialSegments ?? 12,
        1,
      );
    case "sphere":
      return new SphereGeometry(
        shape.radius,
        shape.widthSegments ?? 16,
        shape.heightSegments ?? 12,
        shape.phiStart,
        shape.phiLength,
        shape.thetaStart,
        shape.thetaLength,
      );
    case "cylinder":
      return new CylinderGeometry(
        shape.radiusTop,
        shape.radiusBottom,
        shape.height,
        shape.radialSegments ?? 16,
        1,
        shape.openEnded ?? false,
        shape.thetaStart,
        shape.thetaLength,
      );
    case "lathe":
      return new LatheGeometry(
        shape.points.map(([x, y]) => new Vector2(x, y)),
        shape.segments ?? 16,
        shape.phiStart,
        shape.phiLength,
      );
    case "tube":
      return rawTube(shape);
    case "extrude": {
      const toShape = new Shape(shape.outline.map(([x, y]) => new Vector2(x, y)));
      for (const hole of shape.holes ?? []) {
        toShape.holes.push(new Path(hole.map(([x, y]) => new Vector2(x, y))));
      }
      const bevel = shape.bevel ?? 0;
      return new ExtrudeGeometry(toShape, {
        depth: shape.depth,
        bevelEnabled: bevel > 0,
        bevelSize: bevel,
        bevelThickness: bevel,
        bevelSegments: 2,
        ...(shape.curveSegments !== undefined ? { curveSegments: shape.curveSegments } : {}),
      });
    }
    case "torus":
      return new TorusGeometry(
        shape.radius,
        shape.tube,
        shape.radialSegments ?? 8,
        shape.tubularSegments ?? 24,
        shape.arc,
      );
    case "icosahedron":
      return new IcosahedronGeometry(shape.radius, shape.detail ?? 1);
    case "geometry":
      return shape.geometry;
  }
}

function rawTube(shape: Extract<ShapeSpec, { kind: "tube" }>): BufferGeometry {
  const tubular = shape.tubularSegments ?? 24;
  const radial = shape.radialSegments ?? 8;
  const curve = new CatmullRomCurve3(
    shape.points.map(([x, y, z]) => new Vector3(x, y, z)),
    shape.closed ?? false,
  );
  const g = new TubeGeometry(curve, tubular, shape.radius, radial, shape.closed ?? false);
  const end = shape.radiusEnd;
  if (end === undefined) return g;
  const pos = g.getAttribute("position");
  const ringSize = radial + 1;
  const centre = new Vector3();
  const p = new Vector3();
  for (let i = 0; i < pos.count; i += 1) {
    const fraction = Math.floor(i / ringSize) / tubular;
    const scale = (shape.radius + (end - shape.radius) * fraction) / shape.radius;
    curve.getPointAt(fraction, centre);
    p.fromBufferAttribute(pos, i).sub(centre).multiplyScalar(scale).add(centre);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  pos.needsUpdate = true;
  return g;
}

/** Builds one shape: normalised, colour white. */
export function buildShape(shape: ShapeSpec): BufferGeometry {
  return normalizeGeometry(rawShape(shape));
}

function applyColors(g: BufferGeometry, part: PartSpec, capGroups: boolean): void {
  const colors = g.getAttribute("color");
  const pos = g.getAttribute("position");
  const base = linearRgb(part.color);
  const set = (i: number, [r, gr, b]: Rgb): void => {
    colors.setXYZ(i, r, gr, b);
  };
  if (part.gradient) {
    const { axis, from, to } = part.gradient;
    const { min, max } = bboxOf(g);
    const span = max[axis] - min[axis];
    const a = new Color(from);
    const b = new Color(to);
    const mix = new Color();
    for (let i = 0; i < pos.count; i += 1) {
      const value = axis === "x" ? pos.getX(i) : axis === "y" ? pos.getY(i) : pos.getZ(i);
      const t = span > 0 ? (value - min[axis]) / span : 0;
      mix.copy(a).lerp(b, t);
      set(i, [mix.r, mix.g, mix.b]);
    }
    return;
  }
  for (let i = 0; i < pos.count; i += 1) set(i, base);
  if (capGroups && part.capColor !== undefined) {
    const cap = linearRgb(part.capColor);
    for (const group of g.groups) {
      if (group.materialIndex !== 1 && group.materialIndex !== 2) continue;
      for (let i = group.start; i < group.start + group.count; i += 1) set(i, cap);
    }
  }
  colors.needsUpdate = true;
}

function matrixOf(part: Pick<PartSpec, "position" | "rotation" | "scale">): Matrix4 {
  const [px, py, pz] = part.position ?? [0, 0, 0];
  const [rx, ry, rz] = part.rotation ?? [0, 0, 0];
  const s = part.scale ?? 1;
  const [sx, sy, sz] = typeof s === "number" ? [s, s, s] : s;
  return new Matrix4().compose(
    new Vector3(px, py, pz),
    new Quaternion().setFromEuler(new Euler(rx, ry, rz, "XYZ")),
    new Vector3(sx, sy, sz),
  );
}

export function transformed(
  g: BufferGeometry,
  part: Pick<PartSpec, "position" | "rotation" | "scale">,
): BufferGeometry {
  const out = g.clone();
  out.applyMatrix4(matrixOf(part));
  return out;
}

/** One merged, normalised, coloured geometry. */
export function bakeParts(parts: readonly PartSpec[]): BufferGeometry {
  if (parts.length === 0) throw new Error("bakeParts: no parts to merge");
  const list = parts.map((part) => {
    const isCapped = part.shape.kind === "cylinder" && part.capColor !== undefined;
    const g = normalizeGeometry(rawShape(part.shape), isCapped);
    applyColors(g, part, isCapped);
    const placed = transformed(g, part);
    g.dispose();
    return placed;
  });
  const merged = mergeGeometries(list, false);
  if (!merged) {
    let bad = list.length - 1;
    for (let i = 1; i < list.length; i += 1) {
      if (mergeGeometries(list.slice(0, i + 1), false) === null) {
        bad = i;
        break;
      }
    }
    for (const g of list) g.dispose();
    throw new Error(`bakeParts: part ${bad} cannot be merged with the parts before it`);
  }
  for (const g of list) g.dispose();
  return merged;
}

/** Returns a new geometry; fn receives the vertex's rgb, position and index. */
export function recolor(
  g: BufferGeometry,
  fn: (rgb: Rgb, p: Vec3, i: number) => Rgb,
): BufferGeometry {
  const out = normalizeGeometry(g);
  const pos = out.getAttribute("position");
  const colors = out.getAttribute("color");
  for (let i = 0; i < pos.count; i += 1) {
    const [r, gr, b] = fn(
      [colors.getX(i), colors.getY(i), colors.getZ(i)],
      [pos.getX(i), pos.getY(i), pos.getZ(i)],
      i,
    );
    colors.setXYZ(i, r, gr, b);
  }
  colors.needsUpdate = true;
  return out;
}

/** Returns a new geometry with moved vertices and recomputed normals. */
export function deform(g: BufferGeometry, fn: (p: Vec3, i: number) => Vec3): BufferGeometry {
  const out = normalizeGeometry(g);
  const pos = out.getAttribute("position");
  for (let i = 0; i < pos.count; i += 1) {
    const [x, y, z] = fn([pos.getX(i), pos.getY(i), pos.getZ(i)], i);
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  computeSmoothNormals(out);
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/** A stable pseudo-random number in [0, 1) for a position and a seed (the same place always gets the same value). */
function hashAt(x: number, y: number, z: number, seed: number): number {
  const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 19.19) * 43758.5453;
  return v - Math.floor(v);
}

/** How far a charred piece shrinks sideways, and how far its outline is pushed in and out (a share of its radius). */
const CHAR_SHRINK = 0.88;
const CHAR_LUMP = 0.1;
/** Shares of vertices that read as grey ash (flaked, cracked crust) and as hot orange specks. */
const ASH_SHARE = 0.04;

/**
 * A shrunken, blackened copy: scaled (0.88, 0.8, 0.88) about the bottom centre with a lumpy outline (the sides pushed
 * in and out by up to 10% of their radius, the same push at the same place so the surface stays closed), with grey
 * ash flakes and hot orange ember specks. The top and bottom stay where the squash puts them.
 */
export function charredCopy(g: BufferGeometry, seed: number): BufferGeometry {
  const { min, max } = bboxOf(g);
  const cx = (min.x + max.x) / 2;
  const cz = (min.z + max.z) / 2;
  const squashed = deform(g, ([x, y, z]) => {
    const lump = 1 + CHAR_LUMP * (hashAt(x, y, z, seed) * 2 - 1);
    return [
      cx + (x - cx) * CHAR_SHRINK * lump,
      min.y + (y - min.y) * 0.8,
      cz + (z - cz) * CHAR_SHRINK * lump,
    ];
  });
  // The lumps move the outline's centre a little: put it back, so the copy sits where the original did.
  squashed.computeBoundingBox();
  const lumped = squashed.boundingBox;
  if (lumped !== null) {
    squashed.translate(
      cx - (lumped.min.x + lumped.max.x) / 2,
      0,
      cz - (lumped.min.z + lumped.max.z) / 2,
    );
    squashed.computeBoundingBox();
    squashed.computeBoundingSphere();
  }
  const char = linearRgb(PALETTE.charred);
  const ember = linearRgb(PALETTE.emberHot);
  const ash = linearRgb(PALETTE.ash);
  return recolor(squashed, ([r, gr, b], _p, i) => {
    // A golden-ratio sequence over the vertex index: the shares are exact however few vertices there are.
    const roll = (i * 0.6180339887 + seed * 0.37) % 1;
    if (roll < EMBER_SHARE) return ember;
    if (roll < EMBER_SHARE + ASH_SHARE) return ash;
    return [
      char[0] + (r - char[0]) * CHAR_TINT,
      char[1] + (gr - char[1]) * CHAR_TINT,
      char[2] + (b - char[2]) * CHAR_TINT,
    ];
  });
}

function geometryTriangles(g: BufferGeometry): number {
  return (g.index ? g.index.count : g.getAttribute("position").count) / 3;
}

function eachMesh(root: Object3D, skip: (o: Object3D) => boolean, visit: (m: Mesh) => void): void {
  const walk = (o: Object3D): void => {
    if (skip(o)) return;
    if (o instanceof Mesh) visit(o);
    for (const child of o.children) walk(child);
  };
  walk(root);
}

/** Visible triangles; every instance of an InstancedMesh counts. */
export function triangleCount(target: BufferGeometry | Object3D): number {
  if (target instanceof BufferGeometry) return geometryTriangles(target);
  let total = 0;
  eachMesh(
    target,
    (o) => !o.visible,
    (m) => {
      total += geometryTriangles(m.geometry) * (m instanceof InstancedMesh ? m.count : 1);
    },
  );
  return total;
}

function isExcluded(o: Object3D): boolean {
  if (o.name === "smoke-wisp") return true;
  return isDynamic(o);
}

/** Area-weighted mean linear Rec.709 luminance of vertex colours. */
export function meanLuminance(target: BufferGeometry | Object3D): number {
  let weighted = 0;
  let area = 0;
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const accumulate = (g: BufferGeometry, matrix: Matrix4 | null): void => {
    const pos = g.getAttribute("position");
    const colors = g.getAttribute("color");
    const index = g.index;
    const triangles = geometryTriangles(g);
    const at = (t: number, k: number): number => (index ? index.getX(t * 3 + k) : t * 3 + k);
    const lum = (i: number): number =>
      colors ? luminance(colors.getX(i), colors.getY(i), colors.getZ(i)) : 1;
    for (let t = 0; t < triangles; t += 1) {
      const ia = at(t, 0);
      const ib = at(t, 1);
      const ic = at(t, 2);
      a.fromBufferAttribute(pos, ia);
      b.fromBufferAttribute(pos, ib);
      c.fromBufferAttribute(pos, ic);
      if (matrix) {
        a.applyMatrix4(matrix);
        b.applyMatrix4(matrix);
        c.applyMatrix4(matrix);
      }
      const triArea = c.clone().sub(a).cross(b.clone().sub(a)).length() / 2;
      weighted += triArea * ((lum(ia) + lum(ib) + lum(ic)) / 3);
      area += triArea;
    }
  };
  if (target instanceof BufferGeometry) {
    accumulate(target, null);
  } else {
    target.updateWorldMatrix(true, true);
    eachMesh(target, isExcluded, (m) => accumulate(m.geometry, m.matrixWorld));
  }
  return area > 0 ? weighted / area : 0;
}

export function createGeometryCache(): GeometryCache {
  const entries = new Map<string, BufferGeometry>();
  let created = 0;
  let disposed = 0;
  let isDisposed = false;
  return {
    get(id, build) {
      if (isDisposed) throw new Error(`GeometryCache: get("${id}") after dispose()`);
      const hit = entries.get(id);
      if (hit) return hit;
      const g = normalizeGeometry(build());
      g.computeBoundingBox();
      g.computeBoundingSphere();
      entries.set(id, g);
      created += 1;
      return g;
    },
    peek: (id) => entries.get(id),
    stats(): GeometryStats {
      let triangles = 0;
      for (const g of entries.values()) triangles += geometryTriangles(g);
      return { entries: entries.size, created, disposed, triangles };
    },
    dispose() {
      isDisposed = true;
      for (const g of entries.values()) {
        g.dispose();
        disposed += 1;
      }
      entries.clear();
    },
  };
}
