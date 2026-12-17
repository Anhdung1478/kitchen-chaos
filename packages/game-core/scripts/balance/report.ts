import { MODEL } from "./model";
import type { LevelEstimate } from "./model";

const ASSUMPTIONS = [
  "This is a deterministic estimate from path distances and content timings, not a playtest. It only suggests star thresholds; real tuning needs real players.",
  "Distances are BFS steps between the closest walkable neighbours of two stations on the level grid, with the extra stations of the player count applied. Gangplank tiles are walkable and each crossing adds the expected wait retracted² / (2 × (extended + retracted)) seconds.",
  "Walking costs steps × walkOverhead / walkSpeed seconds. Every pick up, put down, pour or serve costs interactSeconds.",
  "The assembly point is the counter closest to a serving window. Each component walks nearest crate, a board if chopped, its grill or the stove holding the right cookware, then the assembly point. Each cookware adds a stove, assembly, stove round trip; the container adds stack to assembly and assembly to window; the dirty dish adds dirty-return to sink.",
  "Hands-on time is the chop seconds plus the wash seconds. Cooking is passive: only the longest cook of a dish (the cook wait) is lost once at the start of the match.",
  "Team rate = players × efficiency / expected labour per dish. Station rate = the smallest (count of the station group / expected busy seconds per dish). The slower of the two limits the orders; the cook wait is subtracted from the match time first.",
  "Served orders cannot exceed the orders that arrive (floor(duration / orderInterval)); orders that arrive and are not served expire for the expiry penalty.",
  "Score = orders × (expected base score + tip × combo) − expired × expiry penalty. Average teams earn the mid tip, fast teams the high tip.",
  "Suggested stars: 1 star = oneStarOfAverage × average score, 2 stars = average score, 3 stars = fast score, each rounded to a multiple of 5 and forced strictly ascending, the first at least 5.",
  "Recipes on a menu with an ingredient that has no crate on the level are left out of the mix. Deadlines, fire, burning, dropped items, collisions between chefs and hand-offs are not modelled.",
];

function row(cells: readonly (string | number)[]): string {
  return `| ${cells.join(" | ")} |`;
}

export function renderReport(estimates: readonly LevelEstimate[]): string {
  const lines: string[] = ["# Balance estimate", "", "## Assumptions", ""];
  for (const a of ASSUMPTIONS) lines.push(`- ${a}`);
  lines.push("", "Model constants:", "");
  for (const [key, value] of Object.entries(MODEL)) lines.push(`- \`${key}\`: ${value}`);
  lines.push("", "## Estimates", "");
  lines.push(
    row([
      "Level",
      "Players",
      "Orders (average)",
      "Orders (fast)",
      "Score (average)",
      "Score (fast)",
      "Bottleneck",
      "Suggested stars",
      "Current stars",
    ]),
  );
  lines.push(row(["---", "---", "---", "---", "---", "---", "---", "---", "---"]));
  for (const e of estimates) {
    lines.push(
      row([
        e.levelId,
        e.players,
        e.ordersAverage,
        e.ordersFast,
        Math.round(e.scoreAverage),
        Math.round(e.scoreFast),
        e.bottleneck,
        e.suggested.join(" / "),
        e.current.join(" / "),
      ]),
    );
  }
  lines.push("");
  return lines.join("\n");
}
