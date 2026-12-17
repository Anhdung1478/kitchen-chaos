// The gangplank through tickMatch and inputs (contracts §5.9): what a chef on the plank keeps, two
// chefs pushed off at once, a plank that starts retracted, and a retracted plank that inputs cannot
// cross. LEVEL_WATER row 2 is `#1..=..2#`: the plank is (4, 2), the decks are x 1–3 and x 5–7.
import { describe, expect, it } from "vitest";
import { tuning } from "../content";
import { checkInvariants, getItem, heldItem } from "../items";
import { isSolid } from "../physics";
import { useFixtureContent } from "../testing/content";
import { createDriver, type Driver } from "../testing/driver";
import { LEVEL_WATER, withLevel } from "../testing/fixtures";
import { give, ingredientInit } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { getPlayer } from "./players";
import type { MatchState, Slot } from "./types";

useFixtureContent();

const RETRACT_AT = 781;

function bodyOf(state: MatchState, slot: Slot) {
  const p = getPlayer(state, slot);
  if (p === null) throw new Error(`no player ${slot}`);
  return p.body;
}

/** Whether the chef's circle overlaps the plank tile (4, 2). */
function onPlank(state: MatchState, slot: Slot): boolean {
  const b = bodyOf(state, slot);
  const r = tuning().chefRadius;
  return b.x + r > 4 && b.x - r < 5 && b.y + r > 2 && b.y - r < 3;
}

function at(tick: number, level = LEVEL_WATER): Driver {
  const d = createDriver(newMatch({ level }));
  d.until((s) => s.tick === tick, tick + 1);
  return d;
}

describe("the gangplank pushing chefs off", () => {
  it("a chef on the plank keeps the item it holds through the push-off", () => {
    const d = at(RETRACT_AT - 1);
    placeChef(d.state, 0, 4.5, 2.5, 0);
    const pork = give(d.state, 0, ingredientInit("pork"));
    d.step({});
    const b = bodyOf(d.state, 0);
    expect([b.x, b.y]).toEqual([3.5, 2.5]);
    expect(heldItem(d.state, 0)?.id).toBe(pork.id);
    expect(getItem(d.state, pork.id).loc).toEqual({ kind: "held", slot: 0 });
  });

  it("two chefs on the plank, one on each half, go to opposite decks", () => {
    const d = at(RETRACT_AT - 1);
    placeChef(d.state, 0, 4.3, 2.5, 0);
    placeChef(d.state, 1, 4.7, 2.5, 0);
    d.step({});
    expect(isSolid(d.state.level.world, 4, 2)).toBe(true);
    expect(bodyOf(d.state, 0)).toMatchObject({ x: 3.5, y: 2.5, vx: 0, vy: 0 });
    expect(bodyOf(d.state, 1)).toMatchObject({ x: 5.5, y: 2.5, vx: 0, vy: 0 });
  });

  it("two chefs on the left half at once are both moved off, then separated without going back onto it", () => {
    const d = at(RETRACT_AT - 1);
    placeChef(d.state, 0, 4.2, 2.5, 0);
    placeChef(d.state, 1, 4.4, 2.5, 0);
    d.step({});
    expect(isSolid(d.state.level.world, 4, 2)).toBe(true);
    expect(onPlank(d.state, 0)).toBe(false);
    expect(onPlank(d.state, 1)).toBe(false);
    // Both were relocated to (3.5, 2.5), the deck tile nearest to each; the soft push then
    // separated them along +x, and tile collision kept slot 1 off the solid plank.
    const b0 = bodyOf(d.state, 0);
    const b1 = bodyOf(d.state, 1);
    expect(b0.x).toBeLessThan(b1.x);
    expect(b1.x).toBeCloseTo(4 - tuning().chefRadius, 12);
    const firstGap = b1.x - b0.x; // the bodies are live objects: keep the number
    expect(firstGap).toBeLessThan(2 * tuning().chefRadius);
    for (let i = 0; i < 60; i++) {
      d.step({});
      expect(onPlank(d.state, 0), `tick ${d.state.tick}`).toBe(false);
      expect(onPlank(d.state, 1), `tick ${d.state.tick}`).toBe(false);
    }
    const gap = Math.abs(bodyOf(d.state, 1).x - bodyOf(d.state, 0).x);
    expect(gap).toBeGreaterThan(firstGap);
  });
});

describe("the environment runs before the players (§3.15 step 4 before step 5)", () => {
  it("a chef walking right at full speed from x = 3.99 in the retract tick stops at 4 − chefRadius", () => {
    // Environment first: the plank is solid when the chef's input runs, so tile collision holds it
    // at 4 − r. Players first, the step would carry its centre onto the plank (x ≈ 4.06), and the
    // retract would then relocate it to (3.5, 2.5).
    const d = at(RETRACT_AT - 1);
    placeChef(d.state, 0, 3.99, 2.5, 0);
    bodyOf(d.state, 0).vx = tuning().walkSpeed;
    d.step({ 0: { mx: 1, my: 0 } });
    expect(d.state.tick).toBe(RETRACT_AT);
    expect(bodyOf(d.state, 0).x).toBeCloseTo(4 - tuning().chefRadius, 12);
  });
});

describe("a retracted plank", () => {
  it("cannot be walked onto: pushing right from (3.5, 2.5) stops at 4 − chefRadius, until it extends", () => {
    const d = at(RETRACT_AT);
    placeChef(d.state, 0, 3.5, 2.5, 0);
    for (let i = 0; i < 120; i++) {
      d.step({ 0: { mx: 1, my: 0 } });
      expect(bodyOf(d.state, 0).x, `tick ${d.state.tick}`).toBeLessThanOrEqual(
        4 - tuning().chefRadius,
      );
    }
    // Extended again at 1261: the same input walks across.
    d.until((s) => s.tick === 1261, 500);
    d.walkTo(0, 6, 2);
    expect(Math.floor(bodyOf(d.state, 0).x)).toBe(6);
  });

  it("a level with startsExtended: false starts retracted, extends after retractedSeconds and retracts again", () => {
    const level = withLevel(LEVEL_WATER, {
      id: "fx-water-retracted",
      environment: [
        { id: "gangplank", extendedSeconds: 10, retractedSeconds: 8, startsExtended: false },
      ],
    });
    const s = newMatch({ level });
    expect(s.env.map((e) => [e.phase, e.sinceTick])).toEqual([[1, 181]]);
    const d = createDriver(s);
    expect(isSolid(s.level.world, 4, 2)).toBe(true); // during the countdown too
    placeChef(s, 0, 3.5, 2.5, 0);
    const solid = new Map<number, boolean>();
    while (s.tick < 1300) {
      d.step(s.tick < 400 ? { 0: { mx: 1, my: 0 } } : {});
      solid.set(s.tick, isSolid(s.level.world, 4, 2));
      if (s.tick < 400) expect(onPlank(s, 0), `tick ${s.tick}`).toBe(false);
    }
    // 181 + 480 = 661 extended, 661 + 600 = 1261 retracted.
    expect([181, 660, 661, 1260, 1261].map((t) => solid.get(t))).toEqual([
      true,
      true,
      false,
      false,
      true,
    ]);
    expect(s.env.map((e) => [e.phase, e.sinceTick])).toEqual([[1, 1261]]);
    expect(checkInvariants(s)).toEqual([]);
  });
});
