import type { LevelDef } from "@kc/game-content";
import { INPUT_CREDITS_MAX } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { createRng } from "../rng";
import { useFixtureContent } from "../testing/content";
import { LEVEL_KITCHEN, LEVEL_OPEN, LEVEL_WATER, withLevel } from "../testing/fixtures";
import { createMatch } from "./create";
import type { MatchPlayerInit, MatchState, Slot } from "./types";

useFixtureContent();

/** A deep copy of plain JSON data (the package's lib has no structuredClone). */
function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function roster(slots: number[]): MatchPlayerInit[] {
  return slots.map((s) => ({
    slot: s as Slot,
    userId: `u${s}`,
    chefId: "tomato",
    displayName: `P${s}`,
  }));
}

function make(level: LevelDef, slots: number[], seed = 1): MatchState {
  return createMatch({ matchId: "m", level, players: roster(slots), seed });
}

/** A deep-frozen structured clone, so a write anywhere inside it throws (ES modules are strict). */
function frozenCopy<T>(value: T): T {
  const copy = clone(value);
  const freeze = (v: unknown): void => {
    if (typeof v !== "object" || v === null || Object.isFrozen(v)) return;
    Object.freeze(v);
    for (const child of Object.values(v)) freeze(child);
  };
  freeze(copy);
  return copy;
}

/** LEVEL_OPEN with plate stacks 1 and 3, bowl stacks 4 and 6, and the given counts in every profile. */
function levelWithStacks(plateCount: number, bowlCount: number): LevelDef {
  const p = LEVEL_OPEN.profiles;
  return withLevel(LEVEL_OPEN, {
    grid: [
      "#######", // y 0
      "#.....#", // y 1
      "#.1.2.#", // y 2
      "#.PCP.#", // y 3: station 1 P (2,3), 2 C (3,3), 3 P (4,3)
      "#.3.4.#", // y 4
      "#WCW..#", // y 5: station 4 W (1,5), 5 C (2,5), 6 W (3,5)
      "#######", // y 6
    ],
    profiles: {
      "1": { ...p["1"], plateCount, bowlCount },
      "2": { ...p["2"], plateCount, bowlCount },
      "3": { ...p["3"], plateCount, bowlCount },
      "4": { ...p["4"], plateCount, bowlCount },
    },
  });
}

describe("createMatch: timeline (O-18)", () => {
  it("starts at tick 0 in the countdown; play starts at 181 and ends 240 s later", () => {
    const s = make(LEVEL_KITCHEN, [0, 1]);
    expect(s.tick).toBe(0);
    expect(s.phase).toBe("countdown");
    expect(s.startsAtTick).toBe(181);
    expect(s.endsAtTick).toBe(14581);
    expect(s.nextOrderTick).toBe(181);
  });

  it("LEVEL_OPEN (5 s) ends at tick 481", () => {
    expect(make(LEVEL_OPEN, [0, 1]).endsAtTick).toBe(481);
  });
});

describe("createMatch: identity, level, profile, menu, rng", () => {
  it("copies the ids, loads the level for the player count and resolves the menu in order", () => {
    const s = createMatch({
      matchId: "abc",
      level: LEVEL_KITCHEN,
      players: roster([0, 1]),
      seed: 7,
    });
    expect(s.matchId).toBe("abc");
    expect(s.levelId).toBe("fx-kitchen");
    expect(s.seed).toBe(7);
    expect(s.playerCount).toBe(2);
    expect(s.level.playerCount).toBe(2);
    expect(s.level.def).toBe(LEVEL_KITCHEN);
    expect(s.profile).toBe(LEVEL_KITCHEN.profiles["2"]);
    expect(s.menu.map((r) => r.id)).toEqual(["fried-rice", "banh-mi", "ramen"]);
  });

  it("4 players load the profile-4 overrides: station 11 is a grill", () => {
    const s = make(LEVEL_KITCHEN, [0, 1, 2, 3]);
    expect(s.playerCount).toBe(4);
    expect(s.profile).toBe(LEVEL_KITCHEN.profiles["4"]);
    expect(s.level.stations[10]?.id).toBe(11);
    expect(s.level.stations[10]?.type).toBe("grill");
    expect(s.level.stations[9]?.type).toBe("board");
  });

  it("every item id below nextItemId is in items, in id order (holds before and after the items task)", () => {
    const s = make(LEVEL_KITCHEN, [0, 1]);
    const ids = Array.from({ length: s.nextItemId - 1 }, (_, i) => i + 1);
    expect([...s.items.keys()]).toEqual(ids);
  });

  it("the rng is createRng(seed)", () => {
    const s = make(LEVEL_KITCHEN, [0, 1], 1);
    const ref = createRng(1);
    expect(s.rng.next()).toBe(ref.next());
    expect(s.rng.next()).toBe(ref.next());
    expect(make(LEVEL_KITCHEN, [0, 1], 9).rng.next()).toBe(createRng(9).next());
  });

  it("everything else starts empty (LEVEL_OPEN: no initial equipment, no environment)", () => {
    const s = make(LEVEL_OPEN, [0, 1]);
    expect(s.level.initialEquipment).toEqual([]);
    expect(LEVEL_OPEN.environment).toEqual([]);
    expect(s.items.size).toBe(0);
    expect(s.nextItemId).toBe(1);
    expect(s.orders).toEqual([]);
    expect(s.nextOrderId).toBe(1);
    expect(s.lastRecipeId).toBeNull();
    expect(s.scoring).toEqual({
      score: 0,
      combo: 1,
      bestCombo: 1,
      ordersCompleted: 0,
      ordersFailed: 0,
      tipsTotal: 0,
    });
    expect(s.pendingReturns).toEqual([]);
    expect(s.pendingRespawns).toEqual([]);
    expect(s.env).toEqual([]);
    expect(s.pendingEvents).toEqual([]);
    expect(s.snapshot).toEqual({
      items: new Map(),
      stations: new Map(),
      orderIds: "",
      env: "",
      removedItems: [],
    });
  });
});

describe("createMatch: initial equipment", () => {
  /** [id, kind, def, station, home] of every item, in id order. */
  const equipment = (s: MatchState) =>
    [...s.items.values()].map((i) => [
      i.id,
      i.kind,
      i.def,
      i.loc.kind === "onStation" ? i.loc.stationId : null,
      i.home,
    ]);

  it("LEVEL_KITCHEN: 1 pot (12), 2 pan (16), 3 steamer (18), 4 extinguisher (23), at every player count", () => {
    for (const slots of [
      [0, 1],
      [0, 1, 2],
      [0, 1, 2, 3],
    ]) {
      const s = make(LEVEL_KITCHEN, slots);
      expect(equipment(s)).toEqual([
        [1, "cookware", "pot", 12, 12],
        [2, "cookware", "pan", 16, 16],
        [3, "cookware", "steamer", 18, 18],
        [4, "extinguisher", "extinguisher", 23, 23],
      ]);
      expect(s.nextItemId).toBe(5);
      expect([12, 16, 18, 23].map((id) => s.level.stations[id - 1]?.itemId)).toEqual([1, 2, 3, 4]);
    }
  });

  it("LEVEL_WATER: 1 extinguisher (1), 2 pot (2), in station id order", () => {
    expect(equipment(make(LEVEL_WATER, [0, 1]))).toEqual([
      [1, "extinguisher", "extinguisher", 1, 1],
      [2, "cookware", "pot", 2, 2],
    ]);
  });
});

describe("createMatch: players", () => {
  it("LEVEL_KITCHEN, slots [0, 1]: chefs at the spawn tile centres facing 64, at rest", () => {
    const s = make(LEVEL_KITCHEN, [0, 1]);
    expect(s.players.map((p) => p.body)).toEqual([
      { x: 1.5, y: 2.5, vx: 0, vy: 0, facing: 64, dashTicks: 0, dashCooldownTicks: 0 },
      { x: 8.5, y: 2.5, vx: 0, vy: 0, facing: 64, dashTicks: 0, dashCooldownTicks: 0 },
    ]);
  });

  it("each player starts connected, present, idle, with a fresh input queue and zero stats", () => {
    const s = make(LEVEL_KITCHEN, [0, 1]);
    const p = s.players[1];
    expect(p).toEqual({
      slot: 1,
      userId: "u1",
      chefId: "tomato",
      displayName: "P1",
      spawnIndex: 1,
      body: { x: 8.5, y: 2.5, vx: 0, vy: 0, facing: 64, dashTicks: 0, dashCooldownTicks: 0 },
      heldItemId: null,
      tookAtTick: null,
      connected: true,
      present: true,
      disconnectedAtTick: null,
      input: {
        queue: [],
        lastQueuedSeq: 0,
        ackSeq: 0,
        credits: INPUT_CREDITS_MAX,
        lastMx: 0,
        lastMy: 0,
        lastPrep: false,
        ticksSinceReceived: 0,
      },
      activity: { chopping: false, washing: false, spraying: false },
      stats: {
        ordersDelivered: 0,
        itemsChopped: 0,
        itemsCooked: 0,
        dishesWashed: 0,
        itemsThrown: 0,
      },
    });
    expect(p?.input.credits).toBe(12);
  });

  it("slots [2, 0] are sorted to [0, 2]; slot 2 takes spawn index 1 at (8.5, 2.5) (O-12)", () => {
    const s = make(LEVEL_KITCHEN, [2, 0]);
    expect(s.players.map((p) => [p.slot, p.spawnIndex, p.body.x, p.body.y])).toEqual([
      [0, 0, 1.5, 2.5],
      [2, 1, 8.5, 2.5],
    ]);
  });

  it("4 players use all four spawns in slot order", () => {
    const s = make(LEVEL_KITCHEN, [3, 1, 0, 2]);
    expect(s.players.map((p) => [p.slot, p.spawnIndex, p.body.x, p.body.y])).toEqual([
      [0, 0, 1.5, 2.5],
      [1, 1, 8.5, 2.5],
      [2, 2, 1.5, 6.5],
      [3, 3, 8.5, 6.5],
    ]);
  });

  it("player records are fresh objects, not the caller's", () => {
    const players = roster([0, 1]);
    const s = createMatch({ matchId: "m", level: LEVEL_KITCHEN, players, seed: 1 });
    expect(s.players[0]).not.toBe(players[0]);
    expect(s.players[0]?.body).not.toBe(s.players[1]?.body);
    expect(s.players[0]?.input).not.toBe(s.players[1]?.input);
  });
});

describe("createMatch: clean plates and bowls", () => {
  it("LEVEL_KITCHEN: plate stack 7 gets 3, bowl stack 8 gets 2", () => {
    const s = make(LEVEL_KITCHEN, [0, 1]);
    expect(s.level.stations[6]).toMatchObject({ id: 7, type: "plate-stack", clean: 3 });
    expect(s.level.stations[7]).toMatchObject({ id: 8, type: "bowl-stack", clean: 2 });
  });

  it("two plate stacks and plateCount 5 → 3 and 2, round-robin in id order", () => {
    const s = make(levelWithStacks(5, 3), [0, 1]);
    const clean = s.level.stations.map((st) => [st.id, st.type, st.clean]);
    expect(clean).toEqual([
      [1, "plate-stack", 3],
      [2, "counter", 0],
      [3, "plate-stack", 2],
      [4, "bowl-stack", 2],
      [5, "counter", 0],
      [6, "bowl-stack", 1],
    ]);
  });

  it("zero counts leave every stack empty", () => {
    const s = make(levelWithStacks(0, 0), [0, 1]);
    expect(s.level.stations.every((st) => st.clean === 0)).toBe(true);
  });

  it("a non-zero count with no stack of that kind throws", () => {
    const p = LEVEL_OPEN.profiles;
    const plates = withLevel(LEVEL_OPEN, {
      profiles: { ...p, "2": { ...p["2"], plateCount: 1 } },
    });
    const bowls = withLevel(LEVEL_OPEN, {
      profiles: { ...p, "2": { ...p["2"], bowlCount: 1 } },
    });
    expect(() => make(plates, [0, 1])).toThrow(/^createMatch: /);
    expect(() => make(bowls, [0, 1])).toThrow(/^createMatch: /);
  });
});

describe("createMatch: roster validation", () => {
  it.each([
    ["0 players", []],
    ["5 players", [0, 1, 2, 3, 0]],
    ["duplicate slots", [1, 1]],
    ["slot 4", [0, 4]],
    ["slot -1", [-1, 0]],
    ["slot 1.5", [0, 1.5]],
    ["slot NaN", [0, Number.NaN]],
  ])("throws for %s", (_name, slots) => {
    expect(() => make(LEVEL_KITCHEN, slots)).toThrow(/^createMatch: /);
  });

  it("accepts 1, 2, 3 and 4 players with any distinct slots", () => {
    expect(make(LEVEL_KITCHEN, [0]).playerCount).toBe(1);
    expect(make(LEVEL_KITCHEN, [3]).playerCount).toBe(1);
    expect(make(LEVEL_KITCHEN, [3, 1]).playerCount).toBe(2);
    expect(make(LEVEL_KITCHEN, [0, 2, 3]).playerCount).toBe(3);
    expect(make(LEVEL_KITCHEN, [0, 1, 2, 3]).playerCount).toBe(4);
  });
});

describe("createMatch: purity and determinism", () => {
  it("does not mutate the level definition or the roster", () => {
    const level = frozenCopy(LEVEL_KITCHEN);
    const players = frozenCopy(roster([1, 0]));
    expect(() => createMatch({ matchId: "m", level, players, seed: 1 })).not.toThrow();
    expect(level).toEqual(LEVEL_KITCHEN);
    expect(players.map((p) => p.slot)).toEqual([1, 0]);
  });

  it("the same level, roster and seed give an identical state, whatever the roster order", () => {
    const a = make(LEVEL_KITCHEN, [0, 2, 1], 5);
    const b = make(LEVEL_KITCHEN, [2, 1, 0], 5);
    const { rng: ra, ...restA } = a;
    const { rng: rb, ...restB } = b;
    expect(restA).toEqual(restB);
    for (let i = 0; i < 4; i++) expect(ra.next()).toBe(rb.next());
  });

  it("two matches share no mutable state", () => {
    const a = make(LEVEL_KITCHEN, [0, 1]);
    const b = make(LEVEL_KITCHEN, [0, 1]);
    expect(a.level.stations[6]).not.toBe(b.level.stations[6]);
    expect(a.level.world.solid).not.toBe(b.level.world.solid);
    expect(a.players[0]).not.toBe(b.players[0]);
  });
});
