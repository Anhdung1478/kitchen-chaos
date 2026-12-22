import { Mesh, type Object3D } from "three";
import { lacquerBowlGeometry } from "../cookware/containers";
import { darkenStackedBowls } from "../cookware/stacks";
import type { RendererKit } from "../kit";
import { getModelMeta } from "../meta";
import { DISH_FAMILIES, DISH_TABLE, type DishEntry } from "./table";

/** Whether every soup of this menu is ramen (no soup at all: false). */
function onlyRamen(menu: readonly string[]): boolean {
  const table: Readonly<Record<string, DishEntry>> = DISH_TABLE;
  const soups = menu.flatMap((id) => {
    const family = table[id]?.family;
    return family !== undefined && DISH_FAMILIES[family].container === "bowl" ? [family] : [];
  });
  return soups.length > 0 && soups.every((family) => family === "ramen");
}

/**
 * Gives a bowl, or the bowls stacked in a model (a pile of dirty dishes, the rack, the sink, the hatch), the look of the soups on the menu (recipe ids): dark where all of them
 * are ramen, so that a bowl does not change when its last ingredient goes in. Where pho is cooked too an unfinished bowl
 * cannot know its soup and stays blue and white. Any other model is left alone. Call it once on a new model.
 */
export function dressBowls(model: Object3D, kit: RendererKit, menu: readonly string[]): void {
  if (!onlyRamen(menu)) return;
  if (getModelMeta(model)?.key !== "container:bowl") darkenStackedBowls(model, kit);
  else if (model instanceof Mesh) model.geometry = lacquerBowlGeometry(kit);
}
