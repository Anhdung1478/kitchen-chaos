import type { CookwareId } from "@kc/game-content";
import { afterEach, beforeEach } from "vitest";
import { setContentSource, type ContentSource } from "../content";
import {
  FIXTURE_COOKWARE,
  FIXTURE_INGREDIENTS,
  FIXTURE_MAP_SYMBOLS,
  FIXTURE_RECIPES,
  FIXTURE_STATION_TYPES,
  FIXTURE_TUNING,
} from "./fixtures";

/** Looks up an id, throwing the same message as the content accessors. */
function lookup<T extends { id: string }>(list: readonly T[], what: string): (id: string) => T {
  const byId = new Map(list.map((entry) => [entry.id, entry]));
  return (id) => {
    const found = byId.get(id);
    if (found === undefined) throw new Error(`unknown ${what}: ${id}`);
    return found;
  };
}

const cookwareById = lookup(FIXTURE_COOKWARE, "cookware");

export const FIXTURE_CONTENT: ContentSource = {
  tuning: FIXTURE_TUNING,
  mapSymbols: FIXTURE_MAP_SYMBOLS,
  stationTypes: FIXTURE_STATION_TYPES,
  ingredient: lookup(FIXTURE_INGREDIENTS, "ingredient"),
  recipe: lookup(FIXTURE_RECIPES, "recipe"),
  cookware: (id: CookwareId) => cookwareById(id),
};

/** Registers vitest beforeEach(setContentSource(FIXTURE_CONTENT)) and afterEach(setContentSource(null)). */
export function useFixtureContent(): void {
  beforeEach(() => {
    setContentSource(FIXTURE_CONTENT);
  });
  afterEach(() => {
    setContentSource(null);
  });
}
