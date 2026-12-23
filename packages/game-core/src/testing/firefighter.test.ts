// How the scripted chef deals with fires (firefighter.ts), on the fixture volcano that never erupts by
// itself: the test drops every ember.
import { describe, expect, it } from "vitest";
import { heldItem, stationItem } from "../items";
import { getPlayer, type MatchState } from "../match";
import { igniteStation } from "../processing";
import { cookAndServe, useStation } from "./bot";
import { useFixtureContent } from "./content";
import { createDriver, type Driver } from "./driver";
import { dangers, dodge, waitCarefully } from "./firefighter";
import { stationById } from "./kitchenMap";
import { newMatch } from "./match";
import { stepLimit } from "./moves";
import { startPlaying } from "./run";
import { eruptionOf, fireAt, LEVEL_QUIET_VOLCANO } from "./volcano";

useFixtureContent();

// Stations of the level (volcano.ts): 3 crate c (3,1), 9 crate u (9,1), 10 X (5,3), 11 C (2,4), 13 C (1,7).
const CARROTS = 3;
const HOME = 10;
const LONE_COUNTER = 11;

function kitchen(): { s: MatchState; d: Driver } {
  const s = newMatch({ level: LEVEL_QUIET_VOLCANO, slots: [0] });
  startPlaying(s);
  return { s, d: createDriver(s, { careful: true }) };
}

/** Embers that land on the tiles in `ticks` ticks. */
function throwEmbers(s: MatchState, ticks: number, ...tiles: [number, number][]): void {
  const env = eruptionOf(s);
  env.phase = 2;
  env.sinceTick = s.tick;
  env.embers = tiles.map(([x, y]) => ({ x, y, landTick: s.tick + ticks }));
}

/** A careful chef; as soon as a plate or bowl with food stands on a station, that station burns, once. */
function burnFirstDish(s: MatchState): Driver {
  let lit = false;
  const d = createDriver(s, {
    careful: true,
    onTick: () => {
      const dish = [...s.items.values()].find(
        (i) => i.kind === "container" && i.contents.length > 0,
      );
      if (lit || dish?.loc.kind !== "onStation") return;
      igniteStation(s, dish.loc.stationId, d.events);
      lit = true;
    },
  });
  return d;
}

const eventsOf = (d: Driver, e: string) => d.events.filter((x) => x.e === e);
const tileOf = (s: MatchState): [number, number] => {
  const body = getPlayer(s, 0)?.body;
  if (body === undefined) throw new Error("no chef");
  return [Math.floor(body.x), Math.floor(body.y)];
};

describe("the scripted chef and fires", () => {
  it("puts down its item, sprays the fire that closes the way, brings the extinguisher back, goes on", () => {
    const { s, d } = kitchen();
    useStation(d, 0, CARROTS, "take a carrot");
    const carrot = heldItem(s, 0);
    // The only tile the trash is used from.
    throwEmbers(s, 1, [4, 6]);
    d.idle(1);
    expect(fireAt(s, 4, 6)).not.toBeNull();
    useStation(d, 0, 16, "bin it");
    expect(eventsOf(d, "floorFireOut")).toEqual([
      expect.objectContaining({ x: 4, y: 6, sprayed: true }),
    ]);
    expect(eventsOf(d, "trash")).toEqual([expect.objectContaining({ itemId: carrot?.id })]);
    expect(stationItem(s, HOME)?.kind).toBe("extinguisher");
    expect(heldItem(s, 0)).toBeNull();
    expect(eventsOf(d, "interactRejected")).toEqual([]);
  });

  it("puts out the station it needs", () => {
    const { s, d } = kitchen();
    igniteStation(s, LONE_COUNTER, d.events);
    useStation(d, 0, CARROTS, "take a carrot");
    expect(stationById(s, LONE_COUNTER).fire).not.toBeNull(); // nothing worth saving: left alone
    useStation(d, 0, LONE_COUNTER, "put it down");
    expect(stationById(s, LONE_COUNTER).fire).toBeNull();
    expect(stationItem(s, LONE_COUNTER)?.def).toBe("carrot");
    expect(stationItem(s, HOME)?.kind).toBe("extinguisher");
  });

  it("fights unasked only what can get to a board or to something on a station", () => {
    const { s, d } = kitchen();
    // Beside the lone counter; beside the pot's stove; in the open.
    throwEmbers(s, 1, [3, 4], [6, 6], [8, 4]);
    d.idle(1);
    expect(dangers(s)).toEqual([{ kind: "tile", x: 6, y: 6 }]);
    useStation(d, 0, CARROTS, "take a carrot");
    expect(fireAt(s, 6, 6)).toBeNull();
    expect(fireAt(s, 3, 4)).not.toBeNull();
    expect(eventsOf(d, "fireStart")).toEqual([]);
  });

  it("works at a station again when an ember is on its way to the tile it stands on", () => {
    const { s, d } = kitchen();
    useStation(d, 0, CARROTS, "take a carrot");
    d.walkTo(0, 4, 6);
    throwEmbers(s, 60, [4, 6]);
    useStation(d, 0, 16, "bin it");
    expect(eventsOf(d, "trash")).toHaveLength(1);
    expect(eventsOf(d, "floorFireOut")).toEqual([
      expect.objectContaining({ x: 4, y: 6, sprayed: true }),
    ]);
  });

  it("steps off a tile on which an ember is about to land, and only then", () => {
    const { s, d } = kitchen();
    const [x, y] = tileOf(s);
    throwEmbers(s, 90, [x, y]);
    expect(dodge(d, 0)).toBe(false);
    d.idle(55);
    expect(dodge(d, 0)).toBe(true);
    expect(tileOf(s)).not.toEqual([x, y]);
    expect(fireAt(s, x, y)).toBeNull();
  });

  it("bins a dish that burnt with its station and cooks it again", () => {
    const { s } = kitchen();
    const recipeId = s.orders[0]?.recipeId;
    if (recipeId === undefined) throw new Error("no order");
    const watched = burnFirstDish(s);
    cookAndServe(watched, 0, recipeId);
    expect(eventsOf(watched, "fireStart").length).toBeGreaterThan(0);
    expect(eventsOf(watched, "trash").length).toBeGreaterThan(0);
    expect(eventsOf(watched, "orderServed")).toHaveLength(1);
    expect(eventsOf(watched, "dishRejected")).toEqual([]);
  });
});

describe("a match that ends under the chef", () => {
  const FINISHED = "the match has finished";

  /** The first error, which the bot wraps to name its step. */
  function rootOf(e: unknown): unknown {
    let error = e;
    while (error instanceof Error && error.cause !== undefined) error = error.cause;
    return error;
  }

  /**
   * Plays the script again and again, the match ending `every` ticks later each time, until it is done
   * before the end: so the end comes in every wait of the script. Returns how often it came first.
   */
  function endEverywhere(every: number, script: (s: MatchState, d: Driver) => void): number {
    for (let n = 0; n < 200; n++) {
      const { s, d } = kitchen();
      s.endsAtTick = s.tick + 1 + n * every;
      try {
        script(s, d);
        return n;
      } catch (e) {
        expect(String(rootOf(e))).toContain(FINISHED);
        expect(s.phase).toBe("finished");
      }
    }
    throw new Error("the script is never done");
  }

  it("ends a wait for something that never comes", () => {
    const { s, d } = kitchen();
    s.endsAtTick = s.tick + 50;
    expect(() => waitCarefully(d, 0, () => false, 10_000, "wait")).toThrow(FINISHED);
  });

  it("ends the walk to a station", () => {
    expect(endEverywhere(5, (_s, d) => d.walkToStation(0, LONE_COUNTER))).toBeGreaterThan(5);
  });

  it("ends the wait for an ember, the round with the extinguisher and the spraying", () => {
    const ends = endEverywhere(7, (s, d) => {
      useStation(d, 0, CARROTS, "take a carrot");
      throwEmbers(s, 60, [4, 6], [6, 6]);
      useStation(d, 0, 16, "bin it");
    });
    expect(ends).toBeGreaterThan(40);
  });

  it("ends a dish, and the tidying up after it burnt", () => {
    const ends = endEverywhere(61, (s) => {
      const recipeId = s.orders[0]?.recipeId;
      if (recipeId === undefined) throw new Error("no order");
      const d = burnFirstDish(s);
      cookAndServe(d, 0, recipeId);
      expect(eventsOf(d, "trash").length).toBeGreaterThan(0);
    });
    expect(ends).toBeGreaterThan(10);
  });
});

describe("stepLimit", () => {
  it("throws after so many steps, whatever the clock of the match says", () => {
    const { s, d } = kitchen();
    const limit = stepLimit(d, 30, "wait");
    const start = s.tick;
    expect(() => {
      for (;;) {
        limit();
        d.idle(1);
      }
    }).toThrow("wait: not done within 30 ticks");
    expect(s.tick - start).toBe(30);
  });

  it("throws when the loop goes round without a step", () => {
    const { d } = kitchen();
    const limit = stepLimit(d, 30, "wait");
    expect(() => {
      for (;;) limit();
    }).toThrow("wait: not done");
  });
});
