import { Group, Mesh, type BufferGeometry, type Material, type Object3D } from "three";
import { bowlGeometry, lacquerBowlGeometry, plateGeometry } from "../cookware/containers";
import { setModelMeta } from "../meta";
import type { ModelContext, ModelRegistry } from "../registry";
import { FAMILY_BUILDERS, hasOf } from "./build";
import { DISH_FOOTPRINT } from "./shared";
import { DISH_FAMILIES, DISH_TABLE, type DishId } from "./table";

function part(name: string, geometry: BufferGeometry, material: Material): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** The container mesh (the shared geometry of the plate or bowl), the food mesh and, for soups, the family's broth mesh. */
function createDish(ctx: ModelContext, id: DishId): Object3D {
  const { kit } = ctx;
  const { materials, geometries } = kit;
  const { family } = DISH_TABLE[id];
  const { food, broth } = FAMILY_BUILDERS[family];
  const dish = new Group();
  // Pho in blue and white, ramen in dark lacquer: the bowl says which soup it is before the noodles do.
  const bowl = family === "ramen" ? lacquerBowlGeometry(kit) : bowlGeometry(kit, false);
  const container = DISH_FAMILIES[family].container === "plate" ? plateGeometry(kit, false) : bowl;
  dish.add(part("container", container, materials.glossy));
  if (broth) {
    const surface = geometries.get(`dish:${family}:broth`, () => broth(kit));
    dish.add(part("broth", surface, materials.liquid));
  }
  dish.add(
    part(
      "food",
      geometries.get(`dish:${id}:food`, () => food(kit, hasOf(id))),
      materials.glossy,
    ),
  );
  setModelMeta(dish, {
    key: ctx.key,
    family: "dish",
    blockout: false,
    anchors: {},
    footprint: DISH_FOOTPRINT,
  });
  return dish;
}

/**
 * Registers "dish:<id>" for every dish of the table (mode "template", replace true). Nothing is built here: a dish and
 * the ingredient geometry it uses are made when its key is first asked for, so a match pays for its own menu only.
 */
export function registerDishes(registry: ModelRegistry): void {
  for (const id of Object.keys(DISH_TABLE) as DishId[]) {
    registry.register(`dish:${id}`, (ctx) => createDish(ctx, id), {
      replace: true,
      mode: "template",
    });
  }
}
