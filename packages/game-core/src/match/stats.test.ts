// Player statistics end to end (contracts §3.12): a scripted fried-rice match driven by inputs only
// (queueInput + tickMatch, through the driver), then buildResult. Slot 1 throws one extra onion that
// nobody catches, so itemsThrown is credited once, to slot 1, by a real Q input.
import type { GameEvent } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { contentsOf, stationItem } from "../items";
import { useFixtureContent } from "../testing/content";
import { createDriver, type Driver } from "../testing/driver";
import { LEVEL_KITCHEN, withLevel, withMenu } from "../testing/fixtures";
import { newMatch } from "../testing/match";
import { buildResult } from "./result";
import type { MatchState, Slot } from "./types";

useFixtureContent();

const LEVEL = withLevel(withMenu(LEVEL_KITCHEN, ["fried-rice"]), { durationSeconds: 120 });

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
const DIRTY_RETURN = 21;

function use(d: Driver, stationId: number, slot: Slot): void {
  d.walkToStation(slot, stationId);
  d.interact(slot);
}

function chopOntoPlate(d: Driver, crate: number): void {
  use(d, crate, 0);
  use(d, BOARD, 0);
  d.holdPrep(0, 90);
  d.interact(0);
  use(d, COUNTER, 0);
}

function cookedOn(s: MatchState, stationId: number): boolean {
  const vessel = stationItem(s, stationId);
  if (vessel === null) return false;
  const inside = contentsOf(s, vessel);
  return inside.length > 0 && inside.every((i) => i.state === "cooked");
}

function ofKind<K extends GameEvent["e"]>(d: Driver, e: K): Extract<GameEvent, { e: K }>[] {
  return d.events.filter((x): x is Extract<GameEvent, { e: K }> => x.e === e);
}

describe("player statistics by inputs only", () => {
  it("credits each action to the slot that did it, and buildResult reports them", () => {
    const d = createDriver(newMatch({ level: LEVEL, slots: [0, 1], seed: 3 }));
    d.until((s) => s.tick === s.startsAtTick, 200);

    // Slot 0: plate on the counter, carrot and onion chopped onto it.
    use(d, PLATES, 0);
    use(d, COUNTER, 0);
    chopOntoPlate(d, CARROT);
    chopOntoPlate(d, ONION);
    // Slot 1: an extra onion, thrown along row 6 at nothing: it goes to a counter.
    use(d, ONION, 1);
    d.walkTo(1, 2, 6);
    d.step({ 1: { mx: 0.05, my: 0 } }); // face +x
    d.throwItem(1);
    const thrown = d.events.find((e) => e.e === "throw");
    const onion = thrown !== undefined && "itemId" in thrown ? thrown.itemId : -1;
    d.until((s) => s.items.get(onion)?.loc.kind === "onStation", 60);
    expect(d.state.items.get(onion)?.loc).toEqual({ kind: "onStation", stationId: 15 });
    // Slot 1: the rice into the pot, then out of slot 0's way. The rice goes in shortly before the
    // egg, or it burns before the egg is cooked.
    use(d, RICE, 1);
    use(d, POT_STOVE, 1);
    d.walkTo(1, 1, 6);
    // Slot 0: the egg into the pan, wait for both, plate everything, serve.
    use(d, EGG, 0);
    use(d, PAN_STOVE, 0);
    d.until((s) => cookedOn(s, POT_STOVE) && cookedOn(s, PAN_STOVE), 1200);
    use(d, PAN_STOVE, 0);
    use(d, COUNTER, 0);
    use(d, PAN_STOVE, 0);
    use(d, POT_STOVE, 0);
    use(d, COUNTER, 0);
    use(d, POT_STOVE, 0);
    use(d, COUNTER, 0);
    use(d, WINDOW, 0);
    expect(ofKind(d, "orderServed")).toHaveLength(1);

    // The dirty plate comes back; slot 0 washes it.
    d.until(
      (s) => s.tick >= (d.eventTicks[d.events.findIndex((e) => e.e === "orderServed")] ?? 0) + 421,
      600,
    );
    use(d, DIRTY_RETURN, 0);
    use(d, SINK, 0);
    d.holdPrep(0, 200);
    expect(ofKind(d, "washDone")).toHaveLength(1);

    d.until((s) => s.phase === "finished", 8000);
    const result = buildResult(d.state);
    const served = ofKind(d, "orderServed")[0];
    expect(result.players.map((p) => p.stats)).toEqual([
      { ordersDelivered: 1, itemsChopped: 2, itemsCooked: 1, dishesWashed: 1, itemsThrown: 0 },
      { ordersDelivered: 0, itemsChopped: 0, itemsCooked: 1, dishesWashed: 0, itemsThrown: 1 },
    ]);
    expect(result.ordersCompleted).toBe(1);
    expect(d.events.filter((e) => e.e === "throw")).toEqual([
      { e: "throw", slot: 1, itemId: onion },
    ]);
    // Later orders expire inside the 120 s, each costing its penalty: the score is the serve's total
    // minus those penalties (the brief's "score equals the total" holds only before the first expiry).
    const penalties = ofKind(d, "orderExpired").reduce((sum, e) => sum + e.penalty, 0);
    expect(penalties).toBeGreaterThan(0);
    expect(result.score).toBe((served?.total ?? 0) - penalties);
  });
});
