import { Euler, Group, Mesh, Quaternion, Vector3, type BufferGeometry, type Object3D } from "three";
import { bakeParts, charredCopy, linearRgb, recolor, type PartSpec } from "../geometry";
import { INGREDIENT_IDS, INGREDIENT_LOOKS, type IngredientId, type IngredientLook } from "../keys";
import { setModelMeta, type ContentLayer } from "../meta";
import { createSmokeWisp } from "../props/smoke-wisp";
import type { ModelContext, ModelRegistry } from "../registry";
import { DEFAULT_ANCHORS, PIECE_LAYOUTS } from "../style/proportions";
import type { ColorValue } from "../types";

export interface LookBuild {
  parts: readonly PartSpec[];
  material: "matte" | "glossy" | "liquid";
  layer: ContentLayer;
  pieces: number;
}

function ground(geometry: BufferGeometry): BufferGeometry {
  geometry.computeBoundingBox();
  const min = geometry.boundingBox?.min.y ?? 0;
  geometry.translate(0, -min, 0);
  return geometry;
}

/**
 * Caches the geometry under "ingredient:<id>:<look>", grounds it (min y = 0), makes one Mesh with the named shared
 * material, sets the meta (family, layer, pieces, footprint [0.25, 0.25]) and castShadow.
 *
 * The geometry cache's key is the id alone. Every parameter that changes the geometry must be part of the id string
 * passed to `geometries.get`; here the id is the ingredient and the look, so a look must not vary by theme or other input.
 * Copy this pattern in the other family helpers.
 */
export function ingredientModel(
  ctx: ModelContext,
  id: IngredientId,
  look: IngredientLook,
  build: () => LookBuild,
): Object3D {
  const spec = build();
  const geometry = ctx.kit.geometries.get(`ingredient:${id}:${look}`, () =>
    ground(bakeParts(spec.parts)),
  );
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

/** The name of the bowl or pot that food of a pot stands in as long as nothing else holds it. */
export const OWN_VESSEL = "own-vessel";

/**
 * Rice, broth and sauce are never on their own in a kitchen: they go from the pot to a plate or bowl, and bare they are
 * three discs. So their models come in a small vessel of their own, which `arrangeContents` takes away.
 */
export function inVessel(food: Object3D, ctx: ModelContext, vessel: BufferGeometry): Object3D {
  const mesh = new Mesh(vessel, ctx.kit.materials.glossy);
  mesh.name = OWN_VESSEL;
  mesh.castShadow = true;
  food.add(mesh);
  return food;
}

/** The charred copy with each part of a colour in `cues` painted in its scorched colour instead of black. */
function charred(
  source: BufferGeometry,
  seed: number,
  cues: readonly (readonly [part: ColorValue, scorched: ColorValue])[],
): BufferGeometry {
  const black = charredCopy(source, seed);
  if (cues.length === 0) return black;
  // The copy keeps the order of the vertices, so the source still tells which part each one belongs to.
  const fresh = source.getAttribute("color");
  const paints = cues.map(([part, scorched]) => [linearRgb(part), linearRgb(scorched)] as const);
  const painted = recolor(black, (rgb, _p, i) => {
    const own = [fresh.getX(i), fresh.getY(i), fresh.getZ(i)];
    const cue = paints.find(([part]) => part.every((v, k) => Math.abs(v - (own[k] ?? 0)) < 1e-3));
    return cue ? [...cue[1]] : rgb;
  });
  painted.computeBoundingBox();
  black.dispose();
  return painted;
}

/**
 * charredCopy of the source geometry (seed = index of the id in INGREDIENT_IDS) with matte, plus a smoke wisp at the
 * top centre. `cues` are the parts that still tell what it was (a tuft, a bone): each part's colour and what is left of it.
 * Pieces and layer come from the source. The geometry id is "ingredient:<id>:burnt".
 */
export function burntModel(
  ctx: ModelContext,
  id: IngredientId,
  source: () => LookBuild,
  cues: readonly (readonly [part: ColorValue, scorched: ColorValue])[] = [],
): Object3D {
  const spec = source();
  const geometry = ctx.kit.geometries.get(`ingredient:${id}:burnt`, () =>
    charred(ground(bakeParts(spec.parts)), INGREDIENT_IDS.indexOf(id), cues),
  );
  const mesh = new Mesh(geometry, ctx.kit.materials.matte);
  mesh.castShadow = true;
  const box = geometry.boundingBox;
  const wisp = createSmokeWisp(ctx.kit.materials, ctx.kit.geometries);
  wisp.position.set(
    box ? (box.min.x + box.max.x) / 2 : 0,
    box?.max.y ?? 0,
    box ? (box.min.z + box.max.z) / 2 : 0,
  );
  const group = new Group();
  group.add(mesh, wisp);
  setModelMeta(group, {
    key: ctx.key,
    family: "ingredient",
    blockout: false,
    anchors: DEFAULT_ANCHORS.ingredient,
    footprint: [0.25, 0.25],
    layer: spec.layer,
    pieces: spec.pieces,
  });
  return group;
}

const Y_AXIS = new Vector3(0, 1, 0);

/** Places copies of a piece on a PIECE_LAYOUTS layout (yaw from the layout, y offset from its 4th element when present). */
export function pieces(
  layout: keyof typeof PIECE_LAYOUTS,
  piece: (i: number) => readonly PartSpec[],
): PartSpec[] {
  return PIECE_LAYOUTS[layout].flatMap(([x, z, yawDeg, y], i) => {
    const yaw = new Quaternion().setFromAxisAngle(Y_AXIS, (yawDeg * Math.PI) / 180);
    return piece(i).map((part) => {
      const position = new Vector3(...(part.position ?? [0, 0, 0])).applyQuaternion(yaw);
      const [rx, ry, rz] = part.rotation ?? [0, 0, 0];
      const rotation = new Euler().setFromQuaternion(
        yaw.clone().multiply(new Quaternion().setFromEuler(new Euler(rx, ry, rz, "XYZ"))),
        "XYZ",
      );
      return {
        ...part,
        position: [position.x + x, position.y + (y ?? 0), position.z + z],
        rotation: [rotation.x, rotation.y, rotation.z],
      } satisfies PartSpec;
    });
  });
}

/** Registers "ingredient:<id>:<look>" for every given look (mode "template", replace true); throws if a look is not in INGREDIENT_LOOKS[id]. */
export function registerIngredient(
  registry: ModelRegistry,
  id: IngredientId,
  looks: Partial<Record<IngredientLook, (ctx: ModelContext) => Object3D>>,
): void {
  const entries = Object.entries(looks) as [IngredientLook, (ctx: ModelContext) => Object3D][];
  for (const [look] of entries) {
    if (!INGREDIENT_LOOKS[id].includes(look)) throw new Error(`${id} has no look "${look}"`);
  }
  for (const [look, factory] of entries) {
    if (typeof factory !== "function")
      throw new Error(`${id}: the factory for look "${look}" is not a function`);
  }
  for (const [look, factory] of entries) {
    registry.register(`ingredient:${id}:${look}`, factory, { replace: true, mode: "template" });
  }
}
