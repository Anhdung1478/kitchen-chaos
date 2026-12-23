// The scripted chef and the volcano (milestone-12.md §B5 and §B10, 12.13). A burning tile is walked
// round. The chef fights a fire when it closes the only way to where it is going, when the station it
// needs burns, or when the fire is about to spread to the stations (a station burns until somebody puts it
// out, and lights the next one every ten seconds). To fight, it puts down what it holds, fetches the
// extinguisher, sprays, brings the extinguisher back to its counter and picks its things up again.
// It knows only what a player sees: fires that burn and embers whose shadow is on the floor.
// Test support. Never imported by non-test source.
import type { CookwareId } from "@kc/game-content";
import { content, ticks, transitionFor, tuning } from "../content";
import { findFireTarget } from "../interaction";
import { contentsOf, heldItem, stationItem } from "../items";
import { stationAt, type StationInstance, type TilePos } from "../level";
import { getPlayer, type MatchState, type Slot } from "../match";
import { quantizeFacing } from "../physics";
import type { Driver } from "./driver";
import { embersInSight, forecastOf, walkTicks } from "./forecast";
import { accessTiles, isWorkTile, STEPS, stationById } from "./kitchenMap";
import { maxPathWait, press, stepLimit, WALK_TICKS } from "./moves";
import { wayTo } from "./routes";

/** What burns, or will when the ember on its way lands. */
type Blaze =
  { kind: "station"; id: number; x: number; y: number } | { kind: "tile"; x: number; y: number };

/** The chef sprays from this far away at most: a little less than the extinguisher reaches. */
const SPRAY_DISTANCE = 1.9;
/** Turning to a fire and putting it out takes this long, and a whole round has this much to spare. */
const FIRE_TICKS = 110;
const SPARE_TICKS = 90;
/** What it costs, in ticks, when food burns with its station: about half a dish. */
const FOOD_LOSS_TICKS = 1500;
/** An ember this close to landing sends a waiting chef off the tile, in ticks. */
const DODGE_TICKS = 40;
/** The limit for one fire, the walk to it included. */
const PUT_OUT_TICKS = 2 * WALK_TICKS;
const FACE_NUDGE = 0.05;

function volcano(state: MatchState) {
  const env = state.env.find((e) => e.id === "eruption");
  return env?.id === "eruption" ? env : null;
}

function tileOf(state: MatchState, slot: Slot): TilePos {
  const p = getPlayer(state, slot);
  if (p === null) throw new Error(`firefighter: no player in slot ${slot}`);
  return { x: Math.floor(p.body.x), y: Math.floor(p.body.y) };
}

const isFlammable = (s: StationInstance | null): s is StationInstance =>
  s !== null && content().stationTypes[s.type].flammable;

/** The stations a fire at (x, y) can get to, from one to the next over those that burn. */
function reachOf(state: MatchState, { x, y }: TilePos): StationInstance[] {
  const seen = new Set<StationInstance>();
  const queue: TilePos[] = [{ x, y }];
  for (const at of queue) {
    for (const [dx, dy] of [[0, 0], ...STEPS] as const) {
      const s = stationAt(state.level, at.x + dx, at.y + dy);
      if (!isFlammable(s) || seen.has(s)) continue;
      seen.add(s);
      queue.push(s);
    }
  }
  return [...seen];
}

/**
 * Whether a fire at (x, y) can get to anything worth saving: to a board (every dish needs one) or to a
 * station with food, a plate or a pot on it. A counter that burns alone in its corner is left alone, as
 * a player would; so is the extinguisher, which can be taken out of a fire.
 */
function endangers(state: MatchState, at: TilePos): boolean {
  return reachOf(state, at).some((s) => {
    const item = stationItem(state, s.id);
    return s.type === "board" || (item !== null && item.kind !== "extinguisher");
  });
}

const blazeOf = (s: StationInstance): Blaze => ({ kind: "station", id: s.id, x: s.x, y: s.y });

/** The burning stations that would light this one again, were it alone put out; itself included. */
function firesAround(state: MatchState, s: StationInstance): Blaze[] {
  if (!isFlammable(s)) return [];
  return reachOf(state, s)
    .filter((n) => n.fire !== null)
    .map(blazeOf);
}

/** The fires to fight unasked: those that get to something worth saving before they burn out. */
export function dangers(state: MatchState): Blaze[] {
  const { floorFireSeconds, fireSpreadSeconds } = tuning();
  const found: Blaze[] = state.level.stations
    .filter((s) => s.fire !== null && endangers(state, s))
    .map(blazeOf);
  const env = volcano(state);
  if (env === null) return found;
  const lights = (t: TilePos): boolean =>
    STEPS.some(([dx, dy]) => {
      const s = stationAt(state.level, t.x + dx, t.y + dy);
      return isFlammable(s) && s.fire === null;
    }) && endangers(state, t);
  for (const f of env.fires) {
    const left = f.sinceTick + ticks(floorFireSeconds) - state.tick;
    const spreads = ticks(fireSpreadSeconds) - f.spreadTicks < left;
    if (spreads && lights(f)) found.push({ kind: "tile", x: f.x, y: f.y });
  }
  for (const e of embersInSight(state)) if (lights(e)) found.push({ kind: "tile", x: e.x, y: e.y });
  return found;
}

/** The stove or grill whose food burns first if nobody takes it off, and the ticks until then. */
function firstToBurn(state: MatchState): { station: StationInstance; ticks: number } | null {
  let first: { station: StationInstance; ticks: number } | null = null;
  for (const s of state.level.stations) {
    const item = stationItem(state, s.id);
    if (item === null || (s.type !== "stove" && s.type !== "grill")) continue;
    const inside = item.kind === "cookware" ? contentsOf(state, item) : [item];
    if (inside.length === 0 || inside.some((i) => i.state === "burnt")) continue;
    const via =
      item.kind === "cookware" ? content().cookware(item.def as CookwareId).method : "grill";
    let cooking = 0;
    for (const i of inside) {
      if (i.state === null || i.state === "cooked") continue;
      const seconds = transitionFor(content().ingredient(i.def), i.state, via)?.seconds ?? 0;
      cooking = Math.max(cooking, ticks(seconds) - (i.progressVia === via ? i.progressTicks : 0));
    }
    const left = cooking + ticks(tuning().burnSeconds) - item.burnTicks;
    if (first === null || left < first.ticks) first = { station: s, ticks: left };
  }
  return first;
}

/** Burnt food still on a stove or a grill: it lights the station again and again. */
export function burntOnHeat(state: MatchState): StationInstance | null {
  const isBurnt = (s: StationInstance): boolean => {
    const item = stationItem(state, s.id);
    if (item === null || (s.type !== "stove" && s.type !== "grill")) return false;
    return [item, ...contentsOf(state, item)].some((i) => i.state === "burnt");
  };
  return state.level.stations.find(isBurnt) ?? null;
}

const isIn = (tiles: readonly TilePos[]) => (x: number, y: number) =>
  tiles.some((t) => t.x === x && t.y === y);

/** The first thing that burns on the way to one of the goals, or null when a way is free. */
function blazeOnTheWay(state: MatchState, slot: Slot, goals: readonly TilePos[]): Blaze | null {
  const from = tileOf(state, slot);
  const f = forecastOf(state);
  const safe = goals.filter((t) => f.burnsFrom(t.x, t.y) === Infinity);
  if (wayTo(state, from, isIn(safe)) !== null) return null;
  // The chef's own tile counts as well: an ember may be on its way to where the chef has to stand.
  const through = wayTo(state, from, isIn(goals), true) ?? [];
  const at = through.find((t) => f.burnsFrom(t.x, t.y) !== Infinity);
  return at === undefined ? null : { kind: "tile", ...at };
}

/** What must be put out before the chef can work at the station: its own fire, or one in the way. */
function obstacle(state: MatchState, slot: Slot, stationId: number): Blaze | null {
  const s = stationById(state, stationId);
  if (s.fire !== null) return blazeOf(s);
  return blazeOnTheWay(state, slot, accessTiles(state, s));
}

/** The tiles from which a chef who turns to the blaze sprays it and nothing else. */
function sprayTiles(state: MatchState, at: Blaze): TilePos[] {
  const f = forecastOf(state);
  const stations = state.level.stations.filter((s) => s.fire !== null);
  const tiles = [...(volcano(state)?.fires ?? []), ...embersInSight(state)];
  const found: TilePos[] = [];
  for (let y = at.y - 2; y <= at.y + 2; y++) {
    for (let x = at.x - 2; x <= at.x + 2; x++) {
      const [dx, dy] = [at.x - x, at.y - y];
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d === 0 || d > SPRAY_DISTANCE || !isWorkTile(state, x, y)) continue;
      if (f.burnsFrom(x, y) !== Infinity) continue;
      const body = {
        ...{ x: x + 0.5, y: y + 0.5, vx: 0, vy: 0, facing: quantizeFacing(dx, dy) },
        ...{ dashTicks: 0, dashCooldownTicks: 0 },
      };
      const aim = findFireTarget(body, stations, tiles);
      if (aim !== null && isSame(aim, at)) found.push({ x, y });
    }
  }
  return found;
}

function isSame(aim: Blaze | NonNullable<ReturnType<typeof findFireTarget>>, b: Blaze): boolean {
  if (aim.kind === "station") return b.kind === "station" && b.id === aim.id;
  return b.kind === "tile" && b.x === aim.x && b.y === aim.y;
}

function burns(state: MatchState, b: Blaze): boolean {
  if (b.kind === "station") return stationById(state, b.id).fire !== null;
  return volcano(state)?.fires.some((f) => f.x === b.x && f.y === b.y) === true;
}

function isComing(state: MatchState, b: Blaze): boolean {
  return b.kind === "tile" && embersInSight(state).some((e) => e.x === b.x && e.y === b.y);
}

/** Steps off a tile on which an ember is about to land; true when it did something. */
export function dodge(d: Driver, slot: Slot): boolean {
  const { state } = d;
  const f = forecastOf(state);
  const here = tileOf(state, slot);
  if (f.burnsFrom(here.x, here.y) > state.tick + DODGE_TICKS) return false;
  const safe: TilePos[] = [];
  for (let y = 0; y < state.level.height; y++) {
    for (let x = 0; x < state.level.width; x++) {
      if (isWorkTile(state, x, y) && f.burnsFrom(x, y) === Infinity) safe.push({ x, y });
    }
  }
  return d.reachTiles(slot, () => safe, WALK_TICKS);
}

/** Waits (out of the way of the embers) until pred holds; throws, naming `step`, after maxTicks. */
export function waitCarefully(
  d: Driver,
  slot: Slot,
  pred: () => boolean,
  maxTicks: number,
  step: string,
): void {
  const limit = stepLimit(d, maxTicks, step);
  while (!pred()) {
    limit();
    if (!dodge(d, slot)) d.idle(1);
  }
}

/** The station nearest on foot among those the chef can walk to now, or null. */
export function nearestStation(
  state: MatchState,
  slot: Slot,
  ok: (s: StationInstance) => boolean,
): StationInstance | null {
  const f = forecastOf(state);
  const list = state.level.stations.filter(ok);
  const tilesOf = (s: StationInstance) =>
    accessTiles(state, s).filter((t) => f.burnsFrom(t.x, t.y) === Infinity);
  const way = wayTo(state, tileOf(state, slot), (x, y) => list.some((s) => isIn(tilesOf(s))(x, y)));
  const end = way?.at(-1);
  return end === undefined ? null : (list.find((s) => isIn(tilesOf(s))(end.x, end.y)) ?? null);
}

/** Where the chef can leave what it holds: a free counter or crate no fire is near. */
export function restingPlace(state: MatchState, slot: Slot): StationInstance | null {
  const risky = dangers(state);
  return nearestStation(
    state,
    slot,
    (s) =>
      (s.type === "counter" || s.type === "crate") &&
      s.itemId === null &&
      s.fire === null &&
      !risky.some((b) => Math.abs(b.x - s.x) + Math.abs(b.y - s.y) <= 1),
  );
}

/** Walks to the blaze and holds Space at it until it is out. False when no way leads there. */
function putOut(d: Driver, slot: Slot, b: Blaze): boolean {
  const { state } = d;
  const limit = stepLimit(d, PUT_OUT_TICKS, `put out the fire at (${b.x}, ${b.y})`);
  while (burns(state, b) || isComing(state, b)) {
    limit();
    if (!d.reachTiles(slot, () => sprayTiles(state, b), WALK_TICKS)) return false;
    const p = getPlayer(state, slot);
    if (p === null) return false;
    const [dx, dy] = [b.x + 0.5 - p.body.x, b.y + 0.5 - p.body.y];
    const len = Math.sqrt(dx * dx + dy * dy);
    d.step({ [slot]: { mx: (dx / len) * FACE_NUDGE, my: (dy / len) * FACE_NUDGE } });
    const env = volcano(state);
    const aimed = (): boolean => {
      const burning = state.level.stations.filter((s) => s.fire !== null);
      const aim = findFireTarget(p.body, burning, env?.fires ?? []);
      return aim !== null && isSame(aim, b);
    };
    while (isComing(state, b)) {
      limit();
      if (!dodge(d, slot)) d.idle(1);
    }
    while (burns(state, b) && aimed()) {
      limit();
      if (dodge(d, slot)) break;
      d.holdPrep(slot, 1);
    }
  }
  return true;
}

/** The ticks until the fire lights a station beside it, and what is lost then; null when it never will. */
function threat(state: MatchState, b: Blaze): { ticks: number; loss: number } | null {
  const { level } = state;
  const env = volcano(state);
  const spread = ticks(tuning().fireSpreadSeconds);
  const beside = STEPS.map(([dx, dy]) => stationAt(level, b.x + dx, b.y + dy)).filter(
    (s): s is StationInstance => isFlammable(s) && s.fire === null,
  );
  if (beside.length === 0) return null;
  const withFood = beside.some((s) => stationItem(state, s.id) !== null);
  const loss = withFood ? FOOD_LOSS_TICKS : FIRE_TICKS;
  if (b.kind === "station") {
    return { ticks: spread - (stationById(state, b.id).fire?.spreadTicks ?? 0), loss };
  }
  const ember = embersInSight(state).find((e) => e.x === b.x && e.y === b.y);
  if (ember !== undefined) return { ticks: ember.landTick - state.tick + spread, loss };
  const fire = env?.fires.find((f) => f.x === b.x && f.y === b.y);
  return fire === undefined ? null : { ticks: spread - fire.spreadTicks, loss };
}

/** The most fires for which every order is compared; more are taken nearest first. */
const MAX_COMPARED = 5;

/**
 * The order in which to put the fires out, from `from` on: as little as possible lit meanwhile, then the
 * shortest way. `ticks` is the time until the last one is out and `end` where the chef is then.
 */
function planRound(
  state: MatchState,
  from: TilePos,
  blazes: readonly Blaze[],
): { first: Blaze | null; ticks: number; end: TilePos } {
  const all = blazes.map((b) => ({
    b,
    isGoal: isIn(sprayTiles(state, b)),
    threat: threat(state, b),
    // An ember in the air can be put out only once it has landed.
    lands: b.kind === "station" ? 0 : forecastOf(state).burnsFrom(b.x, b.y) - state.tick,
  }));
  let best = { cost: Infinity, first: null as Blaze | null, ticks: Infinity, end: from };
  const go = (at: TilePos, time: number, lost: number, left: typeof all, first: Blaze | null) => {
    if (time + lost >= best.cost) return;
    if (left.length === 0) {
      best = { cost: time + lost, first, ticks: time, end: at };
      return;
    }
    const next = left
      .map((x) => ({ x, way: wayTo(state, at, x.isGoal) }))
      .sort((p, q) => {
        const far = (way: TilePos[] | null): number => way?.length ?? state.level.tiles.length + 1;
        return far(p.way) - far(q.way) || p.x.b.y - q.x.b.y || p.x.b.x - q.x.b.x;
      });
    for (const { x, way } of left.length > MAX_COMPARED ? next.slice(0, 1) : next) {
      const end = way?.at(-1);
      if (way === null || end === undefined) continue;
      const out = Math.max(time + walkTicks(way.length - 1), x.lands) + FIRE_TICKS;
      const late = x.threat !== null && out > x.threat.ticks ? x.threat.loss : 0;
      const others = left.filter((y) => y !== x);
      go(end, out, lost + late, others, first ?? x.b);
    }
  };
  go(from, 0, 0, all, null);
  return best;
}

/** Whether the chef can put out all of them and be back at the heat before any food burns. */
function hasTime(
  state: MatchState,
  slot: Slot,
  home: StationInstance | null,
  blazes: readonly Blaze[],
  spare = SPARE_TICKS,
): boolean {
  const first = firstToBurn(state);
  if (first === null) return true;
  if (home === null) return false;
  const walk = (from: TilePos, s: StationInstance) => {
    const way = wayTo(state, from, isIn(accessTiles(state, s)));
    return { ticks: way === null ? Infinity : walkTicks(way.length), end: way?.at(-1) ?? from };
  };
  // With the extinguisher already in hand the round starts here.
  const here = tileOf(state, slot);
  const inHand = heldItem(state, slot)?.kind === "extinguisher";
  const there = inHand ? { ticks: 0, end: here } : walk(here, home);
  const round = planRound(state, there.end, blazes);
  const back = walk(round.end, home);
  const need = there.ticks + round.ticks + back.ticks + walk(back.end, first.station).ticks;
  return need + spare < first.ticks;
}

/** The counter on which the extinguisher stands, or null while it stands nowhere. */
function homeOf(state: MatchState): StationInstance | null {
  const extinguisher = [...state.items.values()].find((i) => i.kind === "extinguisher");
  return extinguisher?.loc.kind === "onStation"
    ? stationById(state, extinguisher.loc.stationId)
    : null;
}

/** One round with the extinguisher: every danger, and what stands between the chef and the station. */
function fight(d: Driver, slot: Slot, stationId: number | null, step: string): boolean {
  const { state } = d;
  const limit = stepLimit(d, 2 * WALK_TICKS + maxPathWait(state), `${step}: put out the fires`);
  const wait = (): void => {
    limit();
    if (!dodge(d, slot)) d.idle(1);
  };
  const reach = (s: StationInstance): boolean => d.reachStation(slot, s.id, WALK_TICKS);
  const use = (s: StationInstance, what: string): void => {
    press(d, slot, s.id, `${step}: ${what}`);
  };

  const home = homeOf(state);
  if (home === null) return false;
  if (wayTo(state, tileOf(state, slot), isIn(accessTiles(state, home))) === null) return false;

  let put: StationInstance | null = null;
  if (heldItem(state, slot) !== null) {
    put = restingPlace(state, slot);
    if (put === null || !reach(put) || put.fire !== null) return false;
    use(put, "put down what it holds");
  }
  while (!reach(home)) wait(); // closed in without the extinguisher: until something burns out
  use(home, "take the extinguisher");

  for (;;) {
    limit();
    const wanted = dangers(state);
    for (const s of [stationId === null ? null : stationById(state, stationId), home, put]) {
      if (s === null) continue;
      const block = blazeOnTheWay(state, slot, accessTiles(state, s));
      if (block !== null) wanted.push(block);
      wanted.push(...firesAround(state, s).filter((b) => !wanted.some((w) => isSame(w, b))));
    }
    if (wanted.length === 0) {
      if (!reach(home) || home.fire !== null) continue; // it caught fire on the way: once more
      use(home, "bring the extinguisher back");
      break;
    }
    // What cannot be reached now may be behind another fire: then the nearest that can be.
    const from = tileOf(state, slot);
    let next = planRound(state, from, wanted).first;
    if (next === null) {
      const near = wanted.filter((b) => planRound(state, from, [b]).first !== null);
      next = planRound(state, from, near).first;
    }
    // A chef who only waits for the heat gives up in time for the food; the fires wait instead.
    const inVain = next === null || !hasTime(state, slot, home, [next]);
    if (stationId === null && inVain && hasTime(state, slot, home, [], 0)) {
      if (home.fire === null && reach(home) && home.fire === null) {
        use(home, "bring the extinguisher back");
        return true;
      }
    }
    if (next === null || !putOut(d, slot, next)) wait();
  }
  // With burnt food on the heat the dish is lost, and the food must come off first (bot.ts).
  if (put === null || burntOnHeat(state) !== null) return true;
  while (!reach(put)) if (!fight(d, slot, put.id, step)) wait();
  use(put, "pick up its things again");
  return true;
}

/**
 * Before the chef goes to the station (null: while it waits): fights the fires when it must or should,
 * and otherwise returns at once. Afterwards a way to the station is free and it does not burn.
 */
export function mindTheFires(d: Driver, slot: Slot, stationId: number | null, step: string): void {
  const { state } = d;
  if (volcano(state) === null && state.level.stations.every((s) => s.fire === null)) return;
  const limit = stepLimit(d, WALK_TICKS + maxPathWait(state), `${step}: get past the fires`);
  for (;;) {
    const must = stationId !== null && obstacle(state, slot, stationId) !== null;
    const risky = dangers(state);
    if (!must && (risky.length === 0 || !hasTime(state, slot, homeOf(state), risky))) return;
    limit();
    if (fight(d, slot, stationId, step)) continue;
    if (!must) return;
    if (!dodge(d, slot)) d.idle(1); // cannot get at the extinguisher: the fire burns out alone
  }
}
