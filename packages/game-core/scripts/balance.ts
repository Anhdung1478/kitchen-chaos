import { listLevels } from "@kc/game-content";
import { estimateLevel } from "./balance/model";
import type { LevelEstimate } from "./balance/model";
import { renderReport } from "./balance/report";

declare const console: { log(message: string): void };

const estimates: LevelEstimate[] = [];
for (const def of listLevels()) {
  for (const players of [2, 3, 4] as const) estimates.push(estimateLevel(def, players));
}
console.log(renderReport(estimates));
