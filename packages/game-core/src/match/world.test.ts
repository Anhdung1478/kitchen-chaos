// Milestone 5 through tickMatch (contracts §3.15 steps 4, 5, 7 and 9): the gangplank, throwing and
// fire spread, driven by the tick (and by inputs where a chef acts), with the snapshot rhythm the
// server uses (a snapshot every 3 ticks, a keyframe when tick % 300 === 0).
import type { GameEvent, Snapshot } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { applyEnvSnaps } from "../environment";
import { checkInvariants, getItem, heldItem, loseToWater, stationItem } from "../items";
import { loadLevel } from "../level";
import { isSolid, TICK_DT } from "../physics";
import { igniteStation } from "../processing";
import { buildSnapshot, commitSnapshot } from "../snapshot";
import { useFixtureContent } from "../testing/content";
import { rngDraws, stateDigest } from "../testing/digest";
import { createDriver, type Driver } from "../testing/driver";
import { LEVEL_KITCHEN, LEVEL_WATER } from "../testing/fixtures";
import { give, ingredientInit, putIn, putOn } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { getPlayer, removePlayer } from "./players";
import { buildResult } from "./result";
import { tickMatch } from "./tick";
import type { MatchState, Slot } from "./types";

useFixtureContent();

const SNAPSHOT_EVERY = 3;
const KEYFRAME_EVERY = 300;
/** LEVEL_WATER's plank tile; it retracts at 781 (181 + 600) and extends at 1261 (781 + 480). */
const PLANK = { x: 4, y: 2 };
const RETRACT_AT = 781;
const EXTEND_AT = 1261;
/** LEVEL_KITCHEN: the pan (item 2) on stove 16. */
const PAN = 2;
const PAN_STOVE = 16;

/** One tick, then the server's broadcast step: build slot 0's snapshot (keyframe or delta) and commit. */
function broadcastTick(state: MatchState, sent: Map<number, Snapshot>): GameEvent[] {
  const events = tickMatch(state, TICK_DT);
  if (state.tick % SNAPSHOT_EVERY === 0) {
    sent.set(state.tick, buildSnapshot(state, 0, state.tick % KEYFRAME_EVERY === 0));
    commitSnapshot(state);
  }
  return events;
}

function ofKind<K extends GameEvent["e"]>(d: Driver, e: K): Extract<GameEvent, { e: K }>[] {
  return d.events.filter((x): x is Extract<GameEvent, { e: K }> => x.e === e);
}

/** The fireStart events (GameEvent shares one member between fireStart and fireOut, so Extract misses it). */
function fireStarts(d: Driver): GameEvent[] {
  return d.events.filter((x) => x.e === "fireStart");
}

function ticksOf(d: Driver, e: GameEvent["e"]): number[] {
  return d.events.flatMap((x, i) => (x.e === e ? [d.eventTicks[i] ?? -1] : []));
}

function bodyOf(state: MatchState, slot: Slot) {
  const p = getPlayer(state, slot);
  if (p === null) throw new Error(`no player ${slot}`);
  return p.body;
}

describe("the gangplank in the tick (LEVEL_WATER)", () => {
  it("createMatch builds the environment: extended from startsAtTick", () => {
    const s = newMatch({ level: LEVEL_WATER });
    expect(s.env.map((e) => [e.id, e.phase, e.sinceTick])).toEqual([["gangplank", 0, 181]]);
    expect(s.env[0]?.tiles).toEqual([PLANK]);
  });

  it("reaches the clients in the snapshot rhythm: keyframes carry it, deltas only on a toggle", () => {
    const s = newMatch({ level: LEVEL_WATER });
    const sent = new Map<number, Snapshot>();
    while (s.tick < 181) broadcastTick(s, sent);
    expect(buildSnapshot(s, 0, true).env).toEqual([{ id: "gangplank", phase: 0, since: 181 }]);
    while (s.tick < 1263) broadcastTick(s, sent);
    expect(sent.get(300)?.full).toBe(true);
    expect(sent.get(300)?.env).toEqual([{ id: "gangplank", phase: 0, since: 181 }]);
    expect(sent.get(783)?.env).toEqual([{ id: "gangplank", phase: 1, since: RETRACT_AT }]);
    expect(sent.get(786)).not.toHaveProperty("env");
    expect(sent.get(789)).not.toHaveProperty("env");
    expect(sent.get(1263)?.env).toEqual([{ id: "gangplank", phase: 0, since: EXTEND_AT }]);
    // Between the toggles no delta carries env.
    for (const [tick, snap] of sent) {
      if (tick > 3 && !snap.full && tick !== 783 && tick !== 1263) {
        expect(snap, `delta ${tick}`).not.toHaveProperty("env");
      }
    }
  });

  it("toggles the plank's solidity exactly at 781 and 1261", () => {
    const s = newMatch({ level: LEVEL_WATER });
    const solidAt = new Map<number, boolean>();
    while (s.tick < 1300) {
      tickMatch(s, TICK_DT);
      solidAt.set(s.tick, isSolid(s.level.world, PLANK.x, PLANK.y));
    }
    expect([780, 781, 1260, 1261].map((t) => solidAt.get(t))).toEqual([false, true, true, false]);
  });

  it("a chef walks across the extended plank to the right deck", () => {
    const d = createDriver(newMatch({ level: LEVEL_WATER }));
    d.until((s) => s.phase === "playing", 200);
    d.walkTo(0, 6, 2);
    expect(d.state.tick).toBeLessThan(RETRACT_AT);
    const b = bodyOf(d.state, 0);
    expect(Math.floor(b.x)).toBe(6);
    expect(Math.floor(b.y)).toBe(2);
  });

  it("a chef parked on the plank at tick 781 ends that tick at (3.5, 2.5)", () => {
    const d = createDriver(newMatch({ level: LEVEL_WATER }));
    d.until((s) => s.tick === RETRACT_AT - 1, 800);
    placeChef(d.state, 0, 4.5, 2.5, 0);
    d.step({});
    expect(d.state.tick).toBe(RETRACT_AT);
    const b = bodyOf(d.state, 0);
    expect([b.x, b.y, b.vx, b.vy]).toEqual([3.5, 2.5, 0, 0]);
  });

  it("prediction: applyEnvSnaps from a snapshot agrees with the server at (4, 2) for k = 1…30 across 781", () => {
    for (const from of [300, 765, 777]) {
      const s = newMatch({ level: LEVEL_WATER });
      while (s.tick < from) tickMatch(s, TICK_DT);
      const snap = buildSnapshot(s, 0, s.tick % KEYFRAME_EVERY === 0);
      const env = snap.env ?? buildSnapshot(s, 0, true).env ?? [];
      const client = loadLevel(LEVEL_WATER, 2);
      const span = from === 300 ? 500 : 30;
      for (let k = 1; k <= span; k++) {
        applyEnvSnaps(client.world, client, env, snap.tick + k);
        tickMatch(s, TICK_DT);
        expect(s.tick).toBe(snap.tick + k);
        expect(isSolid(client.world, PLANK.x, PLANK.y), `snapshot ${from}, k ${k}`).toBe(
          isSolid(s.level.world, PLANK.x, PLANK.y),
        );
      }
      expect(isSolid(s.level.world, PLANK.x, PLANK.y)).toBe(true); // the window crossed 781
    }
  });
});

describe("throwing by input", () => {
  it("slot 0 presses Q holding pork and slot 1 catches it: throw, then catch, credited in the result", () => {
    const d = createDriver(newMatch({ level: LEVEL_KITCHEN }));
    d.until((s) => s.phase === "playing", 200);
    placeChef(d.state, 0, 1.5, 2.5, 0);
    placeChef(d.state, 1, 4.5, 2.5, 128);
    const pork = give(d.state, 0, ingredientInit("pork"));
    d.throwItem(0);
    const thrownAt = d.state.tick;
    expect(getItem(d.state, pork.id).loc.kind).toBe("flying");
    d.until(() => ofKind(d, "catch").length > 0, 60);
    const relevant = d.events.filter((e) => e.e === "throw" || e.e === "catch");
    expect(relevant).toEqual([
      { e: "throw", slot: 0, itemId: pork.id },
      { e: "catch", slot: 1, itemId: pork.id },
    ]);
    // The flight steps in the throw's own tick (step 7 after step 5): 19 steps → 18 ticks later.
    expect(ticksOf(d, "catch")).toEqual([thrownAt + 18]);
    expect(heldItem(d.state, 1)?.id).toBe(pork.id);
    d.until((s) => s.phase === "finished", 20000);
    expect(buildResult(d.state).players.map((p) => p.stats.itemsThrown)).toEqual([1, 0]);
  });

  it("one input with E and Q takes a pork from the crate and throws it (resolveThrow runs after resolveInteract)", () => {
    const d = createDriver(newMatch({ level: LEVEL_KITCHEN }));
    d.until((s) => s.phase === "playing", 200);
    d.walkToStation(0, 5); // the pork crate
    const from = d.events.length;
    d.step({ 0: { interact: true, throw: true } });
    const [pickup, thrown] = d.events.slice(from);
    expect(pickup).toMatchObject({ e: "pickup", slot: 0 });
    expect(thrown).toEqual({ e: "throw", slot: 0, itemId: (pickup as { itemId: number }).itemId });
  });

  it("an ingredient thrown into the pot is heated in the tick it lands (step 7 before step 8)", () => {
    const d = createDriver(newMatch({ level: LEVEL_KITCHEN }));
    d.until((s) => s.phase === "playing", 200);
    placeChef(d.state, 0, 6.5, 3.5, 0);
    const rice = give(d.state, 0, ingredientInit("rice"));
    d.throwItem(0);
    d.until(() => getItem(d.state, rice.id).loc.kind !== "flying", 30);
    expect(getItem(d.state, rice.id).loc).toEqual({ kind: "inContainer", containerId: 1 });
    expect(getItem(d.state, rice.id).progressTicks).toBe(1);
  });

  it("Q and Space in one input: the throw empties the hands before resolvePrep, so the chop starts", () => {
    const d = createDriver(newMatch({ level: LEVEL_KITCHEN }));
    d.until((s) => s.phase === "playing", 200);
    const carrot = putOn(d.state, 9, ingredientInit("carrot")); // board 9 (1, 3)
    d.walkToStation(0, 9);
    const pork = give(d.state, 0, ingredientInit("pork"));
    d.step({ 0: { throw: true, prep: true } });
    expect(d.events).toContainEqual({ e: "throw", slot: 0, itemId: pork.id });
    expect(getPlayer(d.state, 0)?.activity.chopping).toBe(true);
    expect(getItem(d.state, carrot.id).progressTicks).toBe(1);
  });

  it("the catch is tested after the chef push (§3.15 step 6 before step 7)", () => {
    // Slot 1 stands 0.6 above the flight line, out of catchRadius; slot 2, almost on top of it,
    // pushes it 0.1725 down towards the line in step 6 of the tick in which the item reaches
    // x = 4.3. With the push first, slot 1 catches in that tick; with the flights first it is
    // still out of reach then and catches one tick later.
    const d = createDriver(newMatch({ level: LEVEL_KITCHEN, slots: [0, 1, 2] }));
    d.until((s) => s.phase === "playing", 200);
    placeChef(d.state, 0, 1.5, 6.5, 0);
    placeChef(d.state, 1, 1.5, 3.5, 0); // out of the way until the decisive tick
    placeChef(d.state, 2, 1.5, 4.5, 0);
    const pork = give(d.state, 0, ingredientInit("pork"));
    d.throwItem(0); // flight step 1 in this tick
    d.idle(19); // 20 steps: x = 1.5 + 20 × 8/60 ≈ 4.167, still flying
    expect(getItem(d.state, pork.id).loc.kind).toBe("flying");
    placeChef(d.state, 1, 4.5, 5.9, 112);
    placeChef(d.state, 2, 4.5, 5.89, 0);
    d.step({}); // step 21: x = 4.3
    expect(d.events.filter((e) => e.e === "catch")).toEqual([
      { e: "catch", slot: 1, itemId: pork.id },
    ]);
  });

  it("Q with something that cannot fly is rejected (not_throwable) and changes nothing", () => {
    const d = createDriver(newMatch({ level: LEVEL_KITCHEN }));
    d.until((s) => s.phase === "playing", 200);
    d.walkToStation(0, 7); // the plate stack
    d.interact(0);
    const plate = heldItem(d.state, 0);
    d.throwItem(0);
    expect(d.events.at(-1)).toEqual({ e: "interactRejected", slot: 0, reason: "not_throwable" });
    expect(heldItem(d.state, 0)?.id).toBe(plate?.id);
  });

  it("a thrower who leaves mid-flight stays in the players array; the item still gets to a counter", () => {
    const d = createDriver(newMatch({ level: LEVEL_KITCHEN }));
    d.until((s) => s.phase === "playing", 200);
    placeChef(d.state, 0, 1.5, 2.5, 0);
    const pork = give(d.state, 0, ingredientInit("pork"));
    d.throwItem(0);
    removePlayer(d.state, 0);
    // Players are never removed from the array: a flying item's thrower slot stays valid.
    expect(d.state.players.map((p) => [p.slot, p.present])).toEqual([
      [0, false],
      [1, true],
    ]);
    d.until(() => getItem(d.state, pork.id).loc.kind !== "flying", 60);
    expect(getItem(d.state, pork.id).loc).toEqual({ kind: "onStation", stationId: 11 });
    expect(checkInvariants(d.state)).toEqual([]);
  });
});

describe("fire spread by the tick (LEVEL_KITCHEN)", () => {
  /** Seed 4: an egg goes into the pan on stove 16 after tick t; runs until the first spread. */
  function burn(t: number): Driver {
    const d = createDriver(newMatch({ level: LEVEL_KITCHEN, seed: 4 }));
    d.until((s) => s.tick === t, t + 1);
    putIn(d.state, PAN, ingredientInit("egg"));
    d.until(() => fireStarts(d).length === 2, 2000);
    return d;
  }

  it("an egg left in the pan from tick t sets stove 16 alight at t + 1200 and spreads 599 ticks later", () => {
    const t = 250;
    const d = burn(t);
    const starts = fireStarts(d);
    expect(starts[0]).toEqual({ e: "fireStart", stationId: PAN_STOVE });
    const [lit, spread] = ticksOf(d, "fireStart");
    expect(lit).toBe(t + 1200);
    // Ignited in step 8, counted by tickFire in step 9 of the same tick (G7): the 600th count is 599 ticks on.
    expect(spread).toBe(t + 1200 + 599);
    expect([
      { e: "fireStart", stationId: 12 },
      { e: "fireStart", stationId: 18 },
    ]).toContainEqual(starts[1]);
    // Orders draw from the rng, and so does the spread: exactly one draw.
    expect(rngDraws(d.state)).toBe(ofKind(d, "orderNew").length + 1);
    expect(ofKind(d, "orderNew").length).toBeGreaterThan(1);
  });

  it("a spread onto an empty cookware home in the tick its respawn is due makes it wait (step 9 before step 10)", () => {
    // Stoves 16 (8,4) and 18 (8,5) are lit by hand after tick T; 18 has no flammable neighbour that
    // is not burning, so 16's only candidate is 12 (8,3), the pot's home, and both spread at T + 600.
    // The pot fell into the water at T + 420, so its respawn is due at T + 600 too. Fire first:
    // 12 burns when the respawn runs and the pot waits (O-16). Respawns first, the pot would come
    // back onto 12 and then burn there.
    const d = createDriver(newMatch({ level: LEVEL_KITCHEN }));
    const T = 300;
    d.until((s) => s.tick === T, T + 1);
    igniteStation(d.state, PAN_STOVE, []);
    igniteStation(d.state, 18, []);
    d.until((s) => s.tick === T + 420, 500);
    loseToWater(d.state, 1); // the pot, home 12
    expect(d.state.pendingRespawns).toEqual([
      { def: "pot", homeStationId: 12, atTick: T + 600, dirty: null },
    ]);
    d.until((s) => s.tick === T + 600, 200);
    expect(d.state.level.stations[11]?.fire).not.toBeNull();
    expect(stationItem(d.state, 12)).toBeNull();
    expect(d.state.pendingRespawns).toHaveLength(1);
  });

  it("the spread replays exactly: a second run with seed 4 gives an equal digest", () => {
    const a = burn(250);
    const b = burn(250);
    expect(stateDigest(b.state)).toBe(stateDigest(a.state));
    expect(b.events).toEqual(a.events);
  });
});
