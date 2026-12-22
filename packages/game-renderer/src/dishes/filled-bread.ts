import { Group, Mesh, type BufferGeometry, type Material, type Object3D } from "three";
import { plateGeometry } from "../cookware/containers";
import { charredCopy } from "../geometry";
import { formatModelKey, type FilledBreadState } from "../keys";
import type { RendererKit } from "../kit";
import { setModelMeta } from "../meta";
import { createSmokeWisp } from "../props/smoke-wisp";
import type { ModelContext, ModelRegistry } from "../registry";
import { banhMiFood, openBanhMi } from "./banh-mi";
import type { Has } from "./build";
import { DISH_FOOTPRINT } from "./shared";
import { BREAD_FILLINGS, DISH_COMPONENTS, type DishComponentName } from "./table";

/** The loaf is as long as the bread it was; opened, it is deeper. */
const FOOTPRINT = [0.25, 0.2] as const;

/** Standing on the ground, in the middle, as an ingredient does: there is no plate under it. */
function centred(geometry: BufferGeometry): BufferGeometry {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (box !== null) {
    geometry.translate(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
    geometry.computeBoundingBox();
  }
  return geometry;
}

type BreadFamily = "filled-bread" | "plated-bread";

/** The sandwich on the ground, or where it lies on the plate of a finished banh mi. */
function sandwich(
  kit: RendererKit,
  family: BreadFamily,
  fillings: readonly DishComponentName[],
): BufferGeometry {
  const has: Has = (component) => component === "bread" || fillings.includes(component);
  return family === "plated-bread" ? banhMiFood(kit, has) : centred(openBanhMi(kit, has));
}

function shaded(name: string, geometry: BufferGeometry, material: Material): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * The open banh mi of the dishes with exactly these fillings, alone or on a plate; burnt, the food is charred like any
 * food.
 */
function createFilledBread(
  ctx: ModelContext,
  family: BreadFamily,
  state: FilledBreadState,
  fillings: readonly DishComponentName[],
  seed: number,
): Object3D {
  const { geometries, materials } = ctx.kit;
  const plated = family === "plated-bread";
  const geometry = geometries.get(ctx.key, () => {
    const fresh = sandwich(ctx.kit, family, fillings);
    if (state === "cooked") return fresh;
    const burnt = charredCopy(fresh, seed);
    fresh.dispose();
    return plated ? burnt : centred(burnt);
  });
  const group = new Group();
  if (plated) group.add(shaded("container", plateGeometry(ctx.kit, false), materials.glossy));
  group.add(shaded("food", geometry, state === "cooked" ? materials.glossy : materials.matte));
  if (state === "burnt") {
    const wisp = createSmokeWisp(materials, geometries);
    if (geometry.boundingBox === null) geometry.computeBoundingBox();
    wisp.position.y = geometry.boundingBox?.max.y ?? 0;
    group.add(wisp);
  }
  setModelMeta(group, {
    key: ctx.key,
    family,
    blockout: false,
    anchors: {},
    footprint: plated ? DISH_FOOTPRINT : FOOTPRINT,
  });
  return group;
}

/** Registers every filled bread, without a plate and on one (mode "template"). As with the dishes, nothing is built until it is asked for. */
export function registerFilledBread(registry: ModelRegistry): void {
  for (const [seed, names] of BREAD_FILLINGS.entries()) {
    const fillings = names.map((name) => DISH_COMPONENTS[name].ingredient);
    for (const family of ["filled-bread", "plated-bread"] as const) {
      for (const state of ["cooked", "burnt"] as const) {
        registry.register(
          formatModelKey({ family, state, fillings }),
          (ctx) => createFilledBread(ctx, family, state, names, seed),
          { replace: true, mode: "template" },
        );
      }
    }
  }
}
