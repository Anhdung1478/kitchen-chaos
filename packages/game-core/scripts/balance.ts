import { listLevels } from "@kc/game-content";
import { PLAYER_COUNTS } from "@kc/shared";
import { estimateLevel } from "./balance/model";
import type { LevelEstimate } from "./balance/model";
import { renderReport } from "./balance/report";

declare const console: { log(message: string): void };

const estimates: LevelEstimate[] = [];
for (const def of listLevels()) {
  for (const players of PLAYER_COUNTS) estimates.push(estimateLevel(def, players));
}
console.log(renderReport(estimates));
