import type { EnvSnap, ItemSnap, OrderSnap, Snapshot, StationSnap } from "@kc/shared";
import { KEYFRAME_EVERY_TICKS, SNAPSHOT_EVERY_TICKS } from "@kc/shared";
import { describe, expect, it } from "vitest";
import type { EnvRuntime } from "../environment";
import { createItem, destroyItem, isFreeFloorTile, moveItem, type Item } from "../items";
import { removePlayer, setPlayerConnected, tickMatch, type MatchState } from "../match";
import type { Order } from "../orders";
import { TICK_DT } from "../physics";
import { createRng, type Rng } from "../rng";
import { useFixtureContent } from "../testing/content";
import { stateDigest } from "../testing/digest";
import { LEVEL_OPEN } from "../testing/fixtures";
import { give, ingredientInit, putIn, putOnFloor } from "../testing/items";
import { newMatch } from "../testing/match";
import { feed, runTicks, startPlaying } from "../testing/run";
import { buildSnapshot, commitSnapshot } from "./build";
import { itemToSnap, stationToSnap } from "./convert";

useFixtureContent();

// LEVEL_KITCHEN: 26 stations; items 1 pot (stove 12), 2 pan (16), 3 steamer (18), 4 extinguisher
// (23); 7 plate stack (3 clean), 8 bowl stack (2 clean), 10 and 11 counters, 20 sink. Floor (2..7, 2).

const BASE_KEYS = ["tick", "full", "ack", "timeLeft", "score", "combo", "players"];

function order(s: MatchState, recipeId = "fried-rice", durationTicks = 3600): Order {
  const o: Order = {
    id: s.nextOrderId,
    recipeId,
    spawnTick: s.tick,
    durationTicks,
    expiresAtTick: s.tick + durationTicks,
  };
  s.nextOrderId += 1;
  s.orders.push(o);
  return o;
}

function gangplank(phase: number, sinceTick: number): EnvRuntime {
  return {
    id: "gangplank",
    def: { id: "gangplank", extendedSeconds: 10, retractedSeconds: 8, startsExtended: true },
    phase,
    sinceTick,
    tiles: [],
  };
}

function flying(x: number): Item["loc"] {
  return {
    kind: "flying",
    x,
    y: 2.5,
    dirX: 1,
    dirY: 0,
    travelled: 0,
    thrower: 0,
    lastFreeTile: null,
  };
}

/** A match whose cache holds the current state. */
function committed(s: MatchState = newMatch()): MatchState {
  commitSnapshot(s);
  return s;
}

describe("keyframes", () => {
  it("hold every item, station and order, env [], and no removedItems", () => {
    const s = newMatch();
    const rice = give(s, 0, ingredientInit("rice"));
    const o = order(s);
    const snap = buildSnapshot(s, 0, true);
    expect(Object.keys(snap)).toEqual([...BASE_KEYS, "items", "stations", "orders", "env"]);
    expect(snap.full).toBe(true);
    expect(snap.items?.map((i) => i.id)).toEqual([1, 2, 3, 4, rice.id]);
    expect(snap.items?.[4]).toEqual(itemToSnap(s, rice));
    expect(snap.stations).toEqual(s.level.stations.map((st) => stationToSnap(st)));
    expect(snap.stations).toHaveLength(26);
    expect(snap.orders).toEqual([{ id: o.id, recipeId: "fried-rice", timeLeft: 60, duration: 60 }]);
    expect(snap.env).toEqual([]);
    expect(snap).not.toHaveProperty("removedItems");
  });

  it("carry orders [] when there are none, and no removedItems even after a destroy", () => {
    const s = committed();
    destroyItem(s, 4);
    const snap = buildSnapshot(s, 1, true);
    expect(snap.orders).toEqual([]);
    expect(snap.items?.map((i) => i.id)).toEqual([1, 2, 3]);
    expect(snap).not.toHaveProperty("removedItems");
  });

  it("carry the environment", () => {
    const s = newMatch();
    s.env.push(gangplank(1, 900));
    expect(buildSnapshot(s, 0, true).env).toEqual([{ id: "gangplank", phase: 1, since: 900 }]);
  });

  it("list present players in slot order; ack is the slot's ackSeq, 0 for a slot not in the match", () => {
    const s = newMatch({ slots: [3, 0, 2] });
    startPlaying(s);
    feed(s, 2, { mx: 1 });
    feed(s, 2, { mx: 1 });
    runTicks(s, 2);
    expect(buildSnapshot(s, 2, true).ack).toBe(2);
    expect(buildSnapshot(s, 0, true).ack).toBe(0);
    expect(buildSnapshot(s, 1, true).ack).toBe(0);
    expect(buildSnapshot(s, 1, true).players.map((p) => p.slot)).toEqual([0, 2, 3]);
    removePlayer(s, 2);
    expect(buildSnapshot(s, 0, true).players.map((p) => p.slot)).toEqual([0, 3]);
    setPlayerConnected(s, 3, false);
    expect(buildSnapshot(s, 0, true).players.map((p) => p.slot)).toEqual([0, 3]);
  });

  it("copy score and combo", () => {
    const s = newMatch();
    s.scoring.score = 42;
    s.scoring.combo = 3;
    const snap = buildSnapshot(s, 0, true);
    expect([snap.score, snap.combo]).toEqual([42, 3]);
  });
});

describe("timeLeft", () => {
  it("is the full duration during the countdown, (endsAtTick − tick)/60 while playing, 0 once finished", () => {
    const s = newMatch();
    expect(buildSnapshot(s, 0, true).timeLeft).toBe(240);
    runTicks(s, 100);
    expect(buildSnapshot(s, 0, false).timeLeft).toBe(240);
    startPlaying(s);
    expect(buildSnapshot(s, 0, true).timeLeft).toBe(240);
    runTicks(s, 7); // 14393 ticks = 239.883 s
    expect(buildSnapshot(s, 0, true).timeLeft).toBe(239.9);
    runTicks(s, 3); // 14390 ticks
    expect(buildSnapshot(s, 0, true).timeLeft).toBe(239.8);

    const open = newMatch({ level: LEVEL_OPEN });
    while (open.phase !== "finished") tickMatch(open, TICK_DT);
    expect(open.tick).toBe(open.endsAtTick);
    expect(buildSnapshot(open, 0, true).timeLeft).toBe(0);
  });
});

describe("deltas", () => {
  it("with nothing changed since the commit carry no items, stations, orders or env", () => {
    const s = newMatch();
    order(s);
    s.env.push(gangplank(0, 181));
    commitSnapshot(s);
    const snap = buildSnapshot(s, 0, false);
    expect(Object.keys(snap)).toEqual(BASE_KEYS);
    expect(snap.full).toBe(false);
  });

  it("against an empty cache carry every item and station", () => {
    const s = newMatch();
    const snap = buildSnapshot(s, 0, false);
    expect(snap.items?.map((i) => i.id)).toEqual([1, 2, 3, 4]);
    expect(snap.stations).toHaveLength(26);
  });

  it("moving one item → items holds exactly that item; destroying it → removedItems, gone after a commit", () => {
    const s = committed();
    moveItem(s, 4, { kind: "held", slot: 1 });
    const moved = buildSnapshot(s, 0, false);
    expect(moved.items).toEqual([{ id: 4, def: "extinguisher", loc: { t: "held", slot: 1 } }]);
    expect(moved).not.toHaveProperty("removedItems");
    expect(moved).not.toHaveProperty("stations"); // a station's item is not in its wire form
    commitSnapshot(s);

    destroyItem(s, 4);
    const destroyed = buildSnapshot(s, 0, false);
    expect(destroyed.removedItems).toEqual([4]);
    expect(destroyed).not.toHaveProperty("items");
    commitSnapshot(s);
    expect(s.snapshot.removedItems).toEqual([]);
    expect(s.snapshot.items.has(4)).toBe(false);
    expect(buildSnapshot(s, 0, false)).not.toHaveProperty("removedItems");
  });

  it("removedItems is a copy of the cache list", () => {
    const s = committed();
    destroyItem(s, 4);
    const snap = buildSnapshot(s, 0, false);
    expect(snap.removedItems).not.toBe(s.snapshot.removedItems);
    snap.removedItems?.push(99);
    expect(s.snapshot.removedItems).toEqual([4]);
  });

  it("a new item is dirty; an item taken out of a pot also re-sends the sibling whose index shifted", () => {
    const s = committed();
    const a = putIn(s, 1, ingredientInit("rice"));
    const b = putIn(s, 1, ingredientInit("carrot", "chopped"));
    expect(buildSnapshot(s, 0, false).items?.map((i) => i.id)).toEqual([a.id, b.id]);
    commitSnapshot(s);
    moveItem(s, a.id, { kind: "held", slot: 0 });
    const snap = buildSnapshot(s, 0, false);
    expect(snap.items).toEqual([
      { id: a.id, def: "rice", state: "raw", loc: { t: "held", slot: 0 } },
      { id: b.id, def: "carrot", state: "chopped", loc: { t: "in", item: 1, index: 0 } },
    ]);
  });

  it("a field change (progress) makes the item dirty; a change below the wire's resolution does not", () => {
    const s = newMatch();
    const carrot = putOnFloor(s, 3, 2, ingredientInit("carrot"), {
      progressVia: "chop",
      progressTicks: 1,
    });
    commitSnapshot(s);
    carrot.progressTicks = 1.5; // still progress 1
    expect(buildSnapshot(s, 0, false)).not.toHaveProperty("items");
    carrot.progressTicks = 2; // progress 2
    expect(buildSnapshot(s, 0, false).items?.map((i) => i.progress)).toEqual([2]);
  });

  it("a flying item appears in consecutive deltas even with no change", () => {
    const s = newMatch();
    const egg = createItem(s, { ...ingredientInit("egg"), loc: flying(3.5) });
    commitSnapshot(s);
    for (let i = 0; i < 3; i++) {
      const snap = buildSnapshot(s, 0, false);
      expect(snap.items?.map((it) => it.id)).toEqual([egg.id]);
      commitSnapshot(s);
    }
  });

  it("changing a station's clean count → only that station", () => {
    const s = committed();
    const stack = s.level.stations[6];
    if (stack === undefined) throw new Error("no station 7");
    stack.clean -= 1;
    const snap = buildSnapshot(s, 0, false);
    expect(snap.stations).toEqual([{ id: 7, plates: 2 }]);
    expect(snap).not.toHaveProperty("items");
  });

  it("pushing an order → the full orders list; removing the last → orders []", () => {
    const s = newMatch();
    const first = order(s);
    commitSnapshot(s);
    s.tick = 60;
    expect(buildSnapshot(s, 0, false)).not.toHaveProperty("orders"); // timeLeft changes alone don't resend
    const second = order(s, "banh-mi", 1200);
    expect(buildSnapshot(s, 0, false).orders).toEqual([
      { id: first.id, recipeId: "fried-rice", timeLeft: 59, duration: 60 },
      { id: second.id, recipeId: "banh-mi", timeLeft: 20, duration: 20 },
    ]);
    commitSnapshot(s);
    s.orders.length = 0;
    expect(buildSnapshot(s, 0, false).orders).toEqual([]);
    commitSnapshot(s);
    expect(buildSnapshot(s, 0, false)).not.toHaveProperty("orders");
  });

  it("an environment phase change → the full env list", () => {
    const s = newMatch();
    s.env.push(gangplank(0, 181));
    commitSnapshot(s);
    const env = s.env[0];
    if (env === undefined) throw new Error("no env");
    env.phase = 1;
    env.sinceTick = 781;
    expect(buildSnapshot(s, 0, false).env).toEqual([{ id: "gangplank", phase: 1, since: 781 }]);
    commitSnapshot(s);
    expect(buildSnapshot(s, 0, false)).not.toHaveProperty("env");
  });

  it("buildSnapshot leaves the state (and its cache) unchanged", () => {
    const s = newMatch();
    startPlaying(s);
    give(s, 0, ingredientInit("rice"));
    createItem(s, { ...ingredientInit("egg"), loc: flying(4.25) });
    order(s);
    commitSnapshot(s);
    destroyItem(s, 4);
    moveItem(s, 1, { kind: "held", slot: 1 });
    const before = stateDigest(s);
    for (const slot of [0, 1, 2]) {
      buildSnapshot(s, slot, false);
      buildSnapshot(s, slot, true);
    }
    expect(stateDigest(s)).toBe(before);
  });

  it("two slots get the same delta except for ack and the own-player fields", () => {
    const s = newMatch();
    startPlaying(s);
    feed(s, 0, { mx: 1, my: 1 });
    feed(s, 1, { mx: -1 });
    feed(s, 1, { mx: -1, dash: true });
    runTicks(s, 2);
    commitSnapshot(s);
    feed(s, 1, { mx: -1 });
    runTicks(s, 1);
    moveItem(s, 4, { kind: "held", slot: 0 });
    destroyItem(s, 2);
    order(s);
    const a = buildSnapshot(s, 0, false);
    const b = buildSnapshot(s, 1, false);
    expect([a.ack, b.ack]).toEqual([1, 3]);
    const strip = (snap: Snapshot): Snapshot => ({
      ...snap,
      ack: 0,
      // A chef's own entry has its place unrounded.
      players: snap.players.map(({ slot, x, y, facing, flags }) => ({
        slot,
        x: Math.round(x),
        y: Math.round(y),
        facing,
        flags,
      })),
    });
    expect(strip(a)).toEqual(strip(b));
    expect(a.players[0]).toHaveProperty("vx");
    expect(a.players[1]).not.toHaveProperty("vx");
    expect(b.players[1]).toHaveProperty("vx");
    expect(b.players[0]).not.toHaveProperty("vx");
  });
});

// ---- the broadcast rhythm keeps a client in sync ----------------------------------------------

/** A client's tables (contracts §4.3), rebuilt from snapshots alone. */
interface ClientStore {
  items: Map<number, ItemSnap>;
  stations: Map<number, StationSnap>;
  orders: OrderSnap[];
  env: Map<string, EnvSnap>;
}

function applySnap(c: ClientStore, snap: Snapshot): void {
  if (snap.full) c.items.clear();
  for (const id of snap.removedItems ?? []) c.items.delete(id);
  for (const item of snap.items ?? []) c.items.set(item.id, item);
  for (const st of snap.stations ?? []) c.stations.set(st.id, st);
  if (snap.orders !== undefined) c.orders = snap.orders;
  for (const e of snap.env ?? []) c.env.set(e.id, e);
}

function sorted<T extends { id: number }>(m: Map<number, T>): T[] {
  return [...m.values()].sort((a, b) => a.id - b.id);
}

/** One random change of the kind the simulation makes. */
function mutate(s: MatchState, rng: Rng): void {
  const items = [...s.items.values()];
  const pick = items[rng.int(Math.max(1, items.length))];
  const free = (): { tx: number; ty: number } | null => {
    for (let n = 0; n < 8; n++) {
      const tx = 1 + rng.int(8);
      const ty = 2 + rng.int(4);
      if (isFreeFloorTile(s, tx, ty)) return { tx, ty };
    }
    return null;
  };
  switch (rng.int(9)) {
    case 0: {
      const at = free();
      if (at !== null)
        createItem(s, { ...ingredientInit("rice"), loc: { kind: "onFloor", ...at } });
      break;
    }
    case 1:
      if (pick !== undefined && pick.loc.kind !== "inContainer") destroyItem(s, pick.id);
      break;
    case 2: {
      const at = free();
      if (pick === undefined) break;
      if (rng.int(3) === 0) moveItem(s, pick.id, { kind: "held", slot: rng.int(2) === 0 ? 0 : 1 });
      else if (at !== null && pick.loc.kind !== "onFloor") {
        moveItem(s, pick.id, { kind: "onFloor", ...at });
      }
      break;
    }
    case 3:
      if (pick !== undefined && pick.kind === "ingredient") {
        pick.progressVia = "boil";
        pick.progressTicks = rng.int(600);
      } else if (pick !== undefined && pick.kind === "cookware") {
        pick.burnTicks = rng.int(600);
      }
      break;
    case 4: {
      const pot = s.items.get(1);
      if (pot !== undefined && pot.contents.length < 4) putIn(s, 1, ingredientInit("egg"));
      else if (pot !== undefined && pot.contents[0] !== undefined) destroyItem(s, pot.contents[0]);
      break;
    }
    case 5: {
      const st = s.level.stations[rng.int(s.level.stations.length)];
      if (st !== undefined) {
        st.clean = rng.int(3);
        st.dirtyPlates = rng.int(3);
        st.workTicks = rng.int(150);
        st.fire = rng.int(4) === 0 ? { spreadTicks: 0, sprayTicks: rng.int(90) } : null;
      }
      break;
    }
    case 6:
      if (rng.int(2) === 0) order(s, "fried-rice", 600 + rng.int(3000));
      else s.orders.shift();
      break;
    case 7: {
      const env = s.env[0];
      if (env !== undefined) {
        env.phase = 1 - env.phase;
        env.sinceTick = s.tick;
      }
      break;
    }
    default: {
      const at = free();
      if (at !== null && rng.int(2) === 0) {
        createItem(s, { ...ingredientInit("egg"), loc: flying(at.tx + 0.5) });
      } else {
        for (const it of s.items.values()) {
          if (it.loc.kind === "flying") it.loc = { ...it.loc, x: it.loc.x + 0.13 };
        }
      }
    }
  }
}

describe("the broadcast rhythm", () => {
  it.each([1, 2, 3])(
    "keeps a client that applies every broadcast equal to a fresh keyframe (seed %i)",
    (seed) => {
      const s = newMatch({ slots: [0, 1, 2] });
      s.env.push(gangplank(0, s.startsAtTick));
      const rng = createRng(seed);
      const clients: ClientStore[] = [0, 1].map(() => ({
        items: new Map(),
        stations: new Map(),
        orders: [],
        env: new Map(),
      }));
      // match:start keyframes: built full, not committed.
      for (const [slot, c] of clients.entries()) applySnap(c, buildSnapshot(s, slot, true));
      let broadcasts = 0;
      while (s.tick < 900) {
        tickMatch(s, TICK_DT);
        for (let n = rng.int(3); n > 0; n--) {
          try {
            mutate(s, rng);
          } catch {
            // The store refused the change (e.g. that item cannot lie on the floor); nothing changed.
          }
        }
        if (s.tick % SNAPSHOT_EVERY_TICKS !== 0) continue;
        const full = s.tick % KEYFRAME_EVERY_TICKS === 0;
        for (const [slot, c] of clients.entries()) applySnap(c, buildSnapshot(s, slot, full));
        commitSnapshot(s);
        broadcasts += 1;
        const truth = buildSnapshot(s, 2, true); // a rejoin keyframe: not committed
        for (const c of clients) {
          expect(sorted(c.items)).toEqual(truth.items);
          expect(sorted(c.stations)).toEqual(truth.stations);
          // Order timers count down on the client; only the list itself is re-sent.
          const list = (os: readonly OrderSnap[] | undefined) =>
            (os ?? []).map((o) => [o.id, o.recipeId, o.duration]);
          expect(list(c.orders)).toEqual(list(truth.orders));
          expect([...c.env.values()]).toEqual(truth.env);
        }
      }
      expect(broadcasts).toBe(300);
    },
  );
});
