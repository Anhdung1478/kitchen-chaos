import { UPCOMING_LEVELS, listLevels, listRecipes } from "@kc/game-content";
import { PLAYER_COUNTS } from "@kc/shared";
import { workSeconds } from "./balance/dishes";
import { estimateLevel } from "./balance/model";
import type { LevelEstimate } from "./balance/model";
import { renderReport } from "./balance/report";

declare const console: { log(message: string): void };

const estimates: LevelEstimate[] = [];
for (const def of [...listLevels(), ...UPCOMING_LEVELS]) {
  for (const players of PLAYER_COUNTS) estimates.push(estimateLevel(def, players));
}
const dishes = listRecipes().map((r) => ({
  id: r.id,
  family: r.family,
  ingredients: r.components.length,
  work: workSeconds(r),
  baseScore: r.baseScore,
  deadlineSeconds: r.deadlineSeconds,
  difficulty: r.difficulty,
}));
console.log(renderReport(estimates, dishes));
