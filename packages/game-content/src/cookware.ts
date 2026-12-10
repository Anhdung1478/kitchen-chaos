import { deepFreeze } from "./freeze";
import { ContainerDefSchema, CookwareDefSchema, parseList } from "./schema";
import type { ContainerDef, CookwareDef } from "./schema";

const cookware: CookwareDef[] = [
  { id: "pot", nameKey: "cookware.pot", method: "boil", capacity: 4 },
  { id: "pan", nameKey: "cookware.pan", method: "fry", capacity: 1 },
  { id: "steamer", nameKey: "cookware.steamer", method: "steam", capacity: 2 },
];

const containers: ContainerDef[] = [
  { id: "plate", nameKey: "container.plate", stack: "plate-stack" },
  { id: "bowl", nameKey: "container.bowl", stack: "bowl-stack" },
];

export const COOKWARE: readonly CookwareDef[] = deepFreeze(
  parseList(CookwareDefSchema, cookware, "cookware"),
);
export const CONTAINERS: readonly ContainerDef[] = deepFreeze(
  parseList(ContainerDefSchema, containers, "container"),
);
