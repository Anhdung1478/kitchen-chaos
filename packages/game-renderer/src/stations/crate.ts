import {
  BufferAttribute,
  BufferGeometry,
  Euler,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { bakeParts, normalizeGeometry, type PartSpec } from "../geometry.js";
import type { IngredientId } from "../keys.js";
import type { ModelAnchors } from "../meta.js";
import type { ModelContext } from "../registry.js";
import { INGREDIENT_COLOR_HEX, PALETTE, THEMES } from "../style/palette.js";
import { boxFaces, darken, modelRoot } from "./shared.js";

export const CRATE_ANCHORS = {
  top: [0, 0.64, 0],
  ring: [0, 1.15, 0],
} as const satisfies ModelAnchors;

export const CRATE = {
  plank: { size: [0.94, 0.16, 0.06], rows: [0.08, 0.3] },
  post: { size: [0.08, 0.66, 0.08], at: 0.43 },
  floor: { size: [0.86, 0.08, 0.86] },
  heap: { radius: 0.34, squash: 0.35, top: 0.5 },
  /** Under the heap, from plank to plank: its height, half its side, and half the side of the cream inside the hem. */
  cloth: { y: 0.42, half: 0.41, cream: 0.385 },
  /** The three ingredients on the heap. */
  pile: { scale: 0.6, radius: 0.15, tilt: (15 * Math.PI) / 180, maxTop: 0.69 },
  label: { size: [0.5, 0.16, 0.02], y: 0.38 },
  defaultIngredient: "carrot" as IngredientId,
} as const;
export const CRATE_FOOTPRINT = [0.47, 0.48] as const;

/**
 * Planks are plain boxes with only the faces that can be seen (outside, inside, top): their ends hide in the posts
 * and their undersides are never seen from above. The floor shows only its top.
 */
function woodParts(theme: ModelContext["variant"]["theme"]): PartSpec[] {
  const wood = THEMES[theme].crateWood;
  const { plank, post, floor } = CRATE;
  const [length, height, thickness] = plank.size;
  const wall = length / 2 - thickness / 2;
  const planks = plank.rows.flatMap((bottom) =>
    [0, 1, 2, 3].map((side): PartSpec => ({
      shape: {
        kind: "geometry",
        geometry: boxFaces(
          [-length / 2, bottom, wall - thickness / 2],
          [length / 2, bottom + height, wall + thickness / 2],
          ["py", "pz", "nz"],
        ),
      },
      color: wood,
      rotation: [0, (side * Math.PI) / 2, 0],
    })),
  );
  const posts = [-1, 1].flatMap((sx) =>
    [-1, 1].map((sz): PartSpec => ({
      shape: { kind: "roundedBox", size: post.size, radius: 0.02, segments: 1 },
      color: darken(wood, 0.25),
      position: [sx * post.at, post.size[1] / 2, sz * post.at],
    })),
  );
  const f = floor.size[0] / 2;
  return [
    ...planks,
    ...posts,
    {
      shape: { kind: "geometry", geometry: boxFaces([-f, 0, -f], [f, floor.size[1], f], ["py"]) },
      color: wood,
    },
  ];
}

/** The cream label on the front planks (a decal: it goes with the pile, which is not outlined). */
function labelPart(): PartSpec {
  const { plank, label } = CRATE;
  const front = plank.size[0] / 2;
  const [w, h, d] = label.size;
  return {
    shape: {
      kind: "geometry",
      geometry: boxFaces(
        [-w / 2, label.y - h / 2, front - d / 2],
        [w / 2, label.y + h / 2, front + d / 2],
        ["px", "nx", "py", "ny", "pz"],
      ),
    },
    color: PALETTE.cream,
  };
}

/** The heap: the upper part of a squashed sphere in the ingredient's colour, darkened. */
function heapPart(ingredient: IngredientId): PartSpec {
  const { radius, squash, top } = CRATE.heap;
  return {
    shape: {
      kind: "sphere",
      radius,
      widthSegments: 16,
      heightSegments: 6,
      thetaLength: Math.PI * 0.42,
    },
    color: darken(INGREDIENT_COLOR_HEX[ingredient], 0.3),
    scale: [1, squash, 1],
    position: [0, top - radius * squash, 0],
  };
}

/** The cloth the heap lies on, cream with a red hem: every heap has light round it, whatever the floor. */
function clothParts(): PartSpec[] {
  const { y, half, cream } = CRATE.cloth;
  const sheet = (h: number, top: number, color: number): PartSpec => ({
    shape: { kind: "geometry", geometry: boxFaces([-h, 0, -h], [h, top, h], ["py"]) },
    color,
  });
  return [sheet(half, y - 0.004, PALETTE.red), sheet(cream, y, PALETTE.cream)];
}

/** Height of the heap's surface at distance r from the middle. */
function heapHeight(r: number): number {
  const { radius, squash, top } = CRATE.heap;
  const k = Math.min(r / radius, 1);
  return top - radius * squash + radius * squash * Math.sqrt(1 - k * k);
}

/**
 * The game camera looks down at 55 degrees, so whatever the station's facing, a face whose normal points more than
 * 35 degrees below the horizon is never seen; nor is one buried in the heap. Dropping both keeps three of even the
 * richest ingredient inside the station budget.
 */
const NEVER_SEEN_BELOW = -Math.sin((35 * Math.PI) / 180);

function withoutHiddenFaces(g: BufferGeometry): BufferGeometry {
  const pos = g.getAttribute("position");
  const keep: number[] = [];
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const n = new Vector3();
  const buried = (p: Vector3): boolean => p.y < heapHeight(Math.hypot(p.x, p.z)) - 0.004;
  for (let t = 0; t < pos.count / 3; t += 1) {
    a.fromBufferAttribute(pos, 3 * t);
    b.fromBufferAttribute(pos, 3 * t + 1);
    c.fromBufferAttribute(pos, 3 * t + 2);
    n.subVectors(c, b).cross(new Vector3().subVectors(a, b));
    const length = n.length();
    if (length > 0 && n.y / length < NEVER_SEEN_BELOW) continue;
    if (buried(a) && buried(b) && buried(c)) continue;
    keep.push(t);
  }
  const out = new BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const source = g.getAttribute(name);
    const size = source.itemSize;
    const array = new Float32Array(keep.length * 3 * size);
    keep.forEach((t, k) => {
      for (let i = 0; i < 3 * size; i += 1)
        array[k * 3 * size + i] = source.array[t * 3 * size + i] as number;
    });
    out.setAttribute(name, new BufferAttribute(array, size));
  }
  return out;
}

/**
 * The three raw ingredient models baked into the crate's meshes, grouped by material: each is scaled 0.6, turned 0,
 * 120 and 240 degrees about the middle, tilted 15 degrees outwards and set into the heap, kept under maxTop.
 */
function pileByMaterial(
  ctx: ModelContext,
  ingredient: IngredientId,
): Map<Material, BufferGeometry[]> {
  const { scale, radius, tilt, maxTop } = CRATE.pile;
  const out = new Map<Material, BufferGeometry[]>();
  for (let i = 0; i < 3; i += 1) {
    const model = ctx.kit.registry.createSync(`ingredient:${ingredient}:raw`);
    model.updateMatrixWorld(true);
    const yaw = (i * 2 * Math.PI) / 3;
    const placed: { geometry: BufferGeometry; material: Material }[] = [];
    model.traverse((o) => {
      if (!(o instanceof Mesh) || !o.visible || o.name === "smoke-wisp") return;
      if (Array.isArray(o.material)) return;
      const g = normalizeGeometry(o.geometry);
      g.applyMatrix4(o.matrixWorld);
      placed.push({ geometry: g, material: o.material as Material });
    });
    const turn = new Matrix4().compose(
      new Vector3(),
      new Quaternion().setFromEuler(new Euler(0, yaw, 0)),
      new Vector3(1, 1, 1),
    );
    const lean = new Matrix4().compose(
      new Vector3(),
      new Quaternion().setFromEuler(new Euler(tilt, 0, 0)),
      new Vector3(scale, scale, scale),
    );
    let top = -Infinity;
    for (const { geometry } of placed) {
      geometry.applyMatrix4(lean);
      geometry.computeBoundingBox();
      top = Math.max(top, geometry.boundingBox?.max.y ?? 0);
    }
    // Set into the heap a little, never above maxTop.
    const base = Math.min(heapHeight(radius) - 0.03, maxTop - top);
    const shift = new Matrix4().makeTranslation(0, base, radius).premultiply(turn);
    for (const { geometry, material } of placed) {
      geometry.applyMatrix4(shift);
      const list = out.get(material) ?? [];
      list.push(withoutHiddenFaces(geometry));
      geometry.dispose();
      out.set(material, list);
    }
  }
  return out;
}

/** The materials the raw ingredient model draws with, in a fixed order. */
function pileMaterials(ctx: ModelContext, ingredient: IngredientId): Material[] {
  const found: Material[] = [];
  ctx.kit.registry.createSync(`ingredient:${ingredient}:raw`).traverse((o) => {
    if (!(o instanceof Mesh) || !o.visible || o.name === "smoke-wisp" || Array.isArray(o.material))
      return;
    const material = o.material as Material;
    if (!found.includes(material)) found.push(material);
  });
  return found;
}

/**
 * An open wooden crate with tall dark corner posts, lined with a cloth, a heap in the ingredient's colour and three of
 * the raw ingredient on top. The ingredient is the variant's, carrot by default. The cloth, the heap and the pile are
 * baked into one mesh per material (not outlined: they sit inside the crate's outline), shared by every theme.
 */
export function createCrate(ctx: ModelContext): Object3D {
  const theme = ctx.variant.theme;
  const ingredient = ctx.variant.ingredient ?? CRATE.defaultIngredient;
  const { kit } = ctx;
  const matte = kit.materials.matte;
  const materials = pileMaterials(ctx, ingredient);
  if (!materials.includes(matte)) materials.unshift(matte);
  const pileMeshes = materials.map((material) => {
    const geometry = kit.geometries.get(`station:crate-pile|${ingredient}|${material.name}`, () => {
      const all = pileByMaterial(ctx, ingredient);
      const mine = all.get(material) ?? [];
      for (const [other, list] of all) if (other !== material) for (const g of list) g.dispose();
      const parts =
        material === matte
          ? [bakeParts([...clothParts(), heapPart(ingredient), labelPart()]), ...mine]
          : mine;
      const merged = mergeGeometries(parts, false);
      for (const g of parts) g.dispose();
      if (!merged) throw new Error(`crate: the ${ingredient} pile cannot be merged`);
      return merged;
    });
    const mesh = new Mesh(geometry, material);
    mesh.name = `pile-${material.name}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData["noOutline"] = true;
    return mesh;
  });
  return modelRoot(
    ctx,
    `station:crate|${theme}`,
    [{ name: "body", material: "matte", parts: () => woodParts(theme) }],
    pileMeshes,
    { anchors: CRATE_ANCHORS, footprint: CRATE_FOOTPRINT },
  );
}
