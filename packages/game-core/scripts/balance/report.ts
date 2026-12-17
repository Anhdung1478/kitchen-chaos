import { MODEL } from "./model";
import type { LevelEstimate } from "./model";

const ASSUMPTIONS = [
  "This is a deterministic estimate from path distances and content timings, not a playtest. It only suggests star thresholds; real tuning needs real players.",
  "Distances are BFS steps between the closest walkable neighbours of two stations on the level grid, with the extra stations of the player count applied. Gangplank tiles are walkable and each crossing adds the expected wait retracted² / (2 × (extended + retracted)) seconds.",
  "Walking costs steps × walkOverhead / walkSpeed seconds. Every pick up, put down, pour or serve costs interactSeconds.",
  "The assembly point is the counter closest to a serving window. Each component walks nearest crate, a board if chopped, its grill or the stove holding the right cookware, then the assembly point. Each cookware adds a stove, assembly, stove round trip; the container adds stack to assembly and assembly to window; the dirty dish adds dirty-return to sink.",
  "Hands-on time is the chop seconds plus the wash seconds. Cooking is passive: only the longest cook of a dish (the cook wait) is lost once at the start of the match.",
  "Team rate = players × efficiency / expected labour per dish. Station rate = the smallest (count of the station group / expected busy seconds per dish). The slower of the two limits the orders; the cook wait is subtracted from the match time first.",
  'Orders (contracts 5.6): one order spawns at the start and one every orderInterval, so ceil(duration / orderInterval) arrive whatever the team does. A team that serves all of them early finds the queue empty and an order spawns at once, but one at a time: each extra order then takes the single-order latency (cook wait + labour / (players x efficiency)). That is what the bottleneck "order supply" means.',
  "Orders still open when the match ends cost nothing. A scheduled order that is not served expires when its deadline (weighted deadlineSeconds x deadlineMultiplier) falls inside the match; only those are charged the expiry penalty.",
  "Score = orders × (expected base score + tip × combo) − expired × expiry penalty. Average teams earn the mid tip, near-perfect (fast) teams the high tip.",
  "Suggested stars: 1 star = oneStarOfAverage × average score, 2 stars = average score, 3 stars = the average score plus threeStarShareOfGap of the way to the near-perfect score (the near-perfect score is the ceiling of perfect play, not a target), each rounded to a multiple of 5 and forced strictly ascending, the first at least 5.",
  "Calibration: the scripted two-chef fried rice of the simulation tests takes 1,000 to 1,400 ticks, which at 60 ticks per second is 17 to 23 s of wall time or 33 to 47 chef-seconds; the model gives about 40 chef-seconds of labour for a fried rice, so the per-dish cost matches (the cook wait overlaps the other chef's work). A level that is not testOnly must be able to cook its whole menu, otherwise the script fails; for test levels the skipped recipes are listed. Per-order deadlines beyond the expiry estimate, fire, burning, dropped items, collisions between chefs and hand-offs are not modelled.",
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
      "Score (near-perfect)",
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
  const skipped = estimates.filter((e) => e.skippedRecipes.length > 0);
  if (skipped.length > 0) {
    lines.push("", "Skipped recipes (no crate for an ingredient, test levels only):", "");
    for (const e of skipped) lines.push(`- ${e.levelId}: ${e.skippedRecipes.join(", ")}`);
  }
  lines.push("");
  return lines.join("\n");
}
