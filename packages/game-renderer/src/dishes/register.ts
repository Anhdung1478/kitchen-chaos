import { Group, Mesh, type BufferGeometry, type Material, type Object3D } from "three";
import { bowlGeometry, plateGeometry } from "../cookware/containers";
import type { RecipeId } from "../keys";
import type { RendererKit } from "../kit";
import { setModelMeta } from "../meta";
import type { ModelContext, ModelRegistry } from "../registry";
import { banhMiFood } from "./banh-mi";
import { curryRiceFood } from "./curry-rice";
import { friedRiceFood } from "./fried-rice";
import { phoBoFood, phoBroth } from "./pho-bo";
import { ramenBroth, ramenFood } from "./ramen";
import { springRollsFood } from "./spring-rolls";

/** The footprint every dish promises (half-extents): the plate with a little air round it. */
const DISH_FOOTPRINT = [0.36, 0.36] as const;

interface DishSpec {
  readonly container: "plate" | "bowl";
  readonly food: (kit: RendererKit) => BufferGeometry;
  /** The broth of a soup, drawn with the liquid material as its own mesh. */
  readonly liquid?: (kit: RendererKit) => BufferGeometry;
}

const DISHES: Readonly<Partial<Record<RecipeId, DishSpec>>> = {
  "banh-mi": { container: "plate", food: banhMiFood },
  "fried-rice": { container: "plate", food: friedRiceFood },
  "pho-bo": { container: "bowl", food: phoBoFood, liquid: phoBroth },
  "spring-rolls": { container: "plate", food: springRollsFood },
  ramen: { container: "bowl", food: ramenFood, liquid: ramenBroth },
  "curry-rice": { container: "plate", food: curryRiceFood },
};

function part(name: string, geometry: BufferGeometry, material: Material): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** The container mesh (the shared plate or bowl geometry), the food mesh and, for soups, the broth mesh. */
function createDish(ctx: ModelContext, recipe: RecipeId, spec: DishSpec): Object3D {
  const { kit } = ctx;
  const { materials, geometries } = kit;
  const dish = new Group();
  const container =
    spec.container === "plate" ? plateGeometry(kit, false) : bowlGeometry(kit, false);
  dish.add(part("container", container, materials.glossy));
  if (spec.liquid) {
    const liquid = spec.liquid;
    dish.add(
      part(
        "broth",
        geometries.get(`dish:${recipe}:broth`, () => liquid(kit)),
        materials.liquid,
      ),
    );
  }
  dish.add(
    part(
      "food",
      geometries.get(`dish:${recipe}:food`, () => spec.food(kit)),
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

/** Registers "dish:<recipe>" for the six recipes (mode "template", replace true). */
export function registerDishes(registry: ModelRegistry): void {
  for (const [recipe, spec] of Object.entries(DISHES) as [RecipeId, DishSpec][]) {
    registry.register(`dish:${recipe}`, (ctx) => createDish(ctx, recipe, spec), {
      replace: true,
      mode: "template",
    });
  }
}
