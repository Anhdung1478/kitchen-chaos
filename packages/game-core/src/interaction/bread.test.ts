// Filling grilled bread without a plate (contracts §5.4, row 10; game design §5): every rule in both
// directions, the refusals, the limit, the way onto a plate, and that the client's prompt always says
// what the server does. Real content and a kitchen with everything, because the fixtures have one
// banh mi only.
import { listRecipes, type CookMethod, type ItemState } from "@kc/game-content";
import type { GameEvent, ItemSnap, StationSnap } from "@kc/shared";
import { describe, expect, it } from "vitest";
import {
  checkInvariants,
  contentsOf,
  createItem,
  dropHeldNearChef,
  heldItem,
  moveItem,
  stationItem,
  type Item,
} from "../items";
import { isWalkableTile } from "../level";
import { getPlayer, type MatchState, type Slot } from "../match";
import { MAX_FILLINGS } from "../recipes";
import { buildSnapshot } from "../snapshot";
import { ALL_KITCHEN } from "../testing/allKitchen";
import { useStation } from "../testing/bot";
import { stateDigest } from "../testing/digest";
import { createDriver, type Driver } from "../testing/driver";
import { withMenu } from "../testing/fixtures";
import { give, ingredientInit, putIn, putOn, putOnFloor } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { startPlaying } from "../testing/run";
import { resolveInteract } from "./apply";
import { promptFor } from "./prompt";
import { selectInteractRule } from "./rules";
import { resolveThrow } from "./throw";
import type { InteractRule, InteractView, ItemView, RejectReason } from "./types";
import { buildInteractView } from "./view";

const BREADS = listRecipes().filter((r) => r.components.some((c) => c.ingredient === "bread"));
const LEVEL = withMenu(
  ALL_KITCHEN,
  BREADS.map((r) => r.id),
);

type Look = readonly [def: string, state: ItemState, method?: CookMethod];
const PORK: Look = ["pork", "cooked", "grill"];
const EGG: Look = ["egg", "cooked", "fry"];
const LETTUCE: Look = ["lettuce", "chopped"];
const CUCUMBER: Look = ["cucumber", "chopped"];
const CARROT: Look = ["carrot", "chopped"];
const BREAD: Look = ["bread", "cooked", "grill"];

const init = ([def, state]: Look) => ingredientInit(def, state);
const extra = ([, , method]: Look) => ({ method: method ?? null });

function kitchen(): MatchState {
  return newMatch({ level: LEVEL });
}
function stationId(state: MatchState, type: string, nth = 0): number {
  const found = state.level.stations.filter((s) => s.type === type)[nth];
  if (found === undefined) throw new Error(`no ${type}`);
  return found.id;
}
/** The first free counter that a chef can stand in front of. */
function counterId(state: MatchState): number {
  const found = state.level.stations.find(
    (s) => s.type === "counter" && s.itemId === null && facing(state, s.x, s.y) !== null,
  );
  if (found === undefined) throw new Error("no counter");
  return found.id;
}
function facing(state: MatchState, x: number, y: number): [number, number, number] | null {
  for (const [dx, dy, f] of [
    [0, 1, 192],
    [0, -1, 64],
    [1, 0, 128],
    [-1, 0, 0],
  ] as const) {
    if (isWalkableTile(state.level, x + dx, y + dy)) return [x + dx + 0.5, y + dy + 0.5, f];
  }
  return null;
}
function standAt(state: MatchState, station: number, slot: Slot = 0): void {
  const s = state.level.stations[station - 1];
  const at = s === undefined ? null : facing(state, s.x, s.y);
  if (at === null) throw new Error(`nobody can stand at ${station}`);
  placeChef(state, slot, ...at);
}

/** What the client's prompt says, from the snapshot of this state. */
function clientRule(state: MatchState, slot: Slot): InteractRule {
  const snap = buildSnapshot(state, slot, true);
  const body = getPlayer(state, slot)?.body;
  if (body === undefined) throw new Error("no chef");
  return promptFor({
    slot,
    body,
    level: state.level,
    items: new Map((snap.items ?? []).map((i: ItemSnap) => [i.id, i])),
    stations: new Map((snap.stations ?? []).map((s: StationSnap) => [s.id, s])),
    menu: state.menu,
    justTook: false,
  }).interact;
}

/** Presses E, checks that the prompt said the same and that the state is sound; returns rule and events. */
function press(state: MatchState, slot: Slot = 0): { rule: InteractRule; events: GameEvent[] } {
  const rule = selectInteractRule(buildInteractView(state, slot));
  expect(clientRule(state, slot)).toEqual(rule);
  const before = stateDigest(state);
  const events: GameEvent[] = [];
  resolveInteract(state, slot, events);
  expect(checkInvariants(state)).toEqual([]);
  if (rule.kind === "reject") {
    expect(events).toEqual([{ e: "interactRejected", slot, reason: rule.reason }]);
    expect(stateDigest(state)).toBe(before);
  }
  return { rule, events };
}

const put = (state: MatchState, station: number, look: Look): Item =>
  putOn(state, station, init(look), extra(look));
const hold = (state: MatchState, look: Look, slot: Slot = 0): Item =>
  give(state, slot, init(look), extra(look));
function fill(state: MatchState, bread: Item, ...looks: Look[]): Item {
  for (const look of looks) putIn(state, bread.id, init(look), extra(look));
  return bread;
}
function plate(
  state: MatchState,
  to: { slot: Slot } | { station: number },
  ...looks: Look[]
): Item {
  const stack = state.level.stations.find((s) => s.type === "plate-stack");
  if (stack === undefined) throw new Error("no plates");
  stack.clean -= 1;
  const item = createItem(state, {
    kind: "container",
    def: "plate",
    home: stack.id,
    loc:
      "slot" in to ? { kind: "held", slot: to.slot } : { kind: "onStation", stationId: to.station },
  });
  return fill(state, item, ...looks);
}
const defs = (state: MatchState, item: Item): string[] => contentsOf(state, item).map((i) => i.def);

describe("filling grilled bread", () => {
  it("takes the ingredient in the hand: bread on a counter, on a crate and on the floor", () => {
    const onStation = (id: (s: MatchState) => number) => {
      const state = kitchen();
      const station = id(state);
      const bread = put(state, station, BREAD);
      standAt(state, station);
      return { state, bread };
    };
    const floor = () => {
      const state = kitchen();
      const bread = putOnFloor(state, 3, 3, init(BREAD), extra(BREAD));
      placeChef(state, 0, 3.5, 2.5, 64);
      return { state, bread };
    };
    for (const make of [
      () => onStation(counterId),
      () => onStation((s) => stationId(s, "crate")),
      floor,
    ]) {
      const { state, bread } = make();
      const where = { ...bread.loc };
      const pork = hold(state, PORK);
      const { rule, events } = press(state);
      expect(rule).toEqual({ kind: "addToBread" });
      expect(events).toEqual([{ e: "place", slot: 0, itemId: pork.id }]);
      expect(heldItem(state, 0)).toBeNull();
      expect(bread.contents).toEqual([pork.id]);
      expect(pork.loc).toEqual({ kind: "inContainer", containerId: bread.id });
      expect(pork.lastHandler).toBe(0);
      expect(bread.loc).toEqual(where);
    }
  });

  it("the bread in the hand takes the ingredient lying on a board, a grill, a counter or the floor", () => {
    const places: { look: Look; put: (s: MatchState) => Item }[] = [
      { look: CUCUMBER, put: (s) => at(s, stationId(s, "board"), CUCUMBER) },
      { look: PORK, put: (s) => at(s, stationId(s, "grill"), PORK) },
      { look: LETTUCE, put: (s) => at(s, counterId(s), LETTUCE) },
      {
        look: EGG,
        put: (s) => {
          placeChef(s, 0, 3.5, 2.5, 64);
          return putOnFloor(s, 3, 3, init(EGG), extra(EGG));
        },
      },
    ];
    function at(s: MatchState, station: number, look: Look): Item {
      standAt(s, station);
      return put(s, station, look);
    }
    for (const place of places) {
      const state = kitchen();
      const bread = hold(state, BREAD);
      const item = place.put(state);
      item.burnTicks = item.loc.kind === "onStation" && item.def === "pork" ? 100 : 0;
      const { rule, events } = press(state);
      expect(rule).toEqual({ kind: "fillBread" });
      expect(events).toEqual([{ e: "place", slot: 0, itemId: item.id }]);
      expect(heldItem(state, 0)?.id).toBe(bread.id);
      expect(bread.contents).toEqual([item.id]);
      expect(item.burnTicks).toBe(0);
    }
  });

  it("no dish asks for a raw filling (the store takes chopped and cooked ones only)", () => {
    const fillings = BREADS.flatMap((r) => r.components).filter((c) => c.ingredient !== "bread");
    expect(fillings.length).toBeGreaterThan(0);
    expect(fillings.filter((c) => c.state !== "chopped" && c.state !== "cooked")).toEqual([]);
  });

  it("a pan with a fried egg and bread, both ways: the egg moves, the pan stays and is empty", () => {
    const state = kitchen();
    const pan = [...state.items.values()].find((i) => i.def === "pan");
    if (pan?.loc.kind !== "onStation") throw new Error("no pan");
    const stove = pan.loc.stationId;
    const egg = putIn(state, pan.id, init(EGG), extra(EGG));
    pan.burnTicks = 100;
    const bread = hold(state, BREAD);
    standAt(state, stove);
    expect(press(state)).toEqual({
      rule: { kind: "fillBread" },
      events: [{ e: "place", slot: 0, itemId: bread.id }],
    });
    expect(bread.contents).toEqual([egg.id]);
    expect(pan.contents).toEqual([]);
    expect(pan.burnTicks).toBe(0);
    expect(stationItem(state, stove)?.id).toBe(pan.id);

    const other = kitchen();
    const heldPan = [...other.items.values()].find((i) => i.def === "pan");
    if (heldPan === undefined) throw new Error("no pan");
    moveItem(other, heldPan.id, { kind: "held", slot: 0 });
    putIn(other, heldPan.id, init(EGG), extra(EGG));
    const counter = counterId(other);
    const lying = put(other, counter, BREAD);
    standAt(other, counter);
    expect(press(other)).toEqual({
      rule: { kind: "addToBread" },
      events: [{ e: "place", slot: 0, itemId: lying.id }],
    });
    expect(defs(other, lying)).toEqual(["egg"]);
    expect(heldItem(other, 0)?.id).toBe(heldPan.id);
    expect(heldPan.contents).toEqual([]);
  });

  it("three fillings go in, one after the other, in any order the menu allows", () => {
    const state = kitchen();
    const counter = counterId(state);
    const bread = put(state, counter, BREAD);
    standAt(state, counter);
    for (const look of [CARROT, PORK, CUCUMBER]) {
      hold(state, look);
      expect(press(state).rule).toEqual({ kind: "addToBread" });
    }
    expect(defs(state, bread)).toEqual(["carrot", "pork", "cucumber"]);
  });
});

// ---- refusals, on views ------------------------------------------------------------------------

let nextId = 1;
const view = ([def, state, method]: Look, contents: Look[] = []): ItemView => ({
  id: nextId++,
  kind: "ingredient",
  def,
  state,
  method: method ?? null,
  contents: contents.map((c) => view(c)),
});
const vessel = (kind: "cookware" | "container", def: string, contents: Look[] = []): ItemView => ({
  id: nextId++,
  kind,
  def,
  state: null,
  method: null,
  contents: contents.map((c) => view(c)),
});
const onFloor = (held: ItemView, item: ItemView): InteractView => ({
  held,
  target: { kind: "floorItem", item },
  dropTile: null,
  menu: BREADS,
  justTook: false,
});
const at = (held: ItemView, type: "counter" | "grill" | "board", item: ItemView | null) => ({
  held,
  target: {
    kind: "station" as const,
    station: { id: 1, type, onFire: false, item, count: 0, crateIngredient: null },
  },
  dropTile: null,
  menu: BREADS,
  justTook: false,
});
const rej = (reason: RejectReason): InteractRule => ({ kind: "reject", reason });

/** The rule with the bread in the hand and with the bread lying there. */
function bothWays(bread: ItemView, other: ItemView): InteractRule[] {
  return [selectInteractRule(onFloor(other, bread)), selectInteractRule(onFloor(bread, other))];
}

describe("what bread refuses, in both directions", () => {
  it.each<[string, Look, RejectReason]>([
    ["raw pork", ["pork", "raw"], "not_in_recipe"],
    ["chopped pork that is not grilled", ["pork", "chopped"], "not_in_recipe"],
    ["burnt pork", ["pork", "burnt", "grill"], "burnt"],
    ["a boiled egg", ["egg", "cooked", "boil"], "not_in_recipe"],
    ["whole lettuce", ["lettuce", "raw"], "not_in_recipe"],
    ["boiled carrot", ["carrot", "cooked", "boil"], "not_in_recipe"],
    ["food of another dish", ["shrimp", "cooked", "steam"], "not_in_recipe"],
  ])("%s", (_name, look, reason) => {
    expect(bothWays(view(BREAD), view(look))).toEqual([rej(reason), rej(reason)]);
  });

  it("the same filling twice, and a combination no dish has", () => {
    expect(bothWays(view(BREAD, [PORK]), view(PORK))).toEqual(
      Array.from({ length: 2 }, () => rej("not_in_recipe")),
    );
    expect(bothWays(view(BREAD, [EGG]), view(CARROT))).toEqual(
      Array.from({ length: 2 }, () => rej("not_in_recipe")),
    );
  });

  it("a fourth filling is full, whatever the menu says", () => {
    expect(MAX_FILLINGS).toBe(3);
    const everything = BREADS[0];
    if (everything === undefined) throw new Error("no recipe");
    const components = [BREAD, PORK, EGG, LETTUCE, CUCUMBER].map(([ingredient, state, method]) => ({
      ingredient,
      state: state as "cooked" | "chopped",
      ...(method === undefined ? {} : { method }),
    }));
    const menu = [{ ...everything, components }];
    const bread = view(BREAD, [PORK, EGG, LETTUCE]);
    for (const v of [onFloor(view(CUCUMBER), bread), onFloor(bread, view(CUCUMBER))]) {
      expect(selectInteractRule({ ...v, menu })).toEqual(rej("full"));
    }
    const two = view(BREAD, [PORK, EGG]);
    expect(selectInteractRule({ ...onFloor(view(CUCUMBER), two), menu }).kind).toBe("addToBread");
  });

  it("cookware whose food is not done, burnt or not for bread", () => {
    const pan = (look: Look) => vessel("cookware", "pan", [look]);
    expect(bothWays(view(BREAD), pan(["egg", "raw"]))).toEqual([
      rej("not_cooked"),
      rej("not_cooked"),
    ]);
    expect(bothWays(view(BREAD), pan(["egg", "burnt", "fry"]))).toEqual([
      rej("burnt"),
      rej("burnt"),
    ]);
    const pot = vessel("cookware", "pot", [["egg", "cooked", "boil"]]);
    expect(bothWays(view(BREAD), pot)).toEqual([rej("not_in_recipe"), rej("not_in_recipe")]);
  });

  it("an empty pan: bread cannot be cooked there", () => {
    expect(bothWays(view(BREAD, [PORK]), vessel("cookware", "pan"))).toEqual([
      rej("occupied"),
      rej("cannot_process"),
    ]);
  });

  it("only grilled bread holds fillings: raw and burnt bread and other food are occupied", () => {
    for (const holder of [
      ["bread", "raw"],
      ["bread", "burnt", "grill"],
      CUCUMBER,
      PORK,
    ] as Look[]) {
      expect(bothWays(view(holder), view(LETTUCE))).toEqual([rej("occupied"), rej("occupied")]);
    }
  });

  it("two breads never combine", () => {
    expect(bothWays(view(BREAD), view(BREAD))).toEqual([rej("occupied"), rej("occupied")]);
    expect(bothWays(view(BREAD, [PORK]), view(BREAD, [EGG]))).toEqual([
      rej("occupied"),
      rej("occupied"),
    ]);
    expect(bothWays(view(BREAD, [PORK]), view(["bread", "raw"]))).toEqual([
      rej("occupied"),
      rej("occupied"),
    ]);
  });

  it("bread on a grill takes nothing until it is taken off", () => {
    expect(selectInteractRule(at(view(PORK), "grill", view(BREAD)))).toEqual(rej("occupied"));
    const pan = vessel("cookware", "pan", [EGG]);
    expect(selectInteractRule(at(pan, "grill", view(BREAD)))).toEqual(rej("occupied"));
  });

  it("filled bread goes on no grill, board or into cookware", () => {
    const filled = () => view(BREAD, [PORK]);
    expect(selectInteractRule(at(filled(), "grill", null))).toEqual(rej("cannot_process"));
    expect(selectInteractRule(at(filled(), "board", null))).toEqual(rej("cannot_process"));
    expect(selectInteractRule(at(filled(), "counter", vessel("cookware", "pot")))).toEqual(
      rej("cannot_process"),
    );
  });
});

describe("filled bread and a plate", () => {
  it("the bread in the hand goes onto the plate with its fillings, all direct contents of the plate", () => {
    const state = kitchen();
    const counter = counterId(state);
    const dish = plate(state, { station: counter }, CARROT);
    const bread = fill(state, hold(state, BREAD), PORK, CUCUMBER);
    const inside = [...bread.contents];
    standAt(state, counter);
    expect(press(state)).toEqual({
      rule: { kind: "addToContainer" },
      events: [{ e: "place", slot: 0, itemId: bread.id }],
    });
    expect(heldItem(state, 0)).toBeNull();
    expect(bread.contents).toEqual([]);
    expect([...dish.contents].sort()).toEqual([...inside, bread.id, dish.contents[0]].sort());
    for (const item of contentsOf(state, dish)) {
      expect(item.loc).toEqual({ kind: "inContainer", containerId: dish.id });
    }
  });

  it("the plate in the hand scoops up the bread with its fillings", () => {
    const state = kitchen();
    const counter = counterId(state);
    const dish = plate(state, { slot: 0 });
    const bread = fill(state, put(state, counter, BREAD), PORK, EGG, LETTUCE);
    standAt(state, counter);
    expect(press(state)).toEqual({
      rule: { kind: "scoopIngredient" },
      events: [{ e: "place", slot: 0, itemId: bread.id }],
    });
    expect(defs(state, dish).sort()).toEqual(["bread", "egg", "lettuce", "pork"]);
    expect(stationItem(state, counter)).toBeNull();
    expect(contentsOf(state, dish).every((i) => i.lastHandler === 0)).toBe(true);
  });

  it("is all or nothing: one content that does not fit keeps everything where it is", () => {
    const state = kitchen();
    const counter = counterId(state);
    const dish = plate(state, { station: counter }, EGG);
    const bread = fill(state, hold(state, BREAD), CUCUMBER, CARROT);
    standAt(state, counter);
    expect(press(state).rule).toEqual(rej("not_in_recipe"));
    expect(bread.contents).toHaveLength(2);
    expect(defs(state, dish)).toEqual(["egg"]);

    const other = kitchen();
    const place = counterId(other);
    plate(other, { slot: 0 }, PORK);
    fill(other, put(other, place, BREAD), PORK);
    standAt(other, place);
    expect(press(other).rule).toEqual(rej("not_in_recipe"));
  });

  it("a bowl refuses it, and burnt filled bread is refused as burnt", () => {
    expect(bothWays(view(BREAD, [PORK]), vessel("container", "bowl"))).toEqual([
      rej("not_in_recipe"),
      rej("not_in_recipe"),
    ]);
    const burnt = view(["bread", "burnt", "grill"], [["pork", "burnt", "grill"]]);
    expect(bothWays(burnt, vessel("container", "plate"))).toEqual([rej("burnt"), rej("burnt")]);
  });

  it("bread still goes onto a plate that has fillings", () => {
    expect(bothWays(view(BREAD), vessel("container", "plate", [PORK]))).toEqual([
      { kind: "scoopIngredient" },
      { kind: "addToContainer" },
    ]);
  });
});

describe("filled bread as one thing", () => {
  it("is refused at the serving window, with every filling of a dish in it", () => {
    const state = kitchen();
    fill(state, hold(state, BREAD), PORK);
    standAt(state, stationId(state, "serving-window"));
    expect(press(state).rule).toEqual(rej("nothing_to_serve"));
  });

  it("cannot be thrown; empty bread can", () => {
    const state = kitchen();
    const bread = fill(state, hold(state, BREAD), PORK);
    placeChef(state, 0, 3.5, 3.5, 0);
    const events: GameEvent[] = [];
    resolveThrow(state, 0, events);
    expect(events).toEqual([{ e: "interactRejected", slot: 0, reason: "not_throwable" }]);
    expect(heldItem(state, 0)?.id).toBe(bread.id);
    expect(getPlayer(state, 0)?.stats.itemsThrown).toBe(0);

    const other = kitchen();
    hold(other, BREAD);
    placeChef(other, 0, 3.5, 3.5, 0);
    const thrown: GameEvent[] = [];
    resolveThrow(other, 0, thrown);
    expect(thrown.map((e) => e.e)).toEqual(["throw"]);
  });

  it("the trash destroys the bread and its fillings", () => {
    const state = kitchen();
    const bread = fill(state, hold(state, BREAD), PORK, EGG);
    const gone = [bread.id, ...bread.contents];
    standAt(state, stationId(state, "trash"));
    expect(press(state).events).toEqual([{ e: "trash", slot: 0, itemId: bread.id }]);
    for (const id of gone) expect(state.items.has(id)).toBe(false);
    expect(state.snapshot.removedItems).toEqual(gone);
  });

  it("stays together when put down, picked up, dropped and dropped near a chef who leaves", () => {
    const state = kitchen();
    const bread = fill(state, hold(state, BREAD), PORK, EGG);
    const inside = [...bread.contents];
    const counter = counterId(state);
    standAt(state, counter);
    expect(press(state).rule).toEqual({ kind: "putDown" });
    expect(press(state).rule).toEqual({ kind: "pickUp" });
    placeChef(state, 0, 3.5, 2.5, 64);
    expect(press(state).rule).toEqual({ kind: "drop" });
    expect(bread.loc.kind).toBe("onFloor");
    expect(press(state).rule).toEqual({ kind: "pickUp" });
    dropHeldNearChef(state, 0, []);
    expect(bread.loc.kind).toBe("onFloor");
    expect(bread.contents).toEqual(inside);
    expect(checkInvariants(state)).toEqual([]);
  });
});

describe("a whole order", () => {
  /** A driver on the kitchen with one banh mi on the menu, its order open. */
  function driver(): Driver {
    const state = newMatch({ level: withMenu(ALL_KITCHEN, ["banh-mi"]) });
    startPlaying(state);
    const d = createDriver(state);
    d.until((s) => s.orders.length > 0, 600);
    return d;
  }

  it("is cooked, filled in the hand, plated and served, by inputs only", () => {
    const d = driver();
    const { state } = d;
    const go = (station: number, what: string) => {
      useStation(d, 0, station, what);
    };
    const crate = (def: string): number =>
      state.level.stations.find((s) => s.crateIngredient === def)?.id ?? 0;
    const free = (type: string): number =>
      state.level.stations.find((s) => s.type === type && s.itemId === null)?.id ?? 0;
    const until = (station: number, want: ItemState) => {
      const done = (s: MatchState) => stationItem(s, station)?.state === want;
      for (let n = 0; !done(state); n++) {
        if (n > 1200) throw new Error(`station ${station} never ${want}`);
        d.holdPrep(0, 1); // chops at a board; next to a grill it does nothing
      }
    };
    const chop = (def: string): number => {
      const board = free("board");
      go(crate(def), `take ${def}`);
      go(board, `${def} on the board`);
      until(board, "chopped");
      return board;
    };
    const grill = (from: number, what: string, to: number) => {
      const on = free("grill");
      go(from, `take ${what}`);
      go(on, `${what} on the grill`);
      until(on, "cooked");
      go(on, `${what} off the grill`);
      if (to > 0) go(to, `${what} aside`);
    };

    const counter = counterId(state);
    grill(chop("pork"), "pork", counter);
    const boards = [chop("cucumber"), chop("carrot")];
    grill(crate("bread"), "bread", 0);
    for (const station of [counter, ...boards]) go(station, "fill the bread in the hand");
    const bread = heldItem(state, 0);
    expect(bread === null ? [] : defs(state, bread)).toEqual(["pork", "cucumber", "carrot"]);

    // The serving window wants a plate, even for bread with everything in it.
    const hatch = stationId(state, "serving-window");
    expect(() => {
      go(hatch, "serve without a plate");
    }).toThrow(/nothing_to_serve/);

    go(counter, "bread aside");
    go(stationId(state, "plate-stack"), "take a plate");
    go(counter, "scoop up the bread");
    const dish = heldItem(state, 0);
    expect(dish === null ? [] : defs(state, dish).sort()).toEqual([
      "bread",
      "carrot",
      "cucumber",
      "pork",
    ]);
    go(hatch, "serve");
    expect(d.events.filter((e) => e.e === "orderServed")).toHaveLength(1);
    expect(state.scoring.score).toBeGreaterThan(0);
    expect(heldItem(state, 0)).toBeNull();
  });
});
