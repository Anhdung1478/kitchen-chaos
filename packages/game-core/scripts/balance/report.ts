import { MODEL, FIRST_STAR } from "./model";
import type { LevelEstimate } from "./model";

const ASSUMPTIONS = [
  "This is a deterministic estimate from path distances and content timings, not a playtest. It only suggests star thresholds; real tuning needs real players.",
  "Distances are BFS steps between the closest walkable neighbours of two stations on the level grid, with the extra stations of the player count applied. Gangplank tiles are walkable and each crossing adds the expected wait retracted² / (2 × (extended + retracted)) seconds.",
  "Roads and turning planks are walkable too, but no chef stands on one to use a station. Entering a lane costs laneLookSeconds plus laneClosedSeconds² / (2 × the seconds between two cars). Stepping on a turning plank costs the sum of closed² / (2 × cycle) over the times in a cycle in which it does not join its two sides; the cycle is the number of its directions × (rest + turn). A chef waits at the plank on their way: that another plank may join the same two sides sooner is not counted, so kitchens with planks that take turns look slower than they are.",
  "Walkers take walkerShare of every chef's time. Each car hits a chef with the chance knockoutsPerCar, and a hit costs knockoutCostSeconds of one chef. Each eruption costs one chef eruptionSeconds plus emberSeconds for each of its embers. These losses of a whole match are divided by the scheduled orders and added to the work of each. How a walker, a fire or a missed throw blocks the way is not modelled beyond that.",
  "Walking costs steps × walkOverhead / walkSpeed seconds. Every pick up, put down, pour or serve costs interactSeconds.",
  "The assembly point is the counter closest to a serving window. Each component walks nearest crate, a board if chopped, its grill or the stove holding the right cookware, then the assembly point. Each cookware adds a stove, assembly, stove round trip; the container adds stack to assembly and assembly to window; the dirty dish adds dirty-return to sink. The model does not know the dish rack: it takes the dish of every order from the stack, though in a match the washed ones are carried from the rack beside the sink once the stack is empty.",
  "Hands-on time is the chop seconds plus the wash seconds. Cooking is passive, but some of it is lost: every dish costs its cooks cookShare of its longest cook (the cook wait) on top of the labour, whether one chef makes it or a team. In the rest of the cook wait they do something else.",
  "The average team and the fast team are played, not worked out: the engine draws the orders, lets them run out, and gives the tips, the combo and the penalties (steadyTeam.ts). A team serves the oldest order every (labour + cookShare × cook wait) / (players × efficiency) seconds, or as fast as its busiest group of stations allows. That is slower than its labour alone would allow, and it lowers 2 and 3 stars, and the first star where that is a share of the average score. No order is served sooner than the whole team can make it (cook wait + labour / (players × efficiency)), but for the one after an order that ran out: what was begun for that goes into the next.",
  "Combo: in the game each oldest-first serve in a row multiplies its tip by 1, 2, 3 and then 4, and a dish served out of order or an order that runs out puts it back to 1. These teams always serve the oldest order, which people do not. So the combo of an average team multiplies a tip by averageCombo at most, and that of a fast team by fastCombo. Each is one number for all kitchens and team sizes, which nothing has measured: it is probably low for a calm stage and high for a late one. So an average team that does keep the order reaches 3 stars more easily on the early stages with 3 or 4 players than the rule for 3 stars means. A lost order ends the combo as in the game. The tip itself is the one that the rest of the order's time earns.",
  'Orders (contracts 5.6): one order spawns at the start and one every orderInterval, and one at once when none is open. The bottleneck "order supply" means that an average team sometimes waits for an order; otherwise its own pace or a group of stations limits it.',
  "Orders still open when the match ends cost nothing. An order that runs out costs the expiry penalty.",
  "Average and near-perfect score: what the average and the fast team reach in half of 200 draws of orders. The numbers of orders are found the same way.",
  "Suggested stars: 1 star = the smaller of the chapter's share of the average score and the slow team's score, but at least oneStarMinDishes average dishes served late (base + low tip); 2 stars = the average score; 3 stars = the average score plus threeStarShareOfGap of the way to the near-perfect score (the near-perfect score is an estimate of a fast team, not a limit and not a target). 2 and 3 stars are rounded down to a multiple of 5, so that these teams reach them, and all three are forced strictly ascending.",
  "Slow team: a team of any size that has its first dish out after so many seconds (per theme, below) and then serves one every so many seconds, always the oldest open order; it never burns or loses anything, so it is a slow but steady team, not any beginner. Played with the engine's own orders, tips, combo and expiry; its score is the lowest over 200 draws of orders.",
  "Difficulty: work is the expected labour of one order, its share of the losses to walkers, cars and eruptions included; load is the share of the team's whole time that the scheduled orders ask for; the deadline is the mean of the menu's, times the multiplier. One chef's order time is (labour + cookShare × cook wait) / averageEfficiency. Own order is the share of the match with at least as many open orders as chefs, when every chef makes one order alone in that time, oldest first.",
  "A dish is priced from its work in the kitchen that has every crate and station: labour (chop, walk, every press) plus cookShare of the longest cook, without its last unpricedCookSeconds. Points go by the number of ingredients and then by the work, the deadline is deadlinePerWork seconds for each second of work, to the nearest 2.5 s, and difficulty is 1 below 32 s of work, 2 below 40 s, 3 above.",
  "Calibration: the scripted two-chef fried rice of the simulation tests takes 1,000 to 1,400 ticks, which at 60 ticks per second is 17 to 23 s of wall time or 33 to 47 chef-seconds; the model gives about 40 chef-seconds of labour for a fried rice, so the per-dish cost matches (the cook wait overlaps the other chef's work). A level that is not testOnly must be able to cook its whole menu, otherwise the script fails; for test levels the skipped recipes are listed. Station fires, burning, dropped items, collisions between chefs and hand-offs are not modelled.",
];

function row(cells: readonly (string | number)[]): string {
  return `| ${cells.join(" | ")} |`;
}

/** One dish as the report shows it: its work and the values the content gives it. */
export interface DishRow {
  id: string;
  family: string;
  ingredients: number;
  work: number;
  baseScore: number;
  deadlineSeconds: number;
  difficulty: number;
}

function dishTable(dishes: readonly DishRow[]): string[] {
  const header = ["Dish", "Family", "Ingredients", "Work (s)", "Points", "Deadline", "Difficulty"];
  return [
    "",
    "## Dishes",
    "",
    row(header),
    row(header.map(() => "---")),
    ...dishes.map((d) =>
      row([
        d.id,
        d.family,
        d.ingredients,
        d.work.toFixed(1),
        d.baseScore,
        `${d.deadlineSeconds} s`,
        d.difficulty,
      ]),
    ),
  ];
}

function difficultyTable(estimates: readonly LevelEstimate[]): string[] {
  const header = [
    "Level",
    "Players",
    "Work per order (s)",
    "Load",
    "Deadline",
    "One chef's order time",
    "Own order",
  ];
  return [
    "",
    "## Difficulty",
    "",
    row(header),
    row(header.map(() => "---")),
    ...estimates.map((e) =>
      row([
        e.levelId,
        e.players,
        e.labourSeconds.toFixed(1),
        `${Math.round(100 * e.load)}%`,
        `${Math.round(e.deadlineSeconds)} s`,
        `${Math.round(e.soloOrderSeconds)} s`,
        `${Math.round(100 * e.ownOrder)}%`,
      ]),
    ),
  ];
}

export function renderReport(
  estimates: readonly LevelEstimate[],
  dishes: readonly DishRow[] = [],
): string {
  const lines: string[] = ["# Balance estimate", "", "## Assumptions", ""];
  for (const a of ASSUMPTIONS) lines.push(`- ${a}`);
  lines.push("", "Model constants:", "");
  for (const [key, value] of Object.entries(MODEL)) lines.push(`- \`${key}\`: ${value}`);
  lines.push("", "The first star, per theme:", "");
  for (const [theme, rule] of Object.entries(FIRST_STAR)) {
    lines.push(
      `- \`${theme}\`: ${rule.shareOfAverage} of the average score; the slow team serves its first dish after ${rule.slowSecondsPerDish} s, then one every ${rule.slowSecondsPerDish} s`,
    );
  }
  lines.push("", "## Estimates", "");
  lines.push(
    row([
      "Level",
      "Players",
      "Orders (average)",
      "Orders (fast)",
      "Score (average)",
      "Score (near-perfect)",
      "Slow team",
      "Bottleneck",
      "Suggested stars",
      "Current stars",
    ]),
  );
  lines.push(row(["---", "---", "---", "---", "---", "---", "---", "---", "---", "---"]));
  for (const e of estimates) {
    lines.push(
      row([
        e.levelId,
        e.players,
        e.ordersAverage,
        e.ordersFast,
        Math.round(e.scoreAverage),
        Math.round(e.scoreFast),
        e.slowScore,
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
  lines.push(...difficultyTable(estimates));
  if (dishes.length > 0) lines.push(...dishTable(dishes));
  lines.push("");
  return lines.join("\n");
}
