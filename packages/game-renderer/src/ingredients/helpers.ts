import {
  BufferGeometry,
  Euler,
  Float32BufferAttribute,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
  type Object3D,
} from "three";
import { bakeParts, deform, linearRgb, recolor, type PartSpec } from "../geometry";
import type { IngredientId, IngredientLook } from "../keys";
import { setModelMeta } from "../meta";
import type { ModelContext } from "../registry";
import { DEFAULT_ANCHORS } from "../style/proportions";
import type { ColorValue, Vec3 } from "../types";
import type { LookBuild } from "./common";

/** Family-neutral helpers for building ingredient models, next to `common.ts` (which stays as it is). */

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

/** XYZ Euler angles for a part lying on a slope with this normal, its own +y away from the slope, turned about it (radians). */
export function lyingOn(normal: Vec3, turn: number): Vec3 {
  const up = new Vector3(...normal).normalize();
  const along = new Vector3(Math.cos(turn), 0, Math.sin(turn));
  along.sub(up.clone().multiplyScalar(along.dot(up)));
  return rotationFromAxes([along.x, along.y, along.z], [up.x, up.y, up.z]);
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

/**
 * Contract: shifts x and z only (never y) so that the middle of their bounding box is on the origin (the footprint is
 * symmetric). It bakes the parts once to measure them, so call it once per look, at the end of a build.
 */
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
 * alone. Contract: vertices are matched by colour equality (1e-3 in linear rgb), so it fails (recolours the other part
 * too) if two parts of the model share the base colour. `shade` gets the vertex position (before the model is grounded) and returns a linear rgb colour.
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

/**
 * A smooth sheet through a grid of points. Its outside is the side from which the rows follow each other to the right
 * and each row runs upwards.
 */
export function sheet(rows: readonly (readonly Vec3[])[]): BufferGeometry {
  const points: number[] = [];
  const add = (...corners: readonly (Vec3 | undefined)[]): void => {
    for (const corner of corners) if (corner !== undefined) points.push(...corner);
  };
  for (const [i, row] of rows.slice(1).entries()) {
    const before = rows[i] ?? [];
    for (let k = 1; k < row.length; k += 1) {
      add(before[k - 1], row[k - 1], row[k]);
      add(before[k - 1], row[k], before[k]);
    }
  }
  const flat = new BufferGeometry();
  flat.setAttribute("position", new Float32BufferAttribute(points, 3));
  const smooth = deform(flat, (p) => p);
  flat.dispose();
  return smooth;
}

/** `count` + 1 evenly spaced numbers from one value to another. */
export const spread = (count: number, from: number, to: number): number[] =>
  Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count);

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
