import type { CookMethod, CookwareId, LevelDef, LevelTheme, RecipeDef } from "@kc/game-content";
import type { DifficultyProfile, PlayerCount } from "@kc/shared";
import { content, tuning } from "../../src/content";
import { selectProfile } from "../../src/difficulty";
import { isWalkableTile, loadLevel } from "../../src/level";
import type { LevelRuntime, StationInstance } from "../../src/level";
import { MECHANIC_COSTS, crossingsOf, mechanicLoss } from "./mechanics";
import type { Crossing } from "./mechanics";
import { usualSteadyMatch, worstSteadyMatch } from "./steadyTeam";
import type { SteadyTeam } from "./steadyTeam";

/** Every assumption constant of the model. They are written out in the report. */
export const MODEL = {
  /** Seconds one pick up, put down, pour or serve takes. */
  interactSeconds: 0.4,
  /** Real paths are longer than BFS steps (turns, other chefs, positioning). */
  walkOverhead: 1.25,
  /** Share of the time an average team spends on useful work. */
  averageEfficiency: 0.55,
  /** The same for a fast team. */
  fastEfficiency: 0.8,
  /** An average team often serves out of order: its combo never multiplies a tip by more than this. */
  averageCombo: 1.5,
  /** The same for a fast team. */
  fastCombo: 3,
  /** Share of the longest cook that counts as time spent on a dish: in its price and in every team's pace. */
  cookShare: 0.5,
  /**
   * Seconds of the longest cook that a dish is not priced for. Cooking takes 2 s longer than when the
   * dishes were priced; that is for the rhythm of the kitchen, and no points or deadline follow it.
   */
  unpricedCookSeconds: 2,
  /** Seconds of deadline for each second of priced work. */
  deadlinePerWork: 1.05,
  /** The first star is never less than this many average dishes served late (the low tip). */
  oneStarMinDishes: 2,
  /** The third star sits this share of the way from the average score to the near-perfect score. */
  threeStarShareOfGap: 0.5,
  ...MECHANIC_COSTS,
} as const;

/**
 * The first star, per chapter (by its theme). It opens the next stage, so it is low and set on its
 * own: a share of the average team's score, but no more than a slow team scores at worst. The slow
 * team, whatever its size, serves its first dish after `slowSecondsPerDish` and then one every
 * `slowSecondsPerDish`, oldest order first. 2 and 3 stars are the challenge for teams.
 */
export const FIRST_STAR: Readonly<
  Record<LevelTheme, { shareOfAverage: number; slowSecondsPerDish: number }>
> = {
  "starter-kitchen": { shareOfAverage: 0.25, slowSecondsPerDish: 40 },
  "night-market": { shareOfAverage: 0.33, slowSecondsPerDish: 40 },
  "floating-restaurant": { shareOfAverage: 0.4, slowSecondsPerDish: 35 },
  "busy-street": { shareOfAverage: 0.4, slowSecondsPerDish: 35 },
  "sky-balloons": { shareOfAverage: 0.4, slowSecondsPerDish: 35 },
  "volcano-rim": { shareOfAverage: 0.4, slowSecondsPerDish: 35 },
  "test-kitchen": { shareOfAverage: 0.25, slowSecondsPerDish: 40 },
};

export interface RecipeEstimate {
  recipeId: string;
  handsOnSeconds: number;
  walkTiles: number;
  interactions: number;
  labourSeconds: number;
  cookWaitSeconds: number;
  stationBusy: Record<string, number>;
}

export interface LevelEstimate {
  levelId: string;
  players: PlayerCount;
  ordersAverage: number;
  ordersFast: number;
  scoreAverage: number;
  scoreFast: number;
  bottleneck: string;
  /** Expected chef-seconds of work in one order, its share of what the mechanics take included. */
  labourSeconds: number;
  /** Mean deadline of an order, with the profile's multiplier. */
  deadlineSeconds: number;
  /** Share of the team's whole time that the scheduled orders ask for. */
  load: number;
  /** Seconds an average chef takes to make one order alone, a share of the cook wait included. */
  soloOrderSeconds: number;
  /** Share of the match in which every chef of an average team has an order of their own. */
  ownOrder: number;
  /** The average team, whose usual score is the second star. */
  averageTeam: SteadyTeam;
  /** The fast team: the third star lies halfway to its usual score. */
  fastTeam: SteadyTeam;
  /** The lowest score of the chapter's slow team (FIRST_STAR) over many draws of orders. */
  slowScore: number;
  suggested: [number, number, number];
  current: [number, number, number];
  /** Menu recipes left out because an ingredient has no crate (test levels only). */
  skippedRecipes: string[];
}

/** A walk between two stations: BFS steps and the expected wait at the crossings in seconds. */
interface Leg {
  steps: number;
  wait: number;
}
const NO_LEG: Leg = { steps: Infinity, wait: 0 };
const ZERO_LEG: Leg = { steps: 0, wait: 0 };

function legSeconds(leg: Leg): number {
  return (leg.steps * MODEL.walkOverhead) / tuning().walkSpeed + leg.wait;
}

function sumLegs(...legs: Leg[]): Leg {
  let steps = 0;
  let wait = 0;
  for (const leg of legs) {
    steps += leg.steps;
    wait += leg.wait;
  }
  return { steps, wait };
}

const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
];

/** The crossings of a level, worked out once: a leg is asked for thousands of times. */
const crossingCache = new WeakMap<LevelRuntime, Crossing[]>();

function crossings(level: LevelRuntime): Crossing[] {
  let found = crossingCache.get(level);
  if (found === undefined) {
    found = crossingsOf(level);
    crossingCache.set(level, found);
  }
  return found;
}

/**
 * The ways to stand on tile i: 0 for plain floor, k + 1 for crossing k, none when it is solid. The
 * tile of a plank's pivot has one for each direction it joins in.
 */
function layersAt(level: LevelRuntime, x: number, y: number): number[] {
  const i = y * level.width + x;
  const on = crossings(level).flatMap((c, k) => (c.tiles.has(i) ? [k + 1] : []));
  if (on.length > 0) return on;
  return isWalkableTile(level, x, y) ? [0] : [];
}

/**
 * What it costs to step from one layer to another, Infinity when it can't be done. Two lanes lie
 * side by side and are crossed one after the other; from one direction of a plank to another there
 * is no way but over a basket.
 */
function enterWait(level: LevelRuntime, from: number, to: number): number {
  if (to === 0 || to === from) return 0;
  const all = crossings(level);
  const next = all[to - 1] as Crossing;
  const onLanes = next.kind === "lane" && all[from - 1]?.kind === "lane";
  return from === 0 || onLanes ? next.wait : Infinity;
}

/** Where a chef can stand and use the station: on the floor or a gangplank, never on a road or a plank. */
function accessPoints(level: LevelRuntime, station: StationInstance): { i: number; on: number }[] {
  return NEIGHBOURS.flatMap(([dx, dy]) => {
    const x = station.x + dx;
    const y = station.y + dy;
    return layersAt(level, x, y)
      .filter((k) => k === 0 || crossings(level)[k - 1]?.kind === "gangplank")
      .map((on) => ({ i: y * level.width + x, on }));
  });
}

/** Steps and expected wait at the crossings of the walk between the closest access tiles of two stations. */
export function stationLeg(
  level: LevelRuntime,
  fromStationId: number,
  toStationId: number,
): { steps: number; wait: number } {
  return legBetween(level, station(level, fromStationId), station(level, toStationId));
}

function legBetween(level: LevelRuntime, from: StationInstance, to: StationInstance): Leg {
  // Shortest first by steps, then by wait. A node is a tile in one of its layers.
  const size = level.width * level.height;
  const nodes = size * (crossings(level).length + 1);
  const dist = new Array<number>(nodes).fill(-1);
  const wait = new Array<number>(nodes).fill(0);
  const queue: number[] = [];
  for (const { i, on } of accessPoints(level, from)) {
    const node = on * size + i;
    dist[node] = 0;
    wait[node] = enterWait(level, 0, on);
    queue.push(node);
  }
  for (let head = 0; head < queue.length; head += 1) {
    const u = queue[head] as number;
    const layer = Math.floor(u / size);
    const ux = (u % size) % level.width;
    const uy = Math.floor((u % size) / level.width);
    const du = dist[u] as number;
    for (const [dx, dy] of NEIGHBOURS) {
      const x = ux + dx;
      const y = uy + dy;
      for (const to of layersAt(level, x, y)) {
        const w = (wait[u] as number) + enterWait(level, layer, to);
        if (w === Infinity) continue;
        const v = to * size + y * level.width + x;
        if (dist[v] === -1) {
          dist[v] = du + 1;
          wait[v] = w;
          queue.push(v);
        } else if (dist[v] === du + 1 && w < (wait[v] as number)) {
          wait[v] = w;
        }
      }
    }
  }
  let best: Leg = NO_LEG;
  let bestSeconds = Infinity;
  for (const { i, on } of accessPoints(level, to)) {
    const node = on * size + i;
    const d = dist[node] as number;
    if (d < 0) continue;
    const leg: Leg = { steps: d, wait: wait[node] as number };
    const seconds = legSeconds(leg);
    if (seconds < bestSeconds) {
      best = leg;
      bestSeconds = seconds;
    }
  }
  return best;
}

function station(level: LevelRuntime, id: number): StationInstance {
  const found = level.stations[id - 1];
  if (found === undefined) throw new Error(`unknown station id ${id}`);
  return found;
}

/** BFS steps between the closest access tiles of two stations (dynamic tiles counted as walkable). */
export function stationDistance(
  level: LevelRuntime,
  fromStationId: number,
  toStationId: number,
): number {
  if (fromStationId === toStationId) return 0;
  const leg = legBetween(level, station(level, fromStationId), station(level, toStationId));
  if (leg.steps === Infinity) throw new Error(`station ${toStationId} is unreachable`);
  return leg.steps;
}

function leg(level: LevelRuntime, a: StationInstance, b: StationInstance): Leg {
  return a.id === b.id ? ZERO_LEG : legBetween(level, a, b);
}

function ofType(level: LevelRuntime, type: StationInstance["type"]): StationInstance[] {
  return level.stations.filter((s) => s.type === type);
}

function cookwareAt(level: LevelRuntime, s: StationInstance): CookwareId | null {
  const eq = level.initialEquipment.find((e) => e.stationId === s.id);
  return eq === undefined || eq.def === "extinguisher" ? null : eq.def;
}

function stovesWith(level: LevelRuntime, method: CookMethod): StationInstance[] {
  return ofType(level, "stove").filter((s) => {
    const cw = cookwareAt(level, s);
    return cw !== null && content().cookware(cw).method === method;
  });
}

function need<T>(list: readonly T[], what: string): readonly T[] {
  if (list.length === 0) throw new Error(`the level has no ${what}`);
  return list;
}

/** The pair (a, b) with the cheapest leg a → b; ties go to the lower station ids. */
function closestPair(
  level: LevelRuntime,
  as: readonly StationInstance[],
  bs: readonly StationInstance[],
): { a: StationInstance; b: StationInstance; leg: Leg } {
  let best: { a: StationInstance; b: StationInstance; leg: Leg } | null = null;
  let bestSeconds = Infinity;
  for (const a of as) {
    for (const b of bs) {
      const l = leg(level, a, b);
      const seconds = legSeconds(l);
      if (seconds < bestSeconds) {
        best = { a, b, leg: l };
        bestSeconds = seconds;
      }
    }
  }
  if (best === null) throw new Error("no reachable pair of stations");
  return best;
}

interface ComponentPlan {
  ingredient: string;
  chopSeconds: number;
  cookSeconds: number;
  method: CookMethod | null;
}

function planComponent(recipe: RecipeDef, index: number): ComponentPlan {
  const comp = recipe.components[index];
  if (comp === undefined) throw new Error("component index out of range");
  const transitions = content().ingredient(comp.ingredient).transitions;
  const find = (via: string, from: string): number | undefined =>
    transitions.find((t) => t.via === via && t.from === from)?.seconds;
  let chopSeconds = 0;
  let cookSeconds = 0;
  let method: CookMethod | null = null;
  if (comp.state === "chopped") {
    chopSeconds = find("chop", "raw") ?? 0;
  } else if (comp.state === "cooked" && comp.method !== undefined) {
    method = comp.method;
    const fromRaw = find(method, "raw");
    if (fromRaw !== undefined) {
      cookSeconds = fromRaw;
    } else {
      cookSeconds = find(method, "chopped") ?? 0;
      chopSeconds = find("chop", "raw") ?? 0;
    }
  }
  return { ingredient: comp.ingredient, chopSeconds, cookSeconds, method };
}

function addBusy(busy: Record<string, number>, key: string, seconds: number): void {
  busy[key] = (busy[key] ?? 0) + seconds;
}

export function estimateRecipe(level: LevelRuntime, recipe: RecipeDef): RecipeEstimate {
  const t = tuning();
  const windows = need(ofType(level, "serving-window"), "serving window");
  const counters = need(
    ofType(level, "counter").filter((s) => cookwareAt(level, s) === null && s.symbol !== "X"),
    "plain counter",
  );
  const assemblyPair = closestPair(level, counters, windows);
  const assembly = assemblyPair.a;
  const boards = ofType(level, "board");
  const grills = ofType(level, "grill");

  const plans = recipe.components.map((_, i) => planComponent(recipe, i));

  // One stove per cookware: the one with the shortest round trip to the assembly point.
  const stoveFor = new Map<CookwareId, StationInstance>();
  for (const cw of recipe.cookware) {
    const stoves = need(
      ofType(level, "stove").filter((s) => cookwareAt(level, s) === cw),
      `stove with a ${cw}`,
    );
    stoveFor.set(cw, closestPair(level, stoves, [assembly]).a);
  }

  let walk: Leg = ZERO_LEG;
  let interactions = 0;
  let chopTotal = 0;
  const busy: Record<string, number> = {};
  let cookWait = 0;
  const cookwareCook = new Map<CookwareId, number>();

  for (const plan of plans) {
    const crates = need(
      ofType(level, "crate").filter((s) => s.crateIngredient === plan.ingredient),
      `crate of ${plan.ingredient}`,
    );
    const stops: StationInstance[][] = [[...crates]];
    if (plan.chopSeconds > 0) stops.push([...need(boards, "board")]);
    let cookCandidates: StationInstance[] | null = null;
    let cookware: CookwareId | null = null;
    if (plan.method === "grill") {
      cookCandidates = [...need(grills, "grill")];
    } else if (plan.method !== null) {
      cookware =
        recipe.cookware.find((cw) => content().cookware(cw).method === plan.method) ?? null;
      const stove = cookware === null ? undefined : stoveFor.get(cookware);
      cookCandidates =
        stove === undefined ? [...need(stovesWith(level, plan.method), "stove")] : [stove];
    }
    if (cookCandidates !== null) stops.push(cookCandidates);
    stops.push([assembly]);

    // Cheapest chain through the candidate stations of each stop, by dynamic programming.
    let costs = (stops[0] as StationInstance[]).map((s) => ({ s, leg: ZERO_LEG }));
    for (let k = 1; k < stops.length; k += 1) {
      costs = (stops[k] as StationInstance[]).map((s) => {
        let best = { s, leg: NO_LEG };
        let bestSeconds = Infinity;
        for (const prev of costs) {
          const total = sumLegs(prev.leg, leg(level, prev.s, s));
          const seconds = legSeconds(total);
          if (seconds < bestSeconds) {
            best = { s, leg: total };
            bestSeconds = seconds;
          }
        }
        return best;
      });
    }
    const chain = costs[0];
    if (chain === undefined || chain.leg.steps === Infinity) {
      throw new Error(`no walkable route for ${plan.ingredient}`);
    }
    walk = sumLegs(walk, chain.leg);

    interactions += 2;
    chopTotal += plan.chopSeconds;
    if (plan.chopSeconds > 0) {
      interactions += 2;
      addBusy(busy, "board", plan.chopSeconds);
    }
    if (plan.method === "grill") {
      interactions += 2;
      addBusy(busy, "grill", plan.cookSeconds);
    }
    if (plan.method !== null) cookWait = Math.max(cookWait, plan.cookSeconds);
    if (cookware !== null) {
      cookwareCook.set(cookware, Math.max(cookwareCook.get(cookware) ?? 0, plan.cookSeconds));
    }
  }

  // Each cookware: pick up, pour, put back; one round trip stove → assembly → stove.
  for (const [cw, seconds] of cookwareCook) {
    const stove = stoveFor.get(cw) as StationInstance;
    const there = leg(level, stove, assembly);
    walk = sumLegs(walk, there, there);
    interactions += 3;
    addBusy(busy, `stove:${content().cookware(cw).method}`, seconds);
  }
  // Container: stack → assembly, assembly → window; take, put, pick up, serve.
  const stackType = recipe.container === "plate" ? "plate-stack" : "bowl-stack";
  const stacks = need(ofType(level, stackType), stackType);
  const stack = closestPair(level, stacks, [assembly]);
  walk = sumLegs(walk, stack.leg, assemblyPair.leg);
  interactions += 4;
  // Dirty dish: dirty-return → sink; take, load.
  const dirty = closestPair(
    level,
    need(ofType(level, "dirty-return"), "dirty-return"),
    need(ofType(level, "sink"), "sink"),
  );
  walk = sumLegs(walk, dirty.leg);
  interactions += 2;
  addBusy(busy, "sink", t.washSeconds);

  const handsOnSeconds = chopTotal + t.washSeconds;
  const labourSeconds = handsOnSeconds + legSeconds(walk) + interactions * MODEL.interactSeconds;
  return {
    recipeId: recipe.id,
    handsOnSeconds,
    walkTiles: walk.steps,
    interactions,
    labourSeconds,
    cookWaitSeconds: cookWait,
    stationBusy: busy,
  };
}

function round5(x: number): number {
  return Math.round(x / 5) * 5;
}

/** Down to a multiple of 5: a team that scores x still reaches it. */
function floor5(x: number): number {
  return Math.floor(x / 5) * 5;
}

/**
 * The three stars, rising multiples of 5. 1 star: the smaller of the chapter's share of the average
 * score and the slow team's score, but at least two dishes. 2 stars: what an average team
 * usually scores. 3 stars: part of the way from there to what a fast team usually scores.
 */
export function suggestStars(
  theme: LevelTheme,
  scores: { average: number; nearPerfect: number; slow: number },
  meanBase: number,
): [number, number, number] {
  const { average, nearPerfect, slow } = scores;
  const twoDishes = MODEL.oneStarMinDishes * (meanBase + tuning().tipLow);
  const first = Math.max(
    Math.min(round5(FIRST_STAR[theme].shareOfAverage * average), floor5(slow)),
    Math.ceil(twoDishes / 5) * 5,
  );
  const second = Math.max(floor5(average), first + 5);
  const third = floor5(average + MODEL.threeStarShareOfGap * (nearPerfect - average));
  return [first, second, Math.max(third, second + 5)];
}

/**
 * Share of the match in which there are at least as many open orders as chefs, when every chef makes
 * one order alone, oldest first, in `secondsPerOrder`. Spawning follows contracts 5.6: an order at
 * the start, one 3 s later, then one every orderInterval unless maxActiveOrders are open; an empty
 * queue gets one at once. Expiry is left out: the caller compares deadlines.
 */
export function ownOrderShare(
  durationSeconds: number,
  profile: Pick<DifficultyProfile, "orderInterval" | "maxActiveOrders">,
  chefs: number,
  secondsPerOrder: number,
): number {
  const step = 0.1;
  const busyUntil: number[] = []; // orders being made: when each is served
  let waiting = 0;
  let next = tuning().secondOrderDelaySeconds;
  let enough = 0;
  const steps = Math.round(durationSeconds / step);
  for (let i = 0; i < steps; i += 1) {
    const now = i * step;
    for (let k = busyUntil.length - 1; k >= 0; k -= 1) {
      if ((busyUntil[k] ?? 0) <= now) busyUntil.splice(k, 1);
    }
    const open = busyUntil.length + waiting;
    if (open === 0) waiting += 1;
    else if (now >= next) {
      if (open < profile.maxActiveOrders) waiting += 1;
      next += profile.orderInterval;
    }
    if (busyUntil.length + waiting >= chefs) enough += 1;
    while (waiting > 0 && busyUntil.length < chefs) {
      waiting -= 1;
      busyUntil.push(now + secondsPerOrder);
    }
  }
  return enough / steps;
}

/** A recipe can be cooked on the level when every ingredient has a crate. */
function isCookable(level: LevelRuntime, recipe: RecipeDef): boolean {
  return recipe.components.every((c) =>
    level.stations.some((s) => s.type === "crate" && s.crateIngredient === c.ingredient),
  );
}

function groupCount(level: LevelRuntime, group: string): number {
  if (group === "board" || group === "grill" || group === "sink")
    return ofType(level, group).length;
  return stovesWith(level, group.slice("stove:".length) as CookMethod).length;
}

export function estimateLevel(def: LevelDef, players: PlayerCount): LevelEstimate {
  const level = loadLevel(def, players);
  const profile = selectProfile(def, players);
  const weighted = def.menu
    .map((id) => ({ recipe: content().recipe(id), weight: profile.recipeWeights[id] ?? 0 }))
    .filter((e) => e.weight > 0);
  const entries = weighted.filter((e) => isCookable(level, e.recipe));
  const skippedRecipes = weighted.filter((e) => !entries.includes(e)).map((e) => e.recipe.id);
  if (skippedRecipes.length > 0 && !def.testOnly) {
    throw new Error(
      `level ${def.id} cannot cook ${skippedRecipes.join(", ")}: an ingredient has no crate`,
    );
  }
  const totalWeight = entries.reduce((sum, e) => sum + e.weight, 0);
  if (totalWeight <= 0) throw new Error(`level ${def.id} has no recipe that can be cooked`);

  let labour = 0;
  let cookWait = 0;
  let base = 0;
  let deadline = 0;
  const busy: Record<string, number> = {};
  for (const { recipe, weight } of entries) {
    const share = weight / totalWeight;
    const est = estimateRecipe(level, recipe);
    labour += share * est.labourSeconds;
    cookWait += share * est.cookWaitSeconds;
    base += share * recipe.baseScore;
    deadline += share * recipe.deadlineSeconds * profile.deadlineMultiplier;
    for (const [group, seconds] of Object.entries(est.stationBusy)) {
      addBusy(busy, group, share * seconds);
    }
  }

  let stationRate = Infinity;
  let limiter = "";
  for (const group of Object.keys(busy).sort()) {
    const seconds = busy[group] ?? 0;
    if (seconds <= 0) continue;
    const rate = groupCount(level, group) / seconds;
    if (rate < stationRate) {
      stationRate = rate;
      limiter = group;
    }
  }

  // One order spawns at the start and one every orderInterval (contracts 5.6), so `scheduled` arrive
  // whatever the team does.
  const scheduled = Math.ceil(def.durationSeconds / profile.orderInterval);
  // What walkers, cars and eruptions take from the match, shared out over its orders.
  labour += mechanicLoss(def, players) / scheduled;

  // One chef makes an order alone in soloSeconds. The whole team on one order needs the longest cook and
  // its share of the labour: a team can't serve an order sooner than the quicker of the two.
  const teamOf = (efficiency: number, mostCombo: number) => {
    const soloSeconds = (labour + MODEL.cookShare * cookWait) / efficiency;
    return {
      secondsPerDish: Math.max(soloSeconds / players, 1 / stationRate),
      leastSeconds: Math.min(soloSeconds, cookWait + labour / (players * efficiency)),
      mostCombo,
    };
  };
  const averageTeam = teamOf(MODEL.averageEfficiency, MODEL.averageCombo);
  const fastTeam = teamOf(MODEL.fastEfficiency, MODEL.fastCombo);
  const avg = usualSteadyMatch(def, players, averageTeam);
  const fast = usualSteadyMatch(def, players, fastTeam);
  const { slowSecondsPerDish } = FIRST_STAR[def.theme];
  const slowScore = worstSteadyMatch(def, players, { secondsPerDish: slowSecondsPerDish }).score;
  const soloOrderSeconds = (labour + MODEL.cookShare * cookWait) / MODEL.averageEfficiency;

  // What an average team would serve if it never had to wait for an order.
  const { secondsPerDish, leastSeconds } = averageTeam;
  const afterFirst = def.durationSeconds - Math.max(secondsPerDish, leastSeconds);
  const nonStop = 1 + Math.floor(afterFirst / secondsPerDish);
  let bottleneck = "team";
  if (avg.served < nonStop) bottleneck = "order supply";
  else if (secondsPerDish > soloOrderSeconds / players) bottleneck = limiter;

  return {
    levelId: def.id,
    players,
    ordersAverage: avg.served,
    ordersFast: fast.served,
    scoreAverage: avg.score,
    scoreFast: fast.score,
    bottleneck,
    labourSeconds: labour,
    deadlineSeconds: deadline,
    load: (scheduled * labour) / (players * def.durationSeconds),
    soloOrderSeconds,
    ownOrder: ownOrderShare(def.durationSeconds, profile, players, soloOrderSeconds),
    averageTeam,
    fastTeam,
    slowScore,
    suggested: suggestStars(
      def.theme,
      { average: avg.score, nearPerfect: fast.score, slow: slowScore },
      base,
    ),
    current: [...profile.starThresholds],
    skippedRecipes,
  };
}
