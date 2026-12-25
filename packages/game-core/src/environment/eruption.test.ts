// The volcano (milestone-12.md §B5) in LEVEL_VOLCANO: play begins at tick 181, eruptions at
// S = 181 + 900 + 2160·j, the rumble 180 ticks before; an ember lands 90 ticks after its own start,
// and the next one 24 ticks later. Two players get 3 embers.
import { LevelDefSchema } from "@kc/game-content";
import type { EnvSnap, GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import {
  checkInvariants,
  floorItemAt,
  getItem,
  heldItem,
  moveItem,
  stationOf,
  type NewItem,
} from "../items";
import { isWalkableTile, loadLevel } from "../level";
import { getPlayer, type MatchState, type Slot } from "../match";
import { createRng } from "../rng";
import { useFixtureContent } from "../testing/content";
import { rngDraws, stateDigest } from "../testing/digest";
import { runFuzz } from "../testing/fuzz";
import { give, ingredientInit, putIn, putOnFloor } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { feed, runTicks, startPlaying } from "../testing/run";
import {
  dropEmbers,
  eruptionOf,
  fireAt,
  LEVEL_QUIET_VOLCANO,
  LEVEL_VOLCANO,
  withEruption,
} from "../testing/volcano";
import { eruption } from "./eruption";
import { applyEnvSnaps, predictEnvStep } from "./mechanics";
import { envSnaps } from "./snaps";

useFixtureContent();

const S0 = 181 + 900;
const PLATE: Omit<NewItem, "loc"> = { kind: "container", def: "plate", home: 7 };

function playing(level = LEVEL_VOLCANO, slots?: Slot[], seed?: number): MatchState {
  const s = newMatch({ level, slots, seed });
  startPlaying(s);
  return s;
}

/** Runs to the end of tick `to`; the events that belong to the volcano, each with its tick. */
function runTo(s: MatchState, to: number): [number, GameEvent][] {
  const out: [number, GameEvent][] = [];
  while (s.tick < to && s.phase !== "finished") {
    for (const e of runTicks(s, 1)) {
      if (e.e === "rumble" || e.e === "emberLanded" || e.e === "floorFireOut")
        out.push([s.tick, e]);
    }
  }
  return out;
}

function chef(s: MatchState, slot: Slot) {
  const p = getPlayer(s, slot);
  if (p === null) throw new Error(`no player ${slot}`);
  return p;
}

const key = (t: { x: number; y: number }) => `${t.x},${t.y}`;

describe("the fixture level", () => {
  it("is accepted by the content schema", () => {
    for (const level of [LEVEL_VOLCANO, LEVEL_QUIET_VOLCANO]) {
      expect(LevelDefSchema.safeParse(level).error?.issues).toBeUndefined();
    }
  });
});

describe("the tiles of the runtime", () => {
  it("are all floor tiles without a station, row by row, on the server and from the wire", () => {
    const s = newMatch({ level: LEVEL_VOLCANO });
    const env = eruptionOf(s);
    expect(env.tiles).toHaveLength(40);
    for (const t of env.tiles) {
      expect(isWalkableTile(s.level, t.x, t.y)).toBe(true);
      expect(s.level.stationIdAt[t.y * s.level.width + t.x]).toBe(0);
    }
    const order = env.tiles.map((t) => t.y * 100 + t.x);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(eruption.fromSnap({ id: "eruption", phase: 0, since: 181 }, s.level)).toEqual(env);
  });
});

describe("the timetable", () => {
  it("rumbles 180 ticks before the start, draws at the start, lands every 24 ticks, then is calm", () => {
    const s = playing();
    const env = eruptionOf(s);
    expect(runTo(s, S0 - 181)).toEqual([]);
    expect(env).toMatchObject({ phase: 0, sinceTick: 181 });

    expect(runTo(s, S0 - 180)).toEqual([[S0 - 180, { e: "rumble" }]]);
    expect(env).toMatchObject({ phase: 1, sinceTick: S0 - 180, embers: [] });

    expect(runTo(s, S0 - 1)).toEqual([]);
    expect(env).toMatchObject({ phase: 1, embers: [] });
    expect(runTo(s, S0)).toEqual([]);
    expect(env).toMatchObject({ phase: 2, sinceTick: S0, fires: [] });
    expect(env.embers.map((e) => e.landTick)).toEqual([S0 + 90, S0 + 114, S0 + 138]);

    const [a, b, c] = env.embers;
    if (a === undefined || b === undefined || c === undefined) throw new Error("no embers");
    expect(runTo(s, S0 + 90)).toEqual([[S0 + 90, { e: "emberLanded", x: a.x, y: a.y }]]);
    expect(env.embers).toEqual([b, c]);
    expect(env.phase).toBe(2);
    expect(runTo(s, S0 + 138)).toEqual([
      [S0 + 114, { e: "emberLanded", x: b.x, y: b.y }],
      [S0 + 138, { e: "emberLanded", x: c.x, y: c.y }],
    ]);
    expect(env).toMatchObject({ phase: 0, sinceTick: S0 + 138, embers: [] });
    expect(env.fires).toHaveLength(3);
    const rows = env.fires.map((f) => f.y * 100 + f.x);
    expect(rows).toEqual([...rows].sort((p, q) => p - q));
  });

  it("erupts every 36 s, and leaves out the eruption that starts less than 10 s before the end", () => {
    const s = playing();
    const rumbles = runTo(s, Infinity).filter(([, e]) => e.e === "rumble");
    // The end is at 181 + 14400; j = 6 would start 13860 ticks after play begins, 540 before the end.
    expect(rumbles.map(([t]) => t)).toEqual([0, 1, 2, 3, 4, 5].map((j) => S0 - 180 + 2160 * j));
  });

  it("keeps an eruption that starts exactly 10 s before the end", () => {
    const ends = (durationSeconds: number) =>
      runTo(playing(withEruption({}, { durationSeconds })), Infinity).filter(
        ([, e]) => e.e === "rumble",
      ).length;
    expect(ends(25)).toBe(1);
    expect(ends(24)).toBe(0);
  });

  it.each([
    [[0], 2],
    [[0, 1], 3],
    [[0, 1, 2], 4],
    [[0, 1, 2, 3], 5],
  ] as [Slot[], number][])("players %j get %i embers", (slots, n) => {
    const s = playing(LEVEL_VOLCANO, slots);
    runTo(s, S0);
    expect(eruptionOf(s).embers).toHaveLength(n);
    expect(new Set(eruptionOf(s).embers.map(key)).size).toBe(n);
  });

  it("counts the players the match started with, not those still there", () => {
    const s = playing(LEVEL_VOLCANO, [0, 1, 2, 3]);
    chef(s, 3).present = false;
    runTo(s, S0);
    expect(eruptionOf(s).embers).toHaveLength(5);
  });
});

describe("the draw of the tiles", () => {
  const tilesOf = (seed: number): string[] => {
    const s = playing(LEVEL_VOLCANO, [0, 1], seed);
    runTo(s, S0);
    return eruptionOf(s).embers.map(key);
  };

  it("is the same for the same seed and another for other seeds", () => {
    expect(tilesOf(5)).toEqual(tilesOf(5));
    expect(new Set([1, 2, 3, 4, 5].map((seed) => tilesOf(seed).join(" "))).size).toBe(5);
  });

  it("splices from the candidates row by row, one draw per ember", () => {
    const s = playing();
    runTo(s, S0 - 1);
    const spared = new Set(["1,2", "9,2", "1,6", "9,6", "4,3", "6,3", "5,2", "5,4"]);
    const list = eruptionOf(s).tiles.filter((t) => !spared.has(key(t)));
    expect(list).toHaveLength(32);
    const asked: number[] = [];
    const inner = createRng(99);
    s.rng = {
      next: () => inner.next(),
      int: (n) => {
        asked.push(n);
        return inner.int(n);
      },
    };
    const mirror = createRng(99);
    const expected = [0, 1, 2].map(() => list.splice(mirror.int(list.length), 1)[0]);
    s.nextOrderTick = Infinity; // no order draws in this tick
    runTo(s, S0);
    expect(asked).toEqual([32, 31, 30]);
    expect(eruptionOf(s).embers.map(({ x, y }) => ({ x, y }))).toEqual(expected);
  });

  it("never chooses a spawn, a tile beside the extinguisher or a burning tile in 2,000 eruptions", () => {
    const s = playing(LEVEL_VOLCANO, [0, 1, 2, 3]);
    const env = eruptionOf(s);
    const pick = createRng(7);
    const seen = new Set<string>();
    const forbidden = ["1,2", "9,2", "1,6", "9,6", "4,3", "6,3", "5,2", "5,4"];
    for (let n = 0; n < 2000; n++) {
      const burning = env.tiles.filter(() => pick.next() < 0.3);
      env.fires = burning.map(({ x, y }) => ({
        x,
        y,
        sinceTick: s.tick,
        spreadTicks: 0,
        sprayTicks: 0,
      }));
      env.phase = 1;
      env.sinceTick = s.tick - 179;
      s.tick += 1;
      eruption.tick(env, s, []);
      expect(env.embers).toHaveLength(5);
      const chosen = env.embers.map(key);
      expect(new Set(chosen).size).toBe(5);
      for (const k of chosen) {
        expect(forbidden).not.toContain(k);
        expect(burning.map(key)).not.toContain(k);
        seen.add(k);
      }
    }
    expect(seen.size).toBe(32); // and every other tile can be hit
  });

  it("takes all candidates when there are fewer than embers, and is calm at once with none", () => {
    const s = playing();
    runTo(s, S0 - 1);
    const env = eruptionOf(s);
    const burn = (leave: number) => {
      const free = env.tiles.filter((t) => t.y === 5).slice(0, leave);
      env.fires = env.tiles
        .filter((t) => !free.includes(t))
        .map(({ x, y }) => ({ x, y, sinceTick: s.tick, spreadTicks: 0, sprayTicks: 0 }));
      return free.map(key);
    };
    const two = burn(2);
    s.tick = S0;
    eruption.tick(env, s, []);
    expect(env.embers.map(key).sort()).toEqual(two.sort());

    env.phase = 1;
    env.sinceTick = S0 - 180;
    env.embers = [];
    burn(0);
    eruption.tick(env, s, []);
    expect(env).toMatchObject({ phase: 0, sinceTick: S0, embers: [] });
  });
});

describe("an ember lands", () => {
  function quiet(slots?: Slot[]): MatchState {
    return playing(LEVEL_QUIET_VOLCANO, slots);
  }

  it("the tile burns and is solid, with one event", () => {
    const s = quiet();
    const events = dropEmbers(s, [3, 5]);
    expect(events).toEqual([{ e: "emberLanded", x: 3, y: 5 }]);
    expect(fireAt(s, 3, 5)).toEqual({
      x: 3,
      y: 5,
      sinceTick: s.tick,
      spreadTicks: 1, // tickFire of this tick has counted
      sprayTicks: 0,
    });
    expect(isWalkableTile(s.level, 3, 5)).toBe(false);
    expect(eruptionOf(s)).toMatchObject({ phase: 0, embers: [] });
  });

  it("a chef on the tile goes to the nearest free tile with what they hold; the others stay", () => {
    const s = quiet();
    placeChef(s, 0, 3.7, 5.5, 0);
    placeChef(s, 1, 8.5, 5.5, 0);
    const carrot = give(s, 0, ingredientInit("carrot"));
    dropEmbers(s, [3, 5]);
    expect(chef(s, 0).body).toMatchObject({ x: 4.5, y: 5.5, vx: 0, vy: 0 });
    expect(heldItem(s, 0)?.id).toBe(carrot.id);
    expect(chef(s, 1).body).toMatchObject({ x: 8.5, y: 5.5 });
  });

  it("two embers in one tick never move a chef onto the other one", () => {
    const s = quiet();
    placeChef(s, 0, 3.7, 5.5, 0);
    dropEmbers(s, [3, 5], [4, 5]);
    expect(chef(s, 0).body).toMatchObject({ x: 3.5, y: 4.5 });
  });

  it("moves a disconnected chef, but not one who is out or gone", () => {
    const s = quiet([0, 1, 2]);
    chef(s, 0).connected = false;
    chef(s, 1).outUntilTick = s.tick + 100;
    chef(s, 2).present = false;
    for (const slot of [0, 1, 2] as const) placeChef(s, slot, 3.5, 5.5, 0);
    dropEmbers(s, [3, 5]);
    expect(chef(s, 0).body).not.toMatchObject({ x: 3.5, y: 5.5 });
    expect(chef(s, 1).body).toMatchObject({ x: 3.5, y: 5.5 });
    expect(chef(s, 2).body).toMatchObject({ x: 3.5, y: 5.5 });
  });

  it("destroys a loose ingredient, and bread with its fillings", () => {
    const s = quiet();
    const carrot = putOnFloor(s, 3, 5, ingredientInit("carrot"));
    const bread = putOnFloor(s, 4, 6, ingredientInit("bread", "cooked"));
    const pork = putIn(s, bread.id, ingredientInit("pork", "cooked"), { method: "grill" });
    const other = putOnFloor(s, 2, 5, ingredientInit("onion"));
    dropEmbers(s, [3, 5], [4, 6]);
    for (const gone of [carrot, bread, pork]) expect(s.items.has(gone.id)).toBe(false);
    expect(s.items.has(other.id)).toBe(true);
    expect(checkInvariants(s)).toEqual([]);
  });

  it("burns the food in a plate and in a pot, and the plate and the pot stay", () => {
    const s = quiet();
    stationOf(s, 7).clean -= 1;
    const plate = putOnFloor(s, 3, 5, PLATE);
    const rice = putIn(s, plate.id, ingredientInit("rice", "cooked"), { method: "boil" });
    moveItem(s, 2, { kind: "onFloor", tx: 4, ty: 6 });
    const egg = putIn(s, 2, ingredientInit("egg"));
    dropEmbers(s, [3, 5], [4, 6]);
    expect(floorItemAt(s, 3, 5)?.id).toBe(plate.id);
    expect(floorItemAt(s, 4, 6)?.id).toBe(2);
    expect(rice).toMatchObject({ state: "burnt", method: "boil" });
    expect(egg.state).toBe("burnt");
    expect(getItem(s, 2).burnTicks).toBe(480); // as after a fire on a station: no second warning
    expect(checkInvariants(s)).toEqual([]);
  });

  it("leaves an empty pan, a dirty stack and the extinguisher as they are", () => {
    const s = quiet();
    moveItem(s, 3, { kind: "onFloor", tx: 3, ty: 5 });
    moveItem(s, 1, { kind: "onFloor", tx: 4, ty: 6 });
    stationOf(s, 7).clean -= 2;
    const dirty = { plates: 2, bowls: 0 };
    const stack = putOnFloor(s, 8, 5, { kind: "dirty-stack", def: "dirty-stack", home: 15, dirty });
    dropEmbers(s, [3, 5], [4, 6], [8, 5]);
    expect(floorItemAt(s, 3, 5)).toMatchObject({ id: 3, burnTicks: 0 });
    expect(floorItemAt(s, 4, 6)?.id).toBe(1);
    expect(floorItemAt(s, 8, 5)).toMatchObject({ id: stack.id, dirty });
    expect(checkInvariants(s)).toEqual([]);
  });

  it("nobody can walk or pick up there while it burns, and E with full hands changes nothing", () => {
    const s = quiet();
    moveItem(s, 2, { kind: "onFloor", tx: 3, ty: 5 });
    dropEmbers(s, [3, 5]);
    placeChef(s, 0, 4.5, 5.5, 128);
    for (let i = 0; i < 60; i++) {
      feed(s, 0, { mx: -1 });
      runTicks(s, 1);
      expect(chef(s, 0).body.x).toBeGreaterThanOrEqual(4.35 - 1e-9);
    }
    feed(s, 0, { interact: true });
    expect(runTicks(s, 1)).toContainEqual({
      e: "interactRejected",
      slot: 0,
      reason: "no_target",
    });
    const carrot = give(s, 0, ingredientInit("carrot"));
    feed(s, 0, { interact: true });
    expect(runTicks(s, 1)).toContainEqual({ e: "interactRejected", slot: 0, reason: "no_target" });
    expect(carrot.loc).toEqual({ kind: "held", slot: 0 });
  });

  it("a throw that ends over it goes to a counter, and so does one that flies over it", () => {
    for (const burning of [
      [3, 5],
      [6, 2],
      [3, 2],
    ] as [number, number][]) {
      const s = quiet();
      placeChef(s, 1, 8.5, 6.5, 0);
      dropEmbers(s, burning);
      placeChef(s, 0, 1.5, 2.5, 0);
      const carrot = give(s, 0, ingredientInit("carrot"));
      feed(s, 0, { throw: true });
      const events = runTicks(s, 60);
      expect(events).toContainEqual({ e: "place", slot: 0, itemId: carrot.id });
      const { loc } = carrot;
      const at = loc.kind === "onStation" ? s.level.stations[loc.stationId - 1] : undefined;
      expect(at, `fire on ${burning.join()}`).toMatchObject({ type: "counter", x: 2, y: 4 });
    }
  });
});

describe("a floor fire goes out alone", () => {
  it("1,800 ticks after the landing; then the tile is walkable and what lies there can be taken", () => {
    const s = playing(LEVEL_QUIET_VOLCANO);
    moveItem(s, 2, { kind: "onFloor", tx: 3, ty: 5 });
    dropEmbers(s, [3, 5]);
    const landed = s.tick;
    expect(runTo(s, landed + 1799)).toEqual([]);
    expect(isWalkableTile(s.level, 3, 5)).toBe(false);
    expect(runTo(s, landed + 1800)).toEqual([
      [landed + 1800, { e: "floorFireOut", x: 3, y: 5, sprayed: false }],
    ]);
    expect(eruptionOf(s).fires).toEqual([]);
    expect(isWalkableTile(s.level, 3, 5)).toBe(true);
    placeChef(s, 0, 4.5, 5.5, 128);
    feed(s, 0, { interact: true });
    runTicks(s, 1);
    expect(heldItem(s, 0)?.id).toBe(2);
  });
});

describe("the prediction", () => {
  it("knows every landing from the one snapshot of the start, and moves the chef like the server", () => {
    const s = playing();
    runTo(s, S0);
    const snaps: EnvSnap[] = envSnaps(s);
    const [, target] = eruptionOf(s).embers;
    if (target === undefined) throw new Error("no ember");
    placeChef(s, 0, target.x + 0.6, target.y + 0.45, 0);
    const body = { ...chef(s, 0).body };
    const level = loadLevel(LEVEL_VOLCANO, 2);
    let moved = 0;
    while (s.tick < S0 + 200) {
      runTicks(s, 1);
      predictEnvStep(level, snaps, s.tick, body);
      expect([...level.world.solid]).toEqual([...s.level.world.solid]);
      const server = chef(s, 0).body;
      expect([body.x, body.y], `tick ${s.tick}`).toEqual([server.x, server.y]);
      const here = key({ x: Math.floor(body.x), y: Math.floor(body.y) });
      if (moved === 0 && here !== key(target)) moved = s.tick;
    }
    expect(moved).toBe(S0 + 114); // the second ember
  });

  it("learns the end of a fire from the snapshot", () => {
    const s = playing(LEVEL_QUIET_VOLCANO);
    dropEmbers(s, [3, 5]);
    const level = loadLevel(LEVEL_QUIET_VOLCANO, 2);
    applyEnvSnaps(level.world, level, envSnaps(s), s.tick + 1);
    expect(isWalkableTile(level, 3, 5)).toBe(false);
    expect(isWalkableTile(level, 5, 3)).toBe(false); // a station stays solid
    applyEnvSnaps(level.world, level, envSnaps(s), s.tick + 100_000);
    expect(isWalkableTile(level, 3, 5)).toBe(false);
    runTicks(s, 1800);
    applyEnvSnaps(level.world, level, envSnaps(s), s.tick + 1);
    expect(isWalkableTile(level, 3, 5)).toBe(true);
    expect([...level.world.solid]).toEqual([...s.level.world.solid]);
  });
});

describe("whole matches on the volcano", () => {
  it("is the same match for the same seed", () => {
    const run = (seed: number) => {
      const s = playing(LEVEL_VOLCANO, [0, 1], seed);
      runTicks(s, 3000);
      return stateDigest(s);
    };
    expect(run(3)).toBe(run(3));
    expect(run(3)).not.toBe(run(4));
  });

  it("draws nothing before the first eruption but what the orders draw", () => {
    const calm = playing(LEVEL_QUIET_VOLCANO);
    const live = playing();
    runTo(calm, S0 - 1);
    runTo(live, S0 - 1);
    expect(rngDraws(live)).toBe(rngDraws(calm));
    runTo(calm, S0);
    runTo(live, S0);
    expect(rngDraws(live)).toBe((rngDraws(calm) ?? 0) + 3);
  });

  it.each([1, 2, 3])("four chefs for 8,000 ticks, seed %i: every invariant holds", (seed) => {
    const r = runFuzz({
      level: LEVEL_VOLCANO,
      slots: [0, 1, 2, 3],
      seed,
      ticks: 8000,
      roles: ["random", "thrower", "random", "lateFirefighter"],
      check: (s) => {
        const env = eruptionOf(s);
        const burning = new Set(env.fires.map(key));
        const wrong = env.tiles.filter(
          (t) => isWalkableTile(s.level, t.x, t.y) === burning.has(key(t)),
        );
        const inFire = s.players.filter(
          (p) => p.present && burning.has(`${Math.floor(p.body.x)},${Math.floor(p.body.y)}`),
        );
        return [
          ...wrong.map((t) => `tile ${key(t)} is solid without a fire, or burns and is not`),
          ...inFire.map((p) => `slot ${p.slot} stands in a fire`),
        ];
      },
    });
    expect(r.violations, r.replay ?? "").toEqual([]);
    expect(r.eventCounts["rumble"]).toBe(4);
    expect(r.eventCounts["emberLanded"]).toBe(20);
  });
});
