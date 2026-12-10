import {
  BufferAttribute,
  Euler,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Object3D,
} from "three";
import { bakeParts, deform, linearRgb, recolor, type PartSpec } from "../../geometry";
import type { IngredientId, IngredientLook } from "../../keys";
import { setModelMeta } from "../../meta";
import type { ModelContext } from "../../registry";
import { DEFAULT_ANCHORS } from "../../style/proportions";
import type { ColorValue, Vec3 } from "../../types";
import type { LookBuild } from "../common";

/** Helpers that only the produce family needs; `ingredients/common.ts` stays as it is. */

/** XYZ Euler angles (radians) that turn a part's own +y axis towards `direction` (a capsule or tube lying along it). */
export function rotationTo(direction: Vec3): Vec3 {
  const q = new Quaternion().setFromUnitVectors(
    new Vector3(0, 1, 0),
    new Vector3(...direction).normalize(),
  );
  const e = new Euler().setFromQuaternion(q, "XYZ");
  return [e.x, e.y, e.z];
}

/** XYZ Euler angles for a part whose own x axis should point along `x` and own y axis towards `y` (made orthogonal). */
export function rotationFromAxes(x: Vec3, y: Vec3): Vec3 {
  const ax = new Vector3(...x).normalize();
  const ay = new Vector3(...y);
  ay.sub(ax.clone().multiplyScalar(ay.dot(ax))).normalize();
  const az = new Vector3().crossVectors(ax, ay);
  const e = new Euler().setFromRotationMatrix(new Matrix4().makeBasis(ax, ay, az), "XYZ");
  return [e.x, e.y, e.z];
}

/** Moves a group of parts as one rigid body: rotates it about the origin, then shifts it. */
export function placeGroup(
  parts: readonly PartSpec[],
  rotation: Vec3,
  position: Vec3 = [0, 0, 0],
): PartSpec[] {
  const turn = new Quaternion().setFromEuler(new Euler(...rotation, "XYZ"));
  return parts.map((part) => {
    const p = new Vector3(...(part.position ?? [0, 0, 0])).applyQuaternion(turn);
    const own = new Quaternion().setFromEuler(new Euler(...(part.rotation ?? [0, 0, 0]), "XYZ"));
    const e = new Euler().setFromQuaternion(turn.clone().multiply(own), "XYZ");
    return {
      ...part,
      position: [p.x + position[0], p.y + position[1], p.z + position[2]],
      rotation: [e.x, e.y, e.z],
    } satisfies PartSpec;
  });
}

/** Shifts the parts in x and z so that the middle of their bounding box is on the origin (the footprint is symmetric). */
export function centred(parts: readonly PartSpec[]): PartSpec[] {
  const geometry = bakeParts(parts);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  geometry.dispose();
  if (!box) return [...parts];
  const dx = -(box.min.x + box.max.x) / 2;
  const dz = -(box.min.z + box.max.z) / 2;
  return parts.map((part) => {
    const [x, y, z] = part.position ?? [0, 0, 0];
    return { ...part, position: [x + dx, y, z + dz] } satisfies PartSpec;
  });
}

/**
 * Recolours the vertices whose colour is `base` (the ones of one body part), leaving the other parts of a baked model
 * alone. `shade` gets the vertex position (before the model is grounded) and returns a linear rgb colour.
 */
export function recolorBody(
  geometry: BufferGeometry,
  base: ColorValue,
  shade: (p: Vec3) => readonly [number, number, number],
): BufferGeometry {
  const [br, bg, bb] = linearRgb(base);
  return recolor(geometry, (rgb, p) => {
    const same =
      Math.abs(rgb[0] - br) < 1e-3 && Math.abs(rgb[1] - bg) < 1e-3 && Math.abs(rgb[2] - bb) < 1e-3;
    if (!same) return rgb;
    const [r, g, b] = shade(p);
    return [r, g, b];
  });
}

/**
 * Like `ingredientModel` from common.ts, with one extra step: `shade` may recolour the baked geometry per vertex
 * (stripes, streaks, mottling), which a part's flat colour cannot do. The geometry id is "ingredient:<id>:<look>" as there.
 */
export function shadedModel(
  ctx: ModelContext,
  id: IngredientId,
  look: IngredientLook,
  build: () => LookBuild,
  shade: (baked: BufferGeometry) => BufferGeometry,
): Object3D {
  const spec = build();
  const geometry = ctx.kit.geometries.get(`ingredient:${id}:${look}`, () => {
    const out = shade(bakeParts(spec.parts));
    out.computeBoundingBox();
    out.translate(0, -(out.boundingBox?.min.y ?? 0), 0);
    return out;
  });
  const mesh = new Mesh(geometry, ctx.kit.materials[spec.material]);
  mesh.castShadow = true;
  setModelMeta(mesh, {
    key: ctx.key,
    family: "ingredient",
    blockout: false,
    anchors: DEFAULT_ANCHORS.ingredient,
    footprint: [0.25, 0.25],
    layer: spec.layer,
    pieces: spec.pieces,
  });
  return mesh;
}

/** A flat pointed-ellipse outline (a leaf), long axis along x, `half` points per side. */
export function leafOutline(length: number, width: number, half = 6): [number, number][] {
  const top: [number, number][] = [];
  const bottom: [number, number][] = [];
  for (let i = 0; i <= half; i += 1) {
    const t = i / half;
    const y = (width / 2) * Math.sin(Math.PI * t);
    top.push([-length / 2 + length * t, y]);
    bottom.push([-length / 2 + length * t, -y]);
  }
  return [...top, ...bottom.reverse().slice(1, -1)];
}

/**
 * Smooth normals for a non-indexed geometry: every vertex gets the area-weighted mean of the faces that share its
 * position and lie within 60 degrees of its own face (hard edges stay hard). In place; returns the geometry.
 *
 * Why this is here: `geometry.ts` `deform` and `charredCopy` recompute normals with a routine that pushes one reused
 * Vector3 for every face, so every vertex ends up with the normal of the last face (a flat, wrongly lit model).
 * Produce models that bend or char geometry call this afterwards. Delete it once `geometry.ts` is fixed.
 */
export function fixNormals(geometry: BufferGeometry): BufferGeometry {
  const pos = geometry.getAttribute("position");
  const faces = pos.count / 3;
  const normals: Vector3[] = [];
  const buckets = new Map<string, number[]>();
  const key = (i: number): string =>
    `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
  for (let f = 0; f < faces; f += 1) {
    const a = new Vector3().fromBufferAttribute(pos, f * 3);
    const b = new Vector3().fromBufferAttribute(pos, f * 3 + 1);
    const c = new Vector3().fromBufferAttribute(pos, f * 3 + 2);
    normals.push(c.sub(b).cross(a.sub(b)));
    for (let k = 0; k < 3; k += 1) {
      const id = key(f * 3 + k);
      const list = buckets.get(id);
      if (list) list.push(f);
      else buckets.set(id, [f]);
    }
  }
  const out = new Float32Array(pos.count * 3);
  const sum = new Vector3();
  for (let i = 0; i < pos.count; i += 1) {
    const own = normals[Math.floor(i / 3)]?.clone().normalize() ?? new Vector3(0, 1, 0);
    sum.set(0, 0, 0);
    for (const f of buckets.get(key(i)) ?? []) {
      const other = normals[f];
      if (other && other.clone().normalize().dot(own) > 0.5) sum.add(other);
    }
    if (sum.lengthSq() === 0) sum.copy(own);
    sum.normalize();
    out.set([sum.x, sum.y, sum.z], i * 3);
  }
  geometry.setAttribute("normal", new BufferAttribute(out, 3));
  return geometry;
}

/** `deform` from geometry.ts with the normals fixed (see `fixNormals`). */
export function bend(geometry: BufferGeometry, fn: Parameters<typeof deform>[1]): BufferGeometry {
  return fixNormals(deform(geometry, fn));
}

const FIXED = "kcNormalsFixed";

/**
 * Fixes, once, the normals of every mesh geometry in a model made by `burntModel` (which chars through
 * `charredCopy`). The geometry is the cached one, so every instance gets the fix.
 */
export function fixBurntNormals(model: Object3D): Object3D {
  model.traverse((child) => {
    if (child instanceof Mesh && child.name !== "smoke-wisp") {
      const data = child.geometry.userData as Record<string, unknown>;
      if (data[FIXED] !== true) {
        fixNormals(child.geometry);
        data[FIXED] = true;
      }
    }
  });
  return model;
}
