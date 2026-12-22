import { Group, Mesh, type BufferGeometry, type Object3D } from "three";
import { charredCopy } from "../geometry";
import { formatModelKey, type FilledBreadState } from "../keys";
import type { RendererKit } from "../kit";
import { setModelMeta } from "../meta";
import { createSmokeWisp } from "../props/smoke-wisp";
import type { ModelContext, ModelRegistry } from "../registry";
import { openBanhMi } from "./banh-mi";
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

function filledGeometry(kit: RendererKit, fillings: readonly DishComponentName[]): BufferGeometry {
  return centred(
    openBanhMi(kit, (component) => component === "bread" || fillings.includes(component)),
  );
}

/** The open banh mi of the dishes with exactly these fillings, without a plate; burnt, charred like any food. */
function createFilledBread(
  ctx: ModelContext,
  state: FilledBreadState,
  fillings: readonly DishComponentName[],
  seed: number,
): Object3D {
  const { geometries, materials } = ctx.kit;
  const geometry = geometries.get(ctx.key, () => {
    const fresh = filledGeometry(ctx.kit, fillings);
    if (state === "cooked") return fresh;
    const burnt = centred(charredCopy(fresh, seed));
    fresh.dispose();
    return burnt;
  });
  const food = new Mesh(geometry, state === "cooked" ? materials.glossy : materials.matte);
  food.name = "food";
  food.castShadow = true;
  food.receiveShadow = true;
  const group = new Group();
  group.add(food);
  if (state === "burnt") {
    const wisp = createSmokeWisp(materials, geometries);
    wisp.position.y = geometry.boundingBox?.max.y ?? 0;
    group.add(wisp);
  }
  setModelMeta(group, {
    key: ctx.key,
    family: "filled-bread",
    blockout: false,
    anchors: {},
    footprint: FOOTPRINT,
  });
  return group;
}

/** Registers every filled bread (mode "template"). As with the dishes, nothing is built until it is asked for. */
export function registerFilledBread(registry: ModelRegistry): void {
  for (const [seed, names] of BREAD_FILLINGS.entries()) {
    const fillings = names.map((name) => DISH_COMPONENTS[name].ingredient);
    for (const state of ["cooked", "burnt"] as const) {
      registry.register(
        formatModelKey({ family: "filled-bread", state, fillings }),
        (ctx) => createFilledBread(ctx, state, names, seed),
        { replace: true, mode: "template" },
      );
    }
  }
}
