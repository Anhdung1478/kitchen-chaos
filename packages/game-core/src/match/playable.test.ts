// The playable kitchen through tickMatch (contracts §3.15): every scenario is driven by inputs only
// (queueInput + tickMatch, through the driver), on the fixture kitchen with a fried-rice-only menu.
import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { ticks, tuning } from "../content";
import { contentsOf, heldItem, stationItem, stationOf } from "../items";
import { useFixtureContent } from "../testing/content";
import { rngDraws, stateDigest } from "../testing/digest";
import { createDriver, type Driver } from "../testing/driver";
import { LEVEL_KITCHEN, withMenu } from "../testing/fixtures";
import { newMatch } from "../testing/match";
import { removePlayer, setPlayerConnected } from "./players";
import type { MatchState, Slot } from "./types";

useFixtureContent();

const LEVEL = withMenu(LEVEL_KITCHEN, ["fried-rice"]);

// Station ids on LEVEL_KITCHEN.
const RICE = 1;
const EGG = 2;
const CARROT = 3;
const ONION = 4;
const WINDOW = 6;
const PLATES = 7;
const BOARD = 9;
const COUNTER = 10;
const POT_STOVE = 12;
const PAN_STOVE = 16;
const SINK = 20;
const RACK = 19;
const DIRTY_RETURN = 21;
const EXTINGUISHER = 23;

/** A match from tick 0 (slots [0, 1], seed 3), driven to startsAtTick. With solo, slot 1 is removed there. */
function setup(solo = true): Driver {
  const d = createDriver(newMatch({ level: LEVEL, slots: [0, 1], seed: 3 }));
  d.until((s) => s.tick === s.startsAtTick, 200);
  if (solo) removePlayer(d.state, 1);
  return d;
}

/** Walks to the station, faces it and presses E once. */
function use(d: Driver, stationId: number, slot: Slot = 0): void {
  d.walkToStation(slot, stationId);
  d.interact(slot);
}

/** Takes the ingredient at the crate, chops it on board 9 and adds it to the plate on counter 10. */
function chopOntoPlate(d: Driver, crate: number): void {
  use(d, crate);
  use(d, BOARD);
  d.holdPrep(0, 90);
  d.interact(0);
  use(d, COUNTER);
}

/** Whether the station's cookware holds only cooked ingredients (at least one). */
function cookedOn(s: MatchState, stationId: number): boolean {
  const vessel = stationItem(s, stationId);
  if (vessel === null) return false;
  const inside = contentsOf(s, vessel);
  return inside.length > 0 && inside.every((i) => i.state === "cooked");
}

/**
 * Steps 1–6 of the fried-rice script: a complete plate of fried rice lies on counter 10.
 *
 * The rice goes in after the onion, not first as the brief lists it. The brief's script fails because
 * it WAITS for both the rice and the egg before pouring: cooked rice burns 480 ticks after it is done
 * (rice in at tick 304, cooked 903, burnt 1383, two ticks before the egg, in at 1026, is cooked at
 * 1385), so the wait for both would never end. The recipe itself is fine: a player pours the rice onto
 * the plate when it is cooked, or lifts the pot off the stove, which pauses the burn timer. Putting the
 * rice in just before the egg keeps this one-chef script simple and leaves ~300 ticks before anything
 * burns.
 */
function plateFriedRice(d: Driver): void {
  use(d, PLATES);
  use(d, COUNTER);
  chopOntoPlate(d, CARROT);
  chopOntoPlate(d, ONION);
  use(d, RICE);
  use(d, POT_STOVE);
  use(d, EGG);
  use(d, PAN_STOVE);
  d.until((s) => cookedOn(s, POT_STOVE) && cookedOn(s, PAN_STOVE), 1200);
  use(d, PAN_STOVE);
  use(d, COUNTER);
  use(d, PAN_STOVE);
  use(d, POT_STOVE);
  use(d, COUNTER);
  use(d, POT_STOVE);
}

/** The whole script: cook, plate, pick up and serve at window 6. */
function friedRice(d: Driver): void {
  plateFriedRice(d);
  use(d, COUNTER);
  use(d, WINDOW);
}

function ofKind<K extends GameEvent["e"]>(d: Driver, e: K): Extract<GameEvent, { e: K }>[] {
  return d.events.filter((x): x is Extract<GameEvent, { e: K }> => x.e === e);
}

/** The ticks at which events matching pred were emitted. */
function ticksOf(d: Driver, pred: (e: GameEvent) => boolean): number[] {
  return d.events.flatMap((e, i) => (pred(e) ? [d.eventTicks[i] ?? -1] : []));
}

describe("fried rice by inputs only", () => {
  it("cooks, plates and serves order 1 for base 20, combo 1, with no rejection and nothing burnt", () => {
    const d = setup();
    friedRice(d);
    const served = ofKind(d, "orderServed");
    expect(served).toHaveLength(1);
    expect(served[0]).toMatchObject({ id: 1, slot: 0, base: 20, combo: 1 });
    expect(d.state.scoring.score).toBe(served[0]?.total);
    expect(ofKind(d, "interactRejected")).toEqual([]);
    expect(ofKind(d, "dishRejected")).toEqual([]);
    expect(ofKind(d, "burnt")).toEqual([]);
    expect(ofKind(d, "chopDone")).toHaveLength(2);
    expect(ofKind(d, "cookDone")).toHaveLength(2);
    expect(heldItem(d.state, 0)).toBeNull();
    // Orders draw from the rng exactly once each, and nothing else draws.
    expect(rngDraws(d.state)).toBe(ofKind(d, "orderNew").length);
  });

  it("is deterministic: the script run twice gives equal digests and event logs", () => {
    const a = setup();
    const b = setup();
    friedRice(a);
    friedRice(b);
    expect(stateDigest(b.state)).toBe(stateDigest(a.state));
    expect(b.events).toEqual(a.events);
    expect(b.eventTicks).toEqual(a.eventTicks);
  });

  it("an expiry after a serve costs the expiry penalty, capped by the score", () => {
    const d = setup();
    friedRice(d);
    const score = d.state.scoring.score;
    expect(d.state.scoring.combo).toBe(2); // order 1 was the oldest
    d.until((s) => s.tick === 361 + 4800, 6000);
    expect(ofKind(d, "orderExpired")).toContainEqual({
      e: "orderExpired",
      id: 2,
      penalty: Math.min(score, tuning().expiryPenalty),
    });
    expect(d.state.scoring.score).toBe(score - Math.min(score, tuning().expiryPenalty));
    expect(d.state.scoring.combo).toBe(1);
    expect(d.state.scoring.ordersFailed).toBe(1);
  });
});

describe("orders by the tick", () => {
  it("spawns at 181, 361 and 1561, no fourth while 3 are open, and expires order 1 at 181 + 4800", () => {
    const d = setup();
    d.until((s) => s.tick === 181 + 4800, 5000);
    expect(ticksOf(d, (e) => e.e === "orderNew")).toEqual([181, 361, 1561]);
    expect(ofKind(d, "orderNew").map((o) => o.id)).toEqual([1, 2, 3]);
    expect(ofKind(d, "orderExpired")).toEqual([{ e: "orderExpired", id: 1, penalty: 0 }]);
    expect(ticksOf(d, (e) => e.e === "orderExpired")).toEqual([4981]);
    expect(rngDraws(d.state)).toBe(3);
  });

  it("counts a serve applied on the expiry tick: tip 4, and no orderExpired for order 1", () => {
    const d = setup();
    plateFriedRice(d);
    use(d, COUNTER);
    d.walkToStation(0, WINDOW);
    const expiresAt = 181 + ticks(80);
    d.until((s) => s.tick === expiresAt - 1, 6000);
    d.interact(0); // fed now, applied in tick expiresAt (step 5, before step 12 expires it)
    expect(d.state.tick).toBe(expiresAt);
    expect(ofKind(d, "orderServed")).toEqual([
      expect.objectContaining({ id: 1, tip: tuning().tipLow, combo: 1 }),
    ]);
    expect(ticksOf(d, (e) => e.e === "orderServed")).toEqual([expiresAt]);
    expect(ofKind(d, "orderExpired").filter((o) => o.id === 1)).toEqual([]);
  });
});

describe("heat, returns and the plate cycle through the tick", () => {
  it("cooks the rice 600 ticks after the press while its chef walks away", () => {
    const d = setup();
    use(d, RICE);
    d.walkToStation(0, POT_STOVE);
    const pressedAt = d.state.tick;
    d.interact(0); // applied in tick pressedAt + 1, heated from that tick's step 8
    d.walkTo(0, 1, 6);
    d.until(() => ofKind(d, "cookDone").length > 0, 700);
    expect(ticksOf(d, (e) => e.e === "place")).toEqual([pressedAt + 1]);
    expect(ticksOf(d, (e) => e.e === "cookDone")).toEqual([pressedAt + ticks(10)]);
  });

  it("returns the served plate dirty to station 21 exactly 420 ticks after the serve; wash and reuse it", () => {
    const d = setup();
    friedRice(d);
    const [servedAt] = ticksOf(d, (e) => e.e === "orderServed");
    if (servedAt === undefined) throw new Error("not served");
    const ret = stationOf(d.state, DIRTY_RETURN);
    const returnAt = servedAt + ticks(tuning().dirtyReturnSeconds);
    d.until((s) => s.tick === returnAt - 1, 500);
    expect(ret.dirtyPlates).toBe(0);
    d.idle(1);
    expect(ret.dirtyPlates).toBe(1);

    const plates = stationOf(d.state, PLATES);
    expect(plates.clean).toBe(2);
    use(d, DIRTY_RETURN);
    use(d, SINK);
    expect(stationOf(d.state, SINK).dirtyPlates).toBe(1);
    d.holdPrep(0, ticks(tuning().washSeconds));
    expect(ofKind(d, "washDone")).toEqual([{ e: "washDone", stationId: SINK }]);
    const rack = stationOf(d.state, RACK);
    expect([plates.clean, rack.rackPlates]).toEqual([2, 1]);
    use(d, RACK);
    expect(heldItem(d.state, 0)?.def).toBe("plate");
    expect([plates.clean, rack.rackPlates]).toEqual([2, 0]);
  });

  it("burns a pan left on the stove, ignites it, sprays it out, and re-ignites 360 heated ticks later", () => {
    const d = setup();
    use(d, EGG);
    d.walkToStation(0, PAN_STOVE);
    d.interact(0);
    const added = d.state.tick; // the egg went in (step 5) and was heated (step 8) in this tick
    const t = tuning();
    const cooked = added + ticks(6) - 1;
    d.walkToStation(0, EXTINGUISHER);
    d.until(() => ofKind(d, "fireStart").length > 0, 1500);
    const pan = stationItem(d.state, PAN_STOVE);
    const at = (e: GameEvent["e"]) => ticksOf(d, (x) => x.e === e);
    expect(at("cookDone")).toEqual([cooked]);
    expect(at("burnWarning")).toEqual([cooked + ticks(t.burnWarnSeconds)]);
    expect(at("burnt")).toEqual([cooked + ticks(t.burnSeconds)]);
    expect(at("fireStart")).toEqual([cooked + ticks(t.burnSeconds + t.igniteSeconds)]);
    expect(ofKind(d, "burnt")).toEqual([{ e: "burnt", itemId: pan?.id }]);

    d.interact(0); // pick up the extinguisher
    expect(heldItem(d.state, 0)?.kind).toBe("extinguisher");
    d.walkToStation(0, PAN_STOVE);
    d.holdPrep(0, ticks(t.extinguishSeconds) - 1);
    expect(stationOf(d.state, PAN_STOVE).fire).not.toBeNull();
    d.holdPrep(0, 1);
    expect(at("fireOut")).toEqual([d.state.tick]);
    const out = d.state.tick;
    // Out before its 600th burning tick, so the fire never spread: no spread, no rng draw for one.
    expect(out - (at("fireStart")[0] ?? 0)).toBeLessThan(ticks(t.fireSpreadSeconds) - 1);
    expect(at("fireStart")).toHaveLength(1);
    expect(rngDraws(d.state)).toBe(ofKind(d, "orderNew").length);
    // The clamp leaves burnTicks at burnSeconds; heat runs again from this very tick (step 8 after step 5).
    expect(pan?.burnTicks).toBe(ticks(t.burnSeconds) + 1);
    d.until(() => at("fireStart").length === 2, 400);
    expect(at("fireStart")).toEqual([
      cooked + ticks(t.burnSeconds + t.igniteSeconds),
      out + ticks(t.igniteSeconds) - 1,
    ]);
  });
});

describe("two players in one tick", () => {
  /** Walks the slot to tile (tx, ty) and faces along (fx, fy). */
  function stand(d: Driver, slot: Slot, tx: number, ty: number, fx: number, fy: number): void {
    d.walkTo(slot, tx, ty);
    d.step({ [slot]: { mx: fx * 0.05, my: fy * 0.05 } });
    d.step({ [slot]: {} });
  }

  it("gives the plate both chefs press E on to the lower slot; the other is rejected", () => {
    const d = setup(false);
    use(d, PLATES, 0);
    stand(d, 0, 3, 3, 1, 0);
    d.interact(0); // the plate goes on counter 10
    stand(d, 1, 4, 2, 0, 1);
    const plate = stationItem(d.state, COUNTER);
    if (plate === null) throw new Error("no plate on counter 10");
    const from = d.events.length;
    d.step({ 0: { interact: true }, 1: { interact: true } });
    expect(d.events.slice(from)).toEqual([
      { e: "pickup", slot: 0, itemId: plate.id },
      { e: "interactRejected", slot: 1, reason: "nothing_to_take" },
    ]);
    expect(heldItem(d.state, 0)?.id).toBe(plate.id);
    expect(heldItem(d.state, 1)).toBeNull();
  });

  it("runs the steps of one tick in the contract's order (§3.15)", () => {
    // One tick, 1561, in which: pending events wait (step 1), slot 0's Space finishes a chop (step 5,
    // slot 0's prep), slot 1's E takes an egg (step 5, slot 1's interact: after slot 0's prep), the pan
    // finishes cooking (step 8) and the third order spawns (step 12).
    const d = setup(false);
    const T = 1561;
    use(d, EGG, 1);
    d.walkToStation(1, PAN_STOVE);
    d.until((s) => s.tick === T - ticks(6), 1200);
    d.interact(1); // the egg is heated from tick T − 359, so it is cooked in tick T
    use(d, CARROT, 0);
    use(d, BOARD, 0);
    d.walkToStation(1, EGG);
    d.until((s) => s.tick === T - 90, 1200);
    d.holdPrep(0, 89);
    const carrot = stationItem(d.state, BOARD);
    const egg = contentsOf(d.state, stationItem(d.state, PAN_STOVE) ?? fail())[0];
    // A drop and return of slot 1 queues pending events for tick T (its queue is cleared; it re-feeds).
    removeAndReturn(d.state, 1);
    const from = d.events.length;
    d.step({ 0: { prep: true }, 1: { interact: true } });
    expect(d.state.tick).toBe(T);
    const held = heldItem(d.state, 1);
    expect(d.events.slice(from)).toEqual([
      { e: "playerLeft", slot: 1 },
      { e: "playerBack", slot: 1 },
      { e: "chopDone", itemId: carrot?.id },
      { e: "pickup", slot: 1, itemId: held?.id },
      { e: "cookDone", itemId: egg?.id },
      { e: "orderNew", id: 3, recipeId: "fried-rice" },
    ]);
  });
});

function fail(): never {
  throw new Error("missing item");
}

/** setPlayerConnected false then true: playerLeft and playerBack wait in pendingEvents. */
function removeAndReturn(state: MatchState, slot: Slot): void {
  setPlayerConnected(state, slot, false);
  setPlayerConnected(state, slot, true);
}
