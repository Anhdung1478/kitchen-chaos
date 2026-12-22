import type { BufferGeometry } from "three";
import type { RendererKit } from "../kit";
import { banhMiFood } from "./banh-mi";
import { curryFood } from "./curry";
import { phoBroth, phoFood } from "./pho";
import { ramenBroth, ramenFood } from "./ramen";
import { riceFood } from "./rice";
import { rollsFood } from "./rolls";
import { dishComponents, type DishComponentName, type DishFamily, type DishId } from "./table";

/** Whether the dish being built has a component. A builder shows a component exactly when this says so. */
export type Has = (component: DishComponentName) => boolean;

export interface FamilyBuilder {
  readonly food: (kit: RendererKit, has: Has) => BufferGeometry;
  /** The broth of a soup, drawn with the liquid material as its own mesh: the same for the whole family. */
  readonly broth?: (kit: RendererKit) => BufferGeometry;
}

/** One builder per family. */
export const FAMILY_BUILDERS: Readonly<Record<DishFamily, FamilyBuilder>> = {
  "banh-mi": { food: banhMiFood },
  rice: { food: riceFood },
  pho: { food: phoFood, broth: phoBroth },
  rolls: { food: rollsFood },
  ramen: { food: ramenFood, broth: ramenBroth },
  curry: { food: curryFood },
};

export function hasOf(dish: DishId): Has {
  const components = new Set(dishComponents(dish));
  return (component) => components.has(component);
}
