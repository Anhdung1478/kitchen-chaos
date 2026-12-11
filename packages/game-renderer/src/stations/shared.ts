import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  SRGBColorSpace,
  Vector2,
  type Material,
  type Object3D,
} from "three";
import { bakeParts, type PartSpec } from "../geometry.js";
import type { RendererKit } from "../kit.js";
import { setModelMeta, type ModelAnchors } from "../meta.js";
import type { ModelContext } from "../registry.js";
import type { ColorValue, Vec3 } from "../types.js";

/** sRGB lightness moved `amount` of the way to white. */
export function lighten(hex: ColorValue, amount: number): ColorValue {
  const hsl = { h: 0, s: 0, l: 0 };
  const c = new Color(hex);
  c.getHSL(hsl, SRGBColorSpace);
  return c.setHSL(hsl.h, hsl.s, hsl.l + (1 - hsl.l) * amount, SRGBColorSpace).getHex();
}

/** sRGB lightness scaled down by `amount` (0.25 = 25% darker). */
export function darken(hex: ColorValue, amount: number): ColorValue {
  const hsl = { h: 0, s: 0, l: 0 };
  const c = new Color(hex);
  c.getHSL(hsl, SRGBColorSpace);
  return c.setHSL(hsl.h, hsl.s, hsl.l * (1 - amount), SRGBColorSpace).getHex();
}

/** `a` blended `t` of the way to `b`, in sRGB. */
export function mix(a: ColorValue, b: ColorValue, t: number): ColorValue {
  return new Color(a).lerp(new Color(b), t).getHex();
}

export type Face = "px" | "nx" | "py" | "ny" | "pz" | "nz";

/** [normal, u, v] per face with u x v = normal, so the quad (-u-v, u-v, u+v, -u+v) winds counter-clockwise from outside. */
const FACES: Record<Face, readonly [Vec3, Vec3, Vec3]> = {
  px: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  nx: [
    [-1, 0, 0],
    [0, 0, 1],
    [0, 1, 0],
  ],
  py: [
    [0, 1, 0],
    [0, 0, 1],
    [1, 0, 0],
  ],
  ny: [
    [0, -1, 0],
    [1, 0, 0],
    [0, 0, 1],
  ],
  pz: [
    [0, 0, 1],
    [1, 0, 0],
    [0, 1, 0],
  ],
  nz: [
    [0, 0, -1],
    [0, 1, 0],
    [1, 0, 0],
  ],
};

/**
 * An axis-aligned box from `min` to `max` with only the listed faces: two triangles each, flat normals, wound
 * counter-clockwise seen from outside. Faces that are always covered (a bottom on the floor, a top under a slab) are
 * left out by not listing them.
 */
export function boxFaces(min: Vec3, max: Vec3, faces: readonly Face[]): BufferGeometry {
  const centre = [0, 1, 2].map((i) => ((min[i] as number) + (max[i] as number)) / 2);
  const half = [0, 1, 2].map((i) => ((max[i] as number) - (min[i] as number)) / 2);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (const face of faces) {
    const [n, u, v] = FACES[face];
    const at = (su: number, sv: number): number[] =>
      [0, 1, 2].map(
        (i) =>
          (centre[i] as number) +
          (n[i] as number) * (half[i] as number) +
          su * (u[i] as number) * (half[i] as number) +
          sv * (v[i] as number) * (half[i] as number),
      );
    const corners = [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)];
    const cornerUv = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ];
    for (const k of [0, 1, 2, 0, 2, 3]) {
      positions.push(...(corners[k] as number[]));
      normals.push(...n);
      uvs.push(...(cornerUv[k] as number[]));
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(positions, 3));
  g.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  g.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  return g;
}

/** The same non-indexed triangles seen from the other side: each triangle's winding reversed, normals negated. */
export function turnInside(g: BufferGeometry): BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g.clone();
  for (const name of Object.keys(out.attributes)) {
    const attribute = out.getAttribute(name);
    const size = attribute.itemSize;
    const array = attribute.array;
    for (let t = 0; t < attribute.count; t += 3) {
      for (let k = 0; k < size; k += 1) {
        const b = (t + 1) * size + k;
        const c = (t + 2) * size + k;
        const swap = array[b] as number;
        array[b] = array[c] as number;
        array[c] = swap;
      }
    }
  }
  const normals = out.getAttribute("normal");
  for (let i = 0; i < normals.array.length; i += 1)
    normals.array[i] = -(normals.array[i] as number);
  return out;
}

/** Points of a rounded rectangle centred on the origin, counter-clockwise, `steps` points per corner arc. */
export function roundedRect(
  width: number,
  height: number,
  radius: number,
  steps = 4,
): (readonly [number, number])[] {
  const hw = width / 2 - radius;
  const hh = height / 2 - radius;
  const corners: readonly (readonly [number, number, number])[] = [
    [hw, -hh, -Math.PI / 2],
    [hw, hh, 0],
    [-hw, hh, Math.PI / 2],
    [-hw, -hh, Math.PI],
  ];
  const out: (readonly [number, number])[] = [];
  for (const [cx, cy, start] of corners) {
    for (let i = 0; i <= steps; i += 1) {
      const a = start + (i / steps) * (Math.PI / 2);
      out.push([cx + radius * Math.cos(a), cy + radius * Math.sin(a)]);
    }
  }
  return out;
}

/** A 2D arc from angle a0 to a1 (radians) about (cx, cy), `steps` segments, both ends included. */
export function arc(
  cx: number,
  cy: number,
  r: number,
  a0: number,
  a1: number,
  steps: number,
): (readonly [number, number])[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / steps;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
  });
}

/** Signed area of a polygon (positive when counter-clockwise). */
export function signedArea(points: readonly (readonly [number, number])[]): number {
  let area = 0;
  points.forEach(([x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length] as readonly [number, number];
    area += x * ny - nx * y;
  });
  return area / 2;
}

export const toVectors = (points: readonly (readonly [number, number])[]): Vector2[] =>
  points.map(([x, y]) => new Vector2(x, y));

export type StationMaterial = "matte" | "satin" | "glossy" | "unlit" | "translucent" | "liquid";

/** One mesh of a model: every part baked into one cached geometry with one shared material. */
export interface Layer {
  /** Mesh name; also the last segment of the geometry id. */
  readonly name: string;
  readonly material: StationMaterial;
  readonly parts: () => readonly PartSpec[];
  /**
   * Default true. False marks the mesh `userData.noOutline`: surface details (decals, knobs, a board lying on the top)
   * would each grow a blob of outline over the station, so only the silhouette-making parts are outlined.
   */
  readonly outline?: boolean;
  /** Default true. */
  readonly castShadow?: boolean;
}

/** The mesh of one layer; the geometry id is `${id}|${layer.name}`, so every input that changes the parts must be in `id`. */
export function layerMesh(kit: RendererKit, id: string, layer: Layer): Mesh {
  const geometry = kit.geometries.get(`${id}|${layer.name}`, () => bakeParts(layer.parts()));
  const material: Material = kit.materials[layer.material];
  const mesh = new Mesh(geometry, material);
  mesh.name = layer.name;
  mesh.castShadow = layer.castShadow ?? true;
  mesh.receiveShadow = true;
  if (layer.outline === false) mesh.userData["noOutline"] = true;
  return mesh;
}

/** A Group holding the meshes of every non-empty layer, then the extra children, with the model metadata. */
export function modelRoot(
  ctx: ModelContext,
  id: string,
  layers: readonly Layer[],
  extras: readonly Object3D[],
  meta: { readonly anchors: ModelAnchors; readonly footprint: readonly [number, number] },
): Group {
  const root = new Group();
  root.name = ctx.key;
  for (const layer of layers) root.add(layerMesh(ctx.kit, id, layer));
  for (const extra of extras) root.add(extra);
  setModelMeta(root, {
    key: ctx.key,
    family: ctx.parsed.family,
    blockout: false,
    anchors: meta.anchors,
    footprint: meta.footprint,
  });
  return root;
}
