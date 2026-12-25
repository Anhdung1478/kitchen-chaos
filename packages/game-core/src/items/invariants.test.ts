import { describe, expect, it } from "vitest";
import type { MatchState, PlayerState, Slot } from "../match";
import { useFixtureContent } from "../testing/content";
import { LEVEL_KITCHEN, LEVEL_OPEN, LEVEL_WATER } from "../testing/fixtures";
import { give, ingredientInit, putIn, putOn, putOnFloor } from "../testing/items";
import { newMatch } from "../testing/match";
import { eruptionOf, LEVEL_VOLCANO } from "../testing/volcano";
import { checkInvariants } from "./invariants";
import { getItem, stationOf } from "./store";
import type { Item } from "./types";

useFixtureContent();

function player(s: MatchState, slot: Slot): PlayerState {
  const p = s.players.find((q) => q.slot === slot);
  if (p === undefined) throw new Error(`no player ${slot}`);
  return p;
}

/** The rule names of the violations, in report order, each once. */
function rules(s: MatchState): string[] {
  const names = checkInvariants(s).map((m) => m.slice(0, m.indexOf(":")));
  return names.filter((n, i) => names.indexOf(n) === i);
}

/**
 * A valid LEVEL_KITCHEN state with something in every kind of place: items 1–4 (pot 12, pan 16,
 * steamer 18, extinguisher 23); 5 rice and 6 egg in the pot; 7 a plate held by slot 0 (taken from
 * stack 7); 8 carrot in the plate; 9 carrot on counter 10; 10 onion on the floor at (3,2);
 * 11 pork on the grill 17 with burnTicks 40; 12 a dirty stack {1 plate} held by slot 1 (from the
 * dirty return 21).
 */
function rich(): { s: MatchState; ids: Record<string, number> } {
  const s = newMatch();
  const rice = putIn(s, 1, ingredientInit("rice"));
  const egg = putIn(s, 1, ingredientInit("egg"));
  stationOf(s, 7).clean -= 1;
  const plate = give(s, 0, { kind: "container", def: "plate", home: 7 });
  const inPlate = putIn(s, plate.id, ingredientInit("carrot", "chopped"));
  const carrot = putOn(s, 10, ingredientInit("carrot"));
  const onion = putOnFloor(s, 3, 2, ingredientInit("onion"));
  const pork = putOn(s, 17, ingredientInit("pork", "chopped"), { burnTicks: 40 });
  stationOf(s, 7).clean -= 1;
  const stack = give(s, 1, {
    kind: "dirty-stack",
    def: "dirty-stack",
    dirty: { plates: 1, bowls: 0 },
    home: 21,
  });
  const ids = {
    pot: 1,
    pan: 2,
    steamer: 3,
    extinguisher: 4,
    rice: rice.id,
    egg: egg.id,
    plate: plate.id,
    inPlate: inPlate.id,
    carrot: carrot.id,
    onion: onion.id,
    pork: pork.id,
    stack: stack.id,
  };
  return { s, ids };
}

function item(s: MatchState, id: number | undefined): Item {
  return getItem(s, id ?? -1);
}

describe("a floor item on a burning floor tile", () => {
  /** The pot (item 2) on floor tile (3,5) of the volcano, which is solid; fires on `burning`. */
  function potOnSolidTile(burning: [number, number][]): MatchState {
    const s = newMatch({ level: LEVEL_VOLCANO });
    const pot = getItem(s, 2);
    stationOf(s, 17).itemId = null;
    pot.loc = { kind: "onFloor", tx: 3, ty: 5 };
    expect(checkInvariants(s)).toEqual([]);
    s.level.world.solid[5 * s.level.width + 3] = 1;
    eruptionOf(s).fires = burning.map(([x, y]) => ({
      x,
      y,
      sinceTick: 0,
      spreadTicks: 0,
      sprayTicks: 0,
    }));
    return s;
  }

  it("is sound on a tile that burns", () => {
    expect(checkInvariants(potOnSolidTile([[3, 5]]))).toEqual([]);
  });

  it("is a violation on a solid tile without a fire, also when another tile burns", () => {
    expect(rules(potOnSolidTile([]))).toEqual(["floor tile"]);
    expect(rules(potOnSolidTile([[4, 5]]))).toEqual(["floor tile"]);
  });

  it("is a violation on a station, whatever burns", () => {
    const s = potOnSolidTile([[5, 5]]);
    getItem(s, 2).loc = { kind: "onFloor", tx: 5, ty: 5 }; // the board
    expect(rules(s)).toEqual(["floor tile"]);
  });
});

describe("checkInvariants on sound states", () => {
  it("returns [] for a fresh LEVEL_KITCHEN and LEVEL_WATER match, at every player count", () => {
    for (const level of [LEVEL_KITCHEN, LEVEL_WATER]) {
      for (const slots of [
        [0, 1],
        [0, 1, 2],
        [0, 1, 2, 3],
      ] as Slot[][]) {
        expect(checkInvariants(newMatch({ level, slots }))).toEqual([]);
      }
    }
  });

  it("returns [] for the rich state with an item in every kind of place", () => {
    expect(checkInvariants(rich().s)).toEqual([]);
  });
  it("returns [] for a fresh LEVEL_OPEN match at 2, 3 and 4 players", () => {
    for (const slots of [
      [0, 1],
      [0, 1, 2],
      [0, 1, 2, 3],
    ] as Slot[][]) {
      expect(checkInvariants(newMatch({ level: LEVEL_OPEN, slots }))).toEqual([]);
    }
  });
});

type Corruption = [string, (s: MatchState, ids: Record<string, number>) => void, string[]];

describe("checkInvariants names each corruption", () => {
  const CASES: Corruption[] = [
    // The brief's six.
    [
      "station.itemId pointing to the wrong item",
      (s, ids) => {
        stationOf(s, 10).itemId = ids.onion ?? 0;
      },
      ["station does not point back", "two locations"],
    ],
    [
      "an id twice in contents",
      (s, ids) => {
        item(s, ids.pot).contents.push(ids.rice ?? 0);
      },
      ["container does not point back", "two locations"],
    ],
    [
      "two floor items on one tile",
      (s, ids) => {
        const carrot = item(s, ids.carrot);
        stationOf(s, 10).itemId = null;
        carrot.loc = { kind: "onFloor", tx: 3, ty: 2 };
      },
      ["two items in one slot"],
    ],
    [
      "clean plates off by one",
      (s) => {
        stationOf(s, 7).clean += 1;
      },
      ["plate count"],
    ],
    [
      "the pan deleted from items",
      (s, ids) => {
        s.items.delete(ids.pan ?? 0);
      },
      ["missing item", "equipment"],
    ],
    [
      "a carrot with burnTicks 5 on a counter",
      (s, ids) => {
        item(s, ids.carrot).burnTicks = 5;
      },
      ["burn timer"],
    ],
    // One location per item.
    [
      "an item with no location",
      (s, ids) => {
        const onion = item(s, ids.onion) as unknown as { loc: unknown };
        onion.loc = undefined;
      },
      ["no location"],
    ],
    [
      "an item in two locations (on a counter and in a hand)",
      (s, ids) => {
        player(s, 1).heldItemId = ids.carrot ?? 0;
        s.items.delete(ids.stack ?? 0);
        stationOf(s, 21).dirtyPlates += 1; // keep the plate count right: only the hand is wrong
      },
      ["two locations"],
    ],
    [
      "two items on one station",
      (s, ids) => {
        const onion = item(s, ids.onion);
        onion.loc = { kind: "onStation", stationId: 10 };
      },
      ["station does not point back", "two items in one slot"],
    ],
    [
      "a held item whose holder does not point back",
      (s) => {
        player(s, 0).heldItemId = null;
      },
      ["holder does not point back"],
    ],
    [
      "a hand pointing at a missing item",
      (s) => {
        player(s, 0).heldItemId = 99;
      },
      ["holder does not point back", "missing item"],
    ],
    [
      "a removed player still holding",
      (s) => {
        player(s, 0).present = false;
      },
      ["absent holder"],
    ],
    // References to things that do not exist.
    [
      "a location naming a missing player",
      (s, ids) => {
        player(s, 1).heldItemId = null;
        item(s, ids.stack).loc = { kind: "held", slot: 3 };
      },
      ["missing player"],
    ],
    [
      "a location naming a missing station",
      (s, ids) => {
        stationOf(s, 10).itemId = null;
        item(s, ids.carrot).loc = { kind: "onStation", stationId: 99 };
      },
      ["missing station"],
    ],
    [
      "a location naming a missing container",
      (s, ids) => {
        item(s, ids.pot).contents = [ids.egg ?? 0];
        item(s, ids.rice).loc = { kind: "inContainer", containerId: 99 };
      },
      ["missing container"],
    ],
    [
      "a respawn at a missing station",
      (s) => {
        s.pendingRespawns.push({ def: "plate", homeStationId: 0, atTick: 1, dirty: null });
        stationOf(s, 7).clean -= 1;
      },
      ["missing station"],
    ],
    [
      "a containment cycle (the plate inside its own carrot)",
      (s, ids) => {
        const plate = item(s, ids.plate);
        const carrot = item(s, ids.inPlate);
        player(s, 0).heldItemId = null;
        plate.loc = { kind: "inContainer", containerId: carrot.id };
        carrot.contents.push(plate.id);
      },
      ["not a container", "not an ingredient", "containment cycle", "contents"],
    ],
    // Ids.
    [
      "an item id at or above nextItemId",
      (s) => {
        s.nextItemId -= 1;
      },
      ["unallocated id"],
    ],
    [
      "duplicate ids (one item stored under two keys)",
      (s, ids) => {
        s.items.set(50, item(s, ids.onion));
        s.nextItemId = 51;
      },
      ["item key", "duplicate id", "two items in one slot"],
    ],
    // Capacity, contents and counts.
    [
      "a steamer over capacity (3 > 2)",
      (s) => {
        putIn(s, 3, ingredientInit("rice"));
        putIn(s, 3, ingredientInit("egg"));
        const third = putOnFloor(s, 6, 2, ingredientInit("onion"));
        third.loc = { kind: "inContainer", containerId: 3 };
        item(s, 3).contents.push(third.id);
      },
      ["over capacity"],
    ],
    [
      "an ingredient with contents",
      (s, ids) => {
        const onion = item(s, ids.onion);
        const rice = item(s, ids.rice);
        item(s, ids.pot).contents = [ids.egg ?? 0];
        rice.loc = { kind: "inContainer", containerId: onion.id };
        onion.contents.push(rice.id);
      },
      ["not a container", "contents"],
    ],
    [
      "raw bread with a filling",
      (s) => {
        const bread = putOnFloor(s, 5, 2, ingredientInit("bread", "cooked"));
        putIn(s, bread.id, ingredientInit("pork", "cooked"));
        bread.state = "raw";
      },
      ["filled bread"],
    ],
    [
      "burnt bread with a filling that is not burnt",
      (s) => {
        const bread = putOnFloor(s, 5, 2, ingredientInit("bread", "cooked"));
        putIn(s, bread.id, ingredientInit("pork", "cooked"));
        bread.state = "burnt";
      },
      ["filled bread"],
    ],
    [
      "bread with four fillings",
      (s) => {
        const bread = putOnFloor(s, 5, 2, ingredientInit("bread", "cooked"));
        for (const def of ["pork", "egg", "carrot"]) {
          putIn(s, bread.id, ingredientInit(def, "cooked"));
        }
        const fourth = putOnFloor(s, 6, 2, ingredientInit("cucumber", "chopped"));
        fourth.loc = { kind: "inContainer", containerId: bread.id };
        bread.contents.push(fourth.id);
      },
      ["over capacity"],
    ],
    [
      "bread with the same filling twice",
      (s) => {
        const bread = putOnFloor(s, 5, 2, ingredientInit("bread", "cooked"));
        putIn(s, bread.id, ingredientInit("pork", "cooked"));
        const second = putOnFloor(s, 6, 2, ingredientInit("pork", "cooked"));
        second.loc = { kind: "inContainer", containerId: bread.id };
        bread.contents.push(second.id);
      },
      ["filled bread"],
    ],
    [
      "grilled bread with a burnt filling",
      (s) => {
        const bread = putOnFloor(s, 5, 2, ingredientInit("bread", "cooked"));
        putIn(s, bread.id, ingredientInit("pork", "cooked")).state = "burnt";
      },
      ["filled bread"],
    ],
    [
      "grilled bread with a raw filling",
      (s) => {
        const bread = putOnFloor(s, 5, 2, ingredientInit("bread", "cooked"));
        putIn(s, bread.id, ingredientInit("cucumber", "chopped")).state = "raw";
      },
      ["filled bread"],
    ],
    [
      "bread with a filling inside a plate",
      (s, ids) => {
        const bread = putOnFloor(s, 5, 2, ingredientInit("bread", "cooked"));
        putIn(s, bread.id, ingredientInit("pork", "cooked"));
        bread.loc = { kind: "inContainer", containerId: ids.plate ?? 0 };
        item(s, ids.plate).contents.push(bread.id);
      },
      ["filled bread"],
    ],
    [
      "a non-ingredient in a container",
      (s, ids) => {
        player(s, 1).heldItemId = null;
        item(s, ids.stack).loc = { kind: "inContainer", containerId: ids.plate ?? 0 };
        item(s, ids.plate).contents.push(ids.stack ?? 0);
      },
      ["not an ingredient"],
    ],
    [
      "a dirty stack with no dishes",
      (s, ids) => {
        item(s, ids.stack).dirty = { plates: 0, bowls: 0 };
        stationOf(s, 7).clean += 1;
      },
      ["dirty counts"],
    ],
    [
      "a plate with dirty counts",
      (s, ids) => {
        item(s, ids.plate).dirty = { plates: 1, bowls: 0 };
      },
      ["dirty counts"],
    ],
    [
      "a plate with a burn timer",
      (s, ids) => {
        item(s, ids.plate).burnTicks = 1;
      },
      ["burn timer"],
    ],
    [
      "equipment lost without a respawn",
      (s) => {
        s.items.delete(4);
        stationOf(s, 23).itemId = null;
      },
      ["equipment"],
    ],
    [
      "a negative station count",
      (s) => {
        stationOf(s, 20).workTicks = -1;
      },
      ["station count"],
    ],
    [
      "a dish more on the rack than there are",
      (s) => {
        stationOf(s, 19).rackBowls += 1;
      },
      ["bowl count"],
    ],
    [
      "clean dishes on a station that has no place for them",
      (s) => {
        stationOf(s, 7).clean -= 1;
        stationOf(s, 10).rackPlates = 1;
      },
      ["plate count", "station count"],
    ],
    [
      "a dish with food on a stack that has clean dishes",
      (s, ids) => {
        player(s, 0).heldItemId = null;
        item(s, ids.plate).loc = { kind: "onStation", stationId: 7 };
        stationOf(s, 7).itemId = ids.plate ?? 0;
      },
      ["last dish"],
    ],
    [
      "a dish without food on a stack station",
      (s) => {
        stationOf(s, 8).clean = 0;
        stationOf(s, 19).rackBowls = 1;
        const bowl = putOn(s, 11, { kind: "container", def: "bowl", home: 8 });
        stationOf(s, 11).itemId = null;
        bowl.loc = { kind: "onStation", stationId: 8 };
        stationOf(s, 8).itemId = bowl.id;
      },
      ["last dish"],
    ],
    [
      "food by itself on a stack station",
      (s, ids) => {
        stationOf(s, 8).clean = 0;
        stationOf(s, 19).rackBowls = 2;
        stationOf(s, 10).itemId = null;
        item(s, ids.carrot).loc = { kind: "onStation", stationId: 8 };
        stationOf(s, 8).itemId = ids.carrot ?? 0;
      },
      ["last dish"],
    ],
    // Places.
    [
      "a floor item on a wall",
      (s, ids) => {
        item(s, ids.onion).loc = { kind: "onFloor", tx: 0, ty: 3 };
      },
      ["floor tile"],
    ],
    [
      "a flying item with a NaN",
      (s, ids) => {
        item(s, ids.onion).loc = {
          kind: "flying",
          x: Number.NaN,
          y: 2.5,
          dirX: 1,
          dirY: 0,
          travelled: 0,
          thrower: 0,
        };
      },
      ["flying"],
    ],
    [
      "an item on a station that holds no items (the sink)",
      (s, ids) => {
        stationOf(s, 10).itemId = null;
        stationOf(s, 20).itemId = ids.carrot ?? 0;
        item(s, ids.carrot).loc = { kind: "onStation", stationId: 20 };
      },
      ["station holds no items"],
    ],
  ];

  it.each(CASES)("%s", (_name, corrupt, expected) => {
    const { s, ids } = rich();
    expect(checkInvariants(s)).toEqual([]);
    corrupt(s, ids);
    expect(rules(s)).toEqual(expected);
  });

  it("a bowl appearing from nowhere breaks the bowl count", () => {
    const { s } = rich();
    putOnFloor(s, 6, 6, { kind: "container", def: "bowl", home: 8 });
    expect(rules(s)).toEqual(["bowl count"]);
    expect(checkInvariants(s)).toEqual([
      "bowl count: 2 clean + 0 on racks + 1 items + 0 returning + 0 dirty on stations + 0 in dirty stacks + 0 respawning = 3, expected profile.bowlCount 2",
    ]);
  });

  it("has nothing against washed dishes on the rack and the last dish of a stack with food on it", () => {
    const { s } = rich();
    stationOf(s, 7).clean -= 1;
    stationOf(s, 8).clean -= 2;
    Object.assign(stationOf(s, 19), { rackPlates: 1, rackBowls: 1 });
    const bowl = putOn(s, 8, { kind: "container", def: "bowl", home: 8 });
    putIn(s, bowl.id, ingredientInit("egg", "cooked"));
    expect(checkInvariants(s)).toEqual([]);
  });

  it("names the places in its messages", () => {
    const { s, ids } = rich();
    stationOf(s, 10).itemId = ids.onion ?? 0;
    expect(checkInvariants(s)).toEqual([
      `station does not point back: item ${ids.carrot} is on station 10, which holds ${ids.onion}`,
      `two locations: station 10 refers to item ${ids.onion}, which is on the floor at (3,2)`,
    ]);
  });
});
