// The standing item property test: seeded random sequences of valid and invalid item operations on
// a 4-player LEVEL_KITCHEN match. After every step the invariants hold, and the live ids are
// exactly those a model of the operations predicts, so an item is never duplicated or lost. A
// failure names the seed and the step; replay it with SEEDS = [seed].
import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { removePlayer, type MatchState, type Slot } from "../match";
import { createRng, type Rng } from "../rng";
import { useFixtureContent } from "../testing/content";
import { FIXTURE_COOKWARE, FIXTURE_STATION_TYPES, LEVEL_KITCHEN } from "../testing/fixtures";
import { newMatch } from "../testing/match";
import { putDownForChef } from "./counters";
import { loseToWater } from "./floor";
import { checkInvariants } from "./invariants";
import { createItem, destroyItem, moveItem } from "./store";
import type { Item, ItemLocation } from "./types";

useFixtureContent();

const SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
const STEPS = 1500;
const SLOTS: Slot[] = [0, 1, 2, 3];
const INGREDIENTS = ["rice", "egg", "carrot", "onion", "pork", "bread", "cucumber"];
/** This often new food is ready: grilled bread, which can hold fillings, and chopped fillings. */
const READY = 0.75;
const PLATE_STACK = 7;
const RESPAWN_TICKS = 180; // FIXTURE_TUNING.equipmentRespawnSeconds 3 × 60

// ---- the rules, restated independently of items/ -----------------------------------------------

const CAPACITY = new Map(FIXTURE_COOKWARE.map((c) => [c.id as string, c.capacity]));

/** Free, and of a type that holds items; a stack holds only its own kind of dish, when it has no clean one left. */
function holdsItem(s: MatchState, stationId: number, item: Food): boolean {
  const st = s.level.stations.find((x) => x.id === stationId);
  if (st === undefined || !FIXTURE_STATION_TYPES[st.type].holdsItem || st.itemId !== null) {
    return false;
  }
  const own = st.type === "plate-stack" ? "plate" : st.type === "bowl-stack" ? "bowl" : null;
  return own === null || (item.kind === "container" && item.def === own && st.clean === 0);
}

const onStack = (s: MatchState, item: Item | undefined): boolean =>
  item?.loc.kind === "onStation" &&
  s.level.stations[item.loc.stationId - 1]?.type.endsWith("-stack") === true;

/** `item` is the only food in a dish on a stack station: without it the dish would be a clean one of the stack. */
function onlyFoodOnStack(s: MatchState, item: Item): boolean {
  const dish = item.loc.kind === "inContainer" ? s.items.get(item.loc.containerId) : undefined;
  return dish?.contents.length === 1 && onStack(s, dish);
}

/** The move would bring a dish without food onto a stack station. No press of a key does that. */
function emptyOntoStack(s: MatchState, item: Item, to: ItemLocation): boolean {
  const type = to.kind === "onStation" ? s.level.stations[to.stationId - 1]?.type : undefined;
  return (
    item.kind === "container" && item.contents.length === 0 && type?.endsWith("-stack") === true
  );
}

function freeFloor(s: MatchState, tx: number, ty: number): boolean {
  const { width, height, tiles, stationIdAt } = s.level;
  if (!Number.isInteger(tx) || !Number.isInteger(ty)) return false;
  if (tx < 0 || ty < 0 || tx >= width || ty >= height) return false;
  const i = ty * width + tx;
  if (tiles[i] !== "floor" || stationIdAt[i] !== 0) return false;
  for (const it of s.items.values()) {
    if (it.loc.kind === "onFloor" && it.loc.tx === tx && it.loc.ty === ty) return false;
  }
  return true;
}

/** Grilled bread that lies somewhere or is held, with room (at most 3) for `filling`, ready and not in it yet. */
function breadWithRoom(s: MatchState, item: Item, filling: Food): boolean {
  return (
    (filling.state === "chopped" || filling.state === "cooked") &&
    item.contents.every((c) => s.items.get(c)?.def !== filling.def) &&
    item.def === "bread" &&
    item.state === "cooked" &&
    item.contents.length < 3 &&
    item.loc.kind !== "inContainer" &&
    item.loc.kind !== "flying"
  );
}

type Food = Pick<Item, "kind" | "def" | "state">;

/** May `item` (id `selfId`, null when new) be put at `to`? */
function legalPlace(s: MatchState, item: Food, selfId: number | null, to: ItemLocation): boolean {
  // Bread with fillings goes neither into anything nor through the air.
  const { kind } = item;
  const inside =
    kind === "ingredient" && selfId !== null ? s.items.get(selfId)?.contents.length : 0;
  if ((inside ?? 0) > 0 && (to.kind === "inContainer" || to.kind === "flying")) return false;
  switch (to.kind) {
    case "held": {
      const p = s.players.find((q) => q.slot === to.slot);
      return p !== undefined && p.present && p.heldItemId === null;
    }
    case "onStation":
      return holdsItem(s, to.stationId, item);
    case "inContainer": {
      const parent = s.items.get(to.containerId);
      if (parent === undefined || parent.id === selfId || kind !== "ingredient") return false;
      if (parent.kind === "container" || breadWithRoom(s, parent, item)) return true;
      return parent.kind === "cookware" && parent.contents.length < (CAPACITY.get(parent.def) ?? 0);
    }
    case "onFloor":
      return freeFloor(s, to.tx, to.ty);
    case "flying": {
      const nums = [to.x, to.y, to.dirX, to.dirY, to.travelled, to.thrower];
      return nums.every(Number.isFinite) && s.players.some((p) => p.slot === to.thrower);
    }
  }
}

function sameLoc(a: ItemLocation, b: ItemLocation): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// ---- random choices --------------------------------------------------------------------------------

function pick<T>(rng: Rng, list: readonly T[]): T | undefined {
  return list.length === 0 ? undefined : list[rng.int(list.length)];
}

/** A random destination: valid and invalid ones of every location kind. */
function randomLoc(s: MatchState, rng: Rng): ItemLocation {
  const { width, height } = s.level;
  switch (rng.int(5)) {
    case 0:
      return { kind: "held", slot: SLOTS[rng.int(4)] ?? 0 };
    case 1:
      return { kind: "onStation", stationId: rng.int(s.level.stations.length + 2) };
    case 2: {
      const breads = [...s.items.values()].filter((i) => i.def === "bread").map((i) => i.id);
      if (breads.length > 0 && rng.int(3) === 0) {
        return { kind: "inContainer", containerId: pick(rng, breads) ?? 0 };
      }
      const ids = [...s.items.keys(), s.nextItemId + 3];
      return { kind: "inContainer", containerId: pick(rng, ids) ?? 0 };
    }
    case 3:
      return { kind: "onFloor", tx: rng.int(width + 2) - 1, ty: rng.int(height + 2) - 1 };
    default: {
      const bad = rng.int(10) === 0 ? [Number.NaN, Number.POSITIVE_INFINITY][rng.int(2)] : null;
      const loc: ItemLocation = {
        kind: "flying",
        x: rng.next() * width,
        y: rng.next() * height,
        dirX: 1,
        dirY: 0,
        travelled: rng.next() * 5,
        thrower: SLOTS[rng.int(4)] ?? 0,
      };
      if (bad !== null && bad !== undefined) loc.y = bad;
      return loc;
    }
  }
}

/** The ids an item takes with it when destroyed: itself, then its contents, in pre-order. */
function subtreeIds(s: MatchState, id: number): number[] {
  const it = s.items.get(id);
  if (it === undefined) return [];
  return [id, ...it.contents.flatMap((c) => subtreeIds(s, c))];
}

// ---- the run ---------------------------------------------------------------------------------------

/**
 * Everything stateDigest covers except the deep-frozen fixtures (level definition, menu recipes,
 * profile: no operation can change them, a write would throw) and the rng, as native JSON with the
 * Maps and the typed array turned into lists. stateHash took over 6 s for the 22 000 rejected
 * steps; this takes well under one. JSON spells NaN as null, so a NaN written into a null field
 * would slip past it; item positions are also checked finite by checkInvariants after every step.
 */
function fingerprint(s: MatchState): string {
  const { level, snapshot } = s;
  return JSON.stringify({
    ...s,
    rng: null,
    menu: null,
    profile: null,
    items: [...s.items],
    level: { ...level, def: null, world: null, solid: Array.from(level.world.solid) },
    snapshot: { ...snapshot, items: [...snapshot.items], stations: [...snapshot.stations] },
  });
}

/** Bread that has held fillings at the end of a step, over all sequences. */
let filledSteps = 0;

interface Model {
  live: number[]; // ascending
  removed: number[];
  respawns: number;
}

function forget(model: Model, ids: number[]): void {
  model.live = model.live.filter((id) => !ids.includes(id));
  model.removed.push(...ids);
}

/** One operation: what it is, and whether the rules allow it. */
interface Op {
  desc: string;
  legal: boolean;
  run: () => void;
  /** Checks the outcome and updates the model after a successful run; `at` names the step. */
  after: (at: string) => void;
}

function nextOp(s: MatchState, rng: Rng, model: Model): Op | null {
  const r = rng.int(1000);
  const items = [...s.items.values()];
  if (r < 400) {
    const item = pick(rng, items);
    const to = randomLoc(s, rng);
    if (item === undefined || onlyFoodOnStack(s, item) || emptyOntoStack(s, item, to)) return null;
    const legal = !sameLoc(item.loc, to) && legalPlace(s, item, item.id, to);
    return {
      desc: `move ${item.id} ${JSON.stringify(to)}`,
      legal,
      run: () => moveItem(s, item.id, to),
      after: () => undefined,
    };
  }
  if (r < 600) {
    const def = pick(rng, INGREDIENTS) ?? "rice";
    const state = rng.next() >= READY ? "raw" : def === "bread" ? "cooked" : "chopped";
    const loc = randomLoc(s, rng);
    const id = s.nextItemId;
    return {
      desc: `create ${def} ${JSON.stringify(loc)}`,
      legal: legalPlace(s, { kind: "ingredient", def, state }, null, loc),
      run: () => createItem(s, { kind: "ingredient", def, state, loc }),
      after: () => model.live.push(id),
    };
  }
  if (r < 700) {
    const item = pick(
      rng,
      items.filter((i) => i.kind === "ingredient" && !onlyFoodOnStack(s, i)),
    );
    if (item === undefined) return null;
    const ids = subtreeIds(s, item.id);
    return {
      desc: `destroy ${item.id}`,
      legal: true,
      run: () => destroyItem(s, item.id),
      after: () => forget(model, ids),
    };
  }
  if (r < 800) {
    const item = pick(
      rng,
      items.filter((i) => i.loc.kind !== "inContainer"),
    );
    if (item === undefined) return null;
    const ids = subtreeIds(s, item.id);
    const respawn = item.kind !== "ingredient";
    return {
      desc: `loseToWater ${item.id}`,
      legal: true,
      run: () => loseToWater(s, item.id),
      after: (at) => {
        forget(model, ids);
        if (respawn) {
          model.respawns += 1;
          const expected = {
            def: item.def,
            homeStationId: item.home,
            atTick: s.tick + RESPAWN_TICKS,
          };
          expect(s.pendingRespawns.at(-1), `${at}: the respawn`).toMatchObject(expected);
        }
      },
    };
  }
  if (r < 900) {
    const p = pick(
      rng,
      s.players.filter((q) => q.present && q.heldItemId === null),
    );
    const stack = s.level.stations[PLATE_STACK - 1];
    if (p === undefined || stack === undefined || stack.clean < 1) return null;
    const id = s.nextItemId;
    return {
      desc: `take a plate into slot ${p.slot}`,
      legal: true,
      run: () => {
        stack.clean -= 1;
        createItem(s, {
          kind: "container",
          def: "plate",
          loc: { kind: "held", slot: p.slot },
          home: PLATE_STACK,
        });
      },
      after: () => model.live.push(id),
    };
  }
  if (r < 970) {
    // A tick, and one chef moved to a random tile centre (possibly inside a wall or station).
    const p = pick(rng, s.players);
    const x = rng.int(s.level.width) + 0.5;
    const y = rng.int(s.level.height) + 0.5;
    return {
      desc: `tick, slot ${p?.slot} to (${x},${y})`,
      legal: true,
      run: () => {
        s.tick += 1;
        if (p !== undefined) {
          p.body.x = x;
          p.body.y = y;
        }
      },
      after: () => undefined,
    };
  }
  // The hands emptied onto a counter (putDownForChef) or, rarely, a leave (removePlayer does it first).
  const slot = SLOTS[rng.int(4)] ?? 0;
  const held = s.players.find((q) => q.slot === slot)?.heldItemId ?? null;
  const heldKind = held === null ? null : (s.items.get(held)?.kind ?? null);
  const ids = held === null ? [] : subtreeIds(s, held);
  const remove = r >= 998;
  const events: GameEvent[] = [];
  return {
    desc: `${remove ? "removePlayer" : "putDownForChef"} ${slot}`,
    legal: true,
    run: () => {
      if (remove) {
        const queued = s.pendingEvents.length;
        removePlayer(s, slot);
        events.push(...s.pendingEvents.slice(queued).filter((e) => e.e === "place"));
      } else {
        putDownForChef(s, slot, events);
      }
    },
    after: (at) => {
      if (held !== null && s.items.has(held)) {
        expect(events, `${at}: put down`).toEqual([{ e: "place", slot, itemId: held }]);
        const loc = s.items.get(held)?.loc;
        const type = loc?.kind === "onStation" ? s.level.stations[loc.stationId - 1]?.type : null;
        expect(type, `${at}: on a counter`).toBe("counter");
        return;
      }
      expect(events, `${at}: no place event`).toEqual([]);
      if (held === null) return;
      forget(model, ids); // no free counter: lost to the water
      if (heldKind !== "ingredient") model.respawns += 1;
    },
  };
}

function runSequence(seed: number): { legal: number; illegal: number } {
  const s = newMatch({ level: LEVEL_KITCHEN, slots: SLOTS, seed });
  const rng = createRng(seed);
  const model: Model = { live: [...s.items.keys()], removed: [], respawns: 0 };
  expect([s.level.def, s.profile, ...s.menu].every((x) => Object.isFrozen(x))).toBe(true);
  const counts = { legal: 0, illegal: 0 };
  for (let step = 0; step < STEPS;) {
    const op = nextOp(s, rng, model);
    if (op === null) continue; // nothing to pick (no item of that kind, no free hand or plate)
    const at = `seed ${seed} step ${step}: ${op.desc}`;
    step += 1;
    const before = op.legal ? "" : fingerprint(s);
    let threw: unknown = null;
    try {
      op.run();
    } catch (e) {
      threw = e;
    }
    if (op.legal) {
      expect(threw, `${at}: a legal operation threw`).toBeNull();
      counts.legal += 1;
      op.after(at);
    } else {
      expect(threw, `${at}: an illegal operation succeeded`).toBeInstanceOf(Error);
      const after = fingerprint(s);
      if (after !== before)
        expect(after, `${at}: a rejected operation changed the state`).toBe(before);
      counts.illegal += 1;
    }
    const problems = checkInvariants(s);
    if (problems.length > 0) expect(problems, `${at}: invariants`).toEqual([]);
    if ([...s.items.values()].some((i) => i.def === "bread" && i.contents.length > 0)) {
      filledSteps += 1;
    }
    const ids = [...s.items.keys()];
    if (ids.join() !== model.live.join()) {
      expect(ids, `${at}: live ids (an item was duplicated or lost)`).toEqual(model.live);
    }
    if (s.snapshot.removedItems.join() !== model.removed.join()) {
      expect(s.snapshot.removedItems, `${at}: removedItems`).toEqual(model.removed);
    }
    if (s.pendingRespawns.length !== model.respawns) {
      expect(s.pendingRespawns.length, `${at}: pending respawns`).toBe(model.respawns);
    }
  }
  return counts;
}

describe("the fingerprint used for rejected operations", () => {
  it("sees a change anywhere outside the frozen fixtures", () => {
    const s = newMatch({ level: LEVEL_KITCHEN, slots: SLOTS });
    const base = fingerprint(s);
    const changes: ((t: MatchState) => void)[] = [
      (t) => (t.nextItemId += 1),
      (t) => (t.tick += 1),
      (t) => t.snapshot.removedItems.push(1),
      (t) => t.pendingRespawns.push({ def: "pot", homeStationId: 12, atTick: 1, dirty: null }),
      (t) => (t.level.world.solid[0] = 0),
      (t) => {
        const st = t.level.stations[6];
        if (st !== undefined) st.clean -= 1;
      },
      (t) => {
        const p = t.players[3];
        if (p !== undefined) p.heldItemId = 1;
      },
      (t) => {
        const pot = t.items.get(1);
        if (pot !== undefined) pot.contents.push(9);
      },
      (t) => t.items.delete(4),
    ];
    for (const change of changes) {
      const t = newMatch({ level: LEVEL_KITCHEN, slots: SLOTS });
      change(t);
      expect(fingerprint(t)).not.toBe(base);
    }
  });
});

describe("item store property test", () => {
  it.each(SEEDS)(`seed %i: ${STEPS} random operations never duplicate or lose an item`, (seed) => {
    const { legal, illegal } = runSequence(seed);
    // Both outcomes are exercised in every sequence.
    expect(legal).toBeGreaterThan(200);
    expect(illegal).toBeGreaterThan(200);
  });

  it("had bread with fillings in these sequences", () => {
    expect(filledSteps).toBeGreaterThan(300);
  });
});
