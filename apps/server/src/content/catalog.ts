import { isChefId, listLevels } from "@kc/game-content";
import type { AppConfig } from "../config/env";

export interface ContentCatalog {
  isChef(id: string): boolean;
  isLevel(id: string): boolean;
  readonly defaultLevelId: string;
}

const CHEFS: ReadonlySet<string> = new Set([
  "tomato",
  "basil",
  "blueberry",
  "mango",
  "taro",
  "peach",
]);

/** A fixed catalog until the server reads the `game-content` data. `test-kitchen` exists only under test. */
export function createStaticCatalog(nodeEnv: AppConfig["nodeEnv"]): ContentCatalog {
  const levels = new Set(["starter-kitchen", "night-market", "floating-restaurant"]);
  if (nodeEnv === "test") levels.add("test-kitchen");
  return {
    isChef: (id) => CHEFS.has(id),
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
    isLevel: (id) => levelIds.has(id),
    defaultLevelId: "starter-kitchen",
  };
}
