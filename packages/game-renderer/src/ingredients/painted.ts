import { Group, Mesh, type BufferGeometry, type Object3D } from "three";
import { charredCopy } from "../geometry";
import { INGREDIENT_IDS, type IngredientId, type IngredientLook } from "../keys";
import type { RendererKit } from "../kit";
import { setModelMeta, type ContentLayer } from "../meta";
import { centred, relight, type Light } from "../paint";
import { createSmokeWisp } from "../props/smoke-wisp";
import type { ModelContext } from "../registry";
import { DEFAULT_ANCHORS } from "../style/proportions";

/** One look of a painted ingredient. */
export interface PaintedLook {
  /** The painted forms of the look, merged, before centring and the painter's light. A new geometry on every call. */
  readonly build: () => BufferGeometry;
  readonly material: "matte" | "glossy" | "liquid";
  /** How strong the baked light is; false for a look that brings its own shading. Default: the toolkit's default light. */
  readonly light?: Light | false;
  readonly layer: ContentLayer;
  readonly pieces: number;
}

/** The finished geometry of a look, cached under `key`: centred on x and z, lit, standing on y 0, with a bounding box. */
export function paintedGeometry(kit: RendererKit, key: string, look: PaintedLook): BufferGeometry {
  return kit.geometries.get(key, () => {
    const form = centred(look.build());
    const out = look.light === false ? form : relight(form, look.light);
    out.computeBoundingBox();
    out.translate(0, -(out.boundingBox?.min.y ?? 0), 0);
    return out;
  });
}

function setPaintedMeta(ctx: ModelContext, object: Object3D, look: PaintedLook): void {
  setModelMeta(object, {
    key: ctx.key,
    family: "ingredient",
    blockout: false,
    anchors: DEFAULT_ANCHORS.ingredient,
    footprint: [0.25, 0.25],
    layer: look.layer,
    pieces: look.pieces,
  });
}

/** Like `ingredientModel`: one mesh of `paintedGeometry` under "ingredient:<id>:<look>", shared material, castShadow, meta. */
export function paintedModel(
  ctx: ModelContext,
  id: IngredientId,
  look: IngredientLook,
  spec: PaintedLook,
): Object3D {
  const geometry = paintedGeometry(ctx.kit, `ingredient:${id}:${look}`, spec);
  const mesh = new Mesh(geometry, ctx.kit.materials[spec.material]);
  mesh.castShadow = true;
  setPaintedMeta(ctx, mesh, spec);
  return mesh;
}

/**
 * The burnt look of a painted ingredient: the charred copy (seed = index of the id in INGREDIENT_IDS) of the look it
 * is burnt from, matte, with a smoke wisp at the top centre, as `burntModel` does for today's models. Layer and pieces
 * come from the source. The geometry id is "ingredient:<id>:burnt"; the source geometry is the cached
 * "ingredient:<id>:<from>", built here if it is not there yet.
 */
export function burntPainted(
  ctx: ModelContext,
  id: IngredientId,
  from: IngredientLook,
  source: PaintedLook,
): Object3D {
  const geometry = ctx.kit.geometries.get(`ingredient:${id}:burnt`, () =>
    charredCopy(
      paintedGeometry(ctx.kit, `ingredient:${id}:${from}`, source),
      INGREDIENT_IDS.indexOf(id),
    ),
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
  setPaintedMeta(ctx, group, source);
  return group;
}
