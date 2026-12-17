import { CHEFS as CONTENT_CHEFS, isChefId, listLevels } from "@kc/game-content";
import type { AppConfig } from "../config/env";

export interface ContentCatalog {
  isChef(id: string): boolean;
  /** Every chef look, in content order (the order default looks are handed out in). */
  readonly chefIds: readonly string[];
  isLevel(id: string): boolean;
  readonly defaultLevelId: string;
}

const CHEF_IDS: readonly string[] = ["tomato", "basil", "blueberry", "mango", "taro", "peach"];
const CHEFS: ReadonlySet<string> = new Set(CHEF_IDS);

/** A fixed catalog until the server reads the `game-content` data. `test-kitchen` exists only under test. */
export function createStaticCatalog(nodeEnv: AppConfig["nodeEnv"]): ContentCatalog {
  const levels = new Set(["starter-kitchen", "night-market", "floating-restaurant"]);
  if (nodeEnv === "test") levels.add("test-kitchen");
  return {
    isChef: (id) => CHEFS.has(id),
    chefIds: CHEF_IDS,
    isLevel: (id) => levels.has(id),
    defaultLevelId: "starter-kitchen",
  };
}

/** The catalog from the `game-content` data. `test-kitchen` is offered only under NODE_ENV=test. */
export function createContentCatalog(nodeEnv: AppConfig["nodeEnv"]): ContentCatalog {
  const levelIds = new Set(
    listLevels({ includeTest: nodeEnv === "test" }).map((level) => level.id),
  );
  return {
    isChef: isChefId,
    chefIds: CONTENT_CHEFS.map((chef) => chef.id),
    isLevel: (id) => levelIds.has(id),
    defaultLevelId: "starter-kitchen",
  };
}
