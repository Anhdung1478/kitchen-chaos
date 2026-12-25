import { itemKindOf, listIngredients, type CookMethod, type ItemState } from "@kc/game-content";
import type { ItemSnap, StationSnap } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { getItem, heldItem, moveItem } from "../items";
import { isWalkableTile } from "../level";
import { facingVector, type ChefBody } from "../physics";
import { getPlayer, type MatchState, type Slot } from "../match";
import { componentOf, isExactDish } from "../recipes";
import { createRng } from "../rng";
import { buildSnapshot } from "../snapshot";
import { useFixtureContent } from "../testing/content";
import { FIXTURE_COOKWARE, FIXTURE_INGREDIENTS, FIXTURE_RECIPES } from "../testing/fixtures";
import { give, ingredientInit, putIn, putOn, putOnFloor } from "../testing/items";
import { newMatch, placeChef } from "../testing/match";
import { dropEmbers, LEVEL_QUIET_VOLCANO } from "../testing/volcano";
import { startPlaying } from "../testing/run";
import { resolveInteract } from "./apply";
import { selectInteractRule, selectPrepKind } from "./rules";
import { findFireTarget, findTarget } from "./targeting";
import { buildInteractView } from "./view";
import { finishedDishOf, promptFor } from "./prompt";
import type { SnapViewInput } from "./types";

useFixtureContent();

// LEVEL_KITCHEN stations: 1 crate rice, 5 crate pork, 6 window, 7 plate stack, 8 bowl stack, 9 board,
// 10 counter, 12/16/26 stoves (1 pot on 12, 2 pan on 16), 17 grill, 18 stove with the steamer,
// 20 sink, 21 dirty return, 22 trash, 23 counter with the extinguisher.
const AT = {
  crate5: [5.5, 2.5, 192],
  plates7: [7.5, 2.5, 192],
  board9: [2.5, 3.5, 128],
  counter10: [3.5, 3.5, 0],
  stove12: [7.5, 3.5, 0],
} as const;

function inputFor(state: MatchState, slot: Slot): SnapViewInput {
  const snap = buildSnapshot(state, slot, true);
  const player = getPlayer(state, slot);
  if (player === null) throw new Error("no chef");
  const took = player.tookAtTick;
  return {
    slot,
    body: player.body,
    level: state.level,
    items: new Map((snap.items ?? []).map((i: ItemSnap) => [i.id, i])),
    stations: new Map((snap.stations ?? []).map((s: StationSnap) => [s.id, s])),
    menu: state.menu,
    orders: snap.orders ?? [],
    fires: (snap.env ?? []).flatMap((e) => (e.fires ?? []).map(([x, y]) => ({ x, y }))),
    justTook: took !== null && state.tick - took < 30,
  };
}

function stand(state: MatchState, at: keyof typeof AT): void {
  const [x, y, f] = AT[at];
  placeChef(state, 0, x, y, f);
}

function prompt(state: MatchState) {
  return promptFor(inputFor(state, 0));
}

describe("promptFor subjects", () => {
  it("empty hands at the pork crate: takeFromCrate, subject pork", () => {
    const state = newMatch();
    stand(state, "crate5");
    expect(prompt(state)).toMatchObject({
      interact: { kind: "takeFromCrate" },
      subject: "pork",
      target: { kind: "station", stationId: 5 },
    });
  });

  it("empty hands at the plate stack: takeClean, subject plate", () => {
    const state = newMatch();
    stand(state, "plates7");
    expect(prompt(state)).toMatchObject({ interact: { kind: "takeClean" }, subject: "plate" });
  });

  it("holding a carrot at the board: putDown, subject carrot", () => {
    const state = newMatch();
    give(state, 0, ingredientInit("carrot"));
    stand(state, "board9");
    expect(prompt(state)).toMatchObject({ interact: { kind: "putDown" }, subject: "carrot" });
  });

  it("holding a plate at a pot with cooked rice: pourFromCookware, subject pot", () => {
    const state = newMatch();
    const rice = putIn(state, 1, ingredientInit("rice", "cooked"), { method: "boil" });
    expect(rice.loc).toEqual({ kind: "inContainer", containerId: 1 });
    give(state, 0, { kind: "container", def: "plate" });
    stand(state, "stove12");
    expect(prompt(state)).toMatchObject({
      interact: { kind: "pourFromCookware" },
      subject: "pot",
    });
  });

  it("a rejected interact is still returned, with subject null", () => {
    const state = newMatch();
    give(state, 0, { kind: "container", def: "plate" });
    stand(state, "board9");
    expect(prompt(state)).toMatchObject({
      interact: { kind: "reject", reason: "not_accepted" },
      subject: null,
    });
  });
});

describe("promptFor prep", () => {
  it("empty hands at the board with a raw carrot: chop", () => {
    const state = newMatch();
    putOn(state, 9, ingredientInit("carrot"));
    stand(state, "board9");
    expect(prompt(state).prep).toBe("chop");
  });

  it("holding the extinguisher facing a burning counter: spray; no fire: null", () => {
    const state = newMatch();
    const ext = getItem(state, 4);
    expect(ext.def).toBe("extinguisher");
    state.items.delete(ext.id);
    const counter = state.level.stations[23 - 1];
    if (counter === undefined) throw new Error("no counter");
    counter.itemId = null;
    state.items.set(ext.id, ext);
    ext.loc = { kind: "held", slot: 0 };
    const p = getPlayer(state, 0);
    if (p === null) throw new Error("no player");
    p.heldItemId = ext.id;
    placeChef(state, 0, 5.5, 6.5, 64);
    expect(prompt(state).prep).toBeNull();
    counter.fire = { spreadTicks: 0, sprayTicks: 0 };
    expect(prompt(state).prep).toBe("spray");
  });
});

describe("promptFor at a burning floor tile", () => {
  /** Tile (3,5) burns with the pot (item 2) on it; slot 0 stands right of it, facing it. */
  function burning(): MatchState {
    const state = newMatch({ level: LEVEL_QUIET_VOLCANO });
    startPlaying(state);
    moveItem(state, 2, { kind: "onFloor", tx: 3, ty: 5 });
    dropEmbers(state, [3, 5]);
    placeChef(state, 0, 4.5, 5.5, 128);
    return state;
  }

  it("offers spraying it to a chef with the extinguisher, and to nobody else", () => {
    const state = burning();
    expect(prompt(state).prep).toBeNull();
    moveItem(state, 1, { kind: "held", slot: 0 });
    expect(prompt(state).prep).toBe("spray");
    placeChef(state, 0, 4.5, 5.5, 0); // the back to it
    expect(prompt(state).prep).toBeNull();
  });

  it("never offers E on it, with empty hands or full ones", () => {
    const state = burning();
    expect(prompt(state)).toMatchObject({
      target: null,
      interact: { kind: "reject", reason: "no_target" },
      subject: null,
    });
    give(state, 0, ingredientInit("carrot"));
    expect(prompt(state)).toMatchObject({
      target: null,
      interact: { kind: "reject", reason: "no_target" },
      subject: null,
    });
  });

  it("without the list of fires nothing burns", () => {
    const state = burning();
    moveItem(state, 1, { kind: "held", slot: 0 });
    const { fires, ...rest } = inputFor(state, 0);
    expect(fires).toEqual([{ x: 3, y: 5 }]);
    expect(promptFor(rest).prep).toBeNull();
  });
});

// ---- the agreement property --------------------------------------------------------------

const INGREDIENTS = ["rice", "egg", "carrot", "onion", "pork", "bread", "cucumber"] as const;
const STATES: ItemState[] = ["raw", "chopped", "chopped", "cooked", "cooked", "raw", "burnt"];
const METHODS: (CookMethod | null)[] = [null, "boil", "fry"];

function pick<T>(rng: ReturnType<typeof createRng>, list: readonly T[]): T {
  const v = list[Math.floor(rng.next() * list.length)];
  if (v === undefined) throw new Error("empty list");
  return v;
}

function randomIngredient(rng: ReturnType<typeof createRng>) {
  return {
    init: ingredientInit(pick(rng, INGREDIENTS), pick(rng, STATES)),
    method: pick(rng, METHODS),
  };
}

/** Half the time one tile from a random station, facing it; otherwise any walkable spot and facing. */
function placeSomewhere(state: MatchState, slot: Slot, rng: ReturnType<typeof createRng>): void {
  const level = state.level;
  if (rng.next() < 0.9) {
    const loaded = level.stations.filter((st) => st.itemId !== null);
    const type = pick(rng, [...new Set(level.stations.map((st) => st.type))]);
    const ofType = level.stations.filter((st) => st.type === type);
    const s = pick(rng, rng.next() < 0.4 && loaded.length > 0 ? loaded : ofType);
    const facing = pick(rng, [0, 64, 128, 192]);
    const f = facingVector(facing);
    const x = s.x + 0.5 - f.x;
    const y = s.y + 0.5 - f.y;
    if (isWalkableTile(level, Math.floor(x), Math.floor(y))) {
      placeChef(state, slot, x, y, facing);
      return;
    }
  }
  for (;;) {
    const tx = Math.floor(rng.next() * level.width);
    const ty = Math.floor(rng.next() * level.height);
    if (!isWalkableTile(level, tx, ty)) continue;
    const facing = Math.floor(rng.next() * 256);
    placeChef(state, slot, tx + 0.15 + rng.next() * 0.7, ty + 0.15 + rng.next() * 0.7, facing);
    return;
  }
}

function orderAll(state: MatchState, recipes: readonly string[]): void {
  state.orders = recipes.map((recipeId, i) => ({
    id: i + 1,
    recipeId,
    spawnTick: 0,
    durationTicks: 3600,
    expiresAtTick: 3600,
  }));
}

/** A dish with 1 to 3 things on it for a stack station without clean dishes. */
function randomLastDish(state: MatchState, stationId: number, rng: ReturnType<typeof createRng>) {
  const def = stationId === 7 ? "plate" : "bowl";
  const c = putOn(state, stationId, { kind: "container", def });
  const n = 1 + rng.int(3);
  for (let i = 0; i < n; i++) {
    const { init, method } = randomIngredient(rng);
    putIn(state, c.id, init, method === null ? undefined : { method });
  }
}

function randomState(rng: ReturnType<typeof createRng>): MatchState {
  const state = newMatch();
  orderAll(
    state,
    Array.from({ length: rng.int(4) }, () => state.menu[rng.int(state.menu.length)]?.id ?? ""),
  );
  const level = state.level;
  const holders = level.stations.filter((s) =>
    ["counter", "board", "stove", "grill", "crate"].includes(s.type),
  );
  // Ingredients and containers on free stations.
  for (const s of holders) {
    if (s.itemId !== null || rng.next() < 0.5) continue;
    const roll = rng.next();
    if (roll < 0.5) {
      const { init, method } = randomIngredient(rng);
      putOn(state, s.id, init, method === null ? undefined : { method });
    } else if (roll < 0.85) {
      const def = rng.next() < 0.7 ? "plate" : "bowl";
      const c = putOn(state, s.id, { kind: "container", def });
      const n = Math.floor(rng.next() * 4);
      for (let i = 0; i < n; i++) {
        const { init, method } = randomIngredient(rng);
        putIn(state, c.id, init, method === null ? undefined : { method });
      }
    }
  }
  // Cookware contents.
  for (const [id, capacity] of [
    [1, 4],
    [2, 1],
    [3, 2],
  ] as const) {
    const n = rng.next() < 0.6 ? 0 : Math.floor(rng.next() * (capacity + 1));
    for (let i = 0; i < n; i++) {
      const { init, method } = randomIngredient(rng);
      putIn(state, id, init, method === null ? undefined : { method });
    }
  }
  // Floor items.
  for (let i = 0; i < 4; i++) {
    const tx = 1 + Math.floor(rng.next() * (level.width - 2));
    const ty = 1 + Math.floor(rng.next() * (level.height - 2));
    if (!isWalkableTile(level, tx, ty) || level.stationIdAt[ty * level.width + tx] !== 0) continue;
    if (
      [...state.items.values()].some(
        (it) => it.loc.kind === "onFloor" && it.loc.tx === tx && it.loc.ty === ty,
      )
    )
      continue;
    putOnFloor(state, tx, ty, randomIngredient(rng).init);
  }
  // Stack counts, fire.
  for (const s of level.stations) {
    if (s.type === "sink" || s.type === "dirty-return") {
      s.dirtyPlates = Math.floor(rng.next() * 3);
      s.dirtyBowls = Math.floor(rng.next() * 2);
    } else if (s.type === "plate-stack" || s.type === "bowl-stack") {
      s.clean = Math.floor(rng.next() * 3);
      if (s.clean === 0 && rng.next() < 0.5) randomLastDish(state, s.id, rng);
    } else if (s.type === "dish-rack") {
      s.rackPlates = rng.int(3);
      s.rackBowls = rng.int(3);
    }
    if (rng.next() < 0.04) s.fire = { spreadTicks: 0, sprayTicks: 0 };
  }
  // Held items and poses. Moving a held item out of the way is not needed: held is a fresh item.
  for (const slot of [0, 1] as const) {
    const roll = rng.next();
    if (roll < 0.25) {
      give(state, slot, randomIngredient(rng).init);
    } else if (roll < 0.5) {
      const c = give(state, slot, { kind: "container", def: rng.next() < 0.7 ? "plate" : "bowl" });
      const n = Math.floor(rng.next() * 3);
      for (let i = 0; i < n; i++) putIn(state, c.id, randomIngredient(rng).init);
    } else if (roll < 0.6) {
      give(state, slot, { kind: "extinguisher", def: "extinguisher" });
    } else if (roll < 0.8) {
      const d = give(state, slot, {
        kind: "dirty-stack",
        def: "dirty-stack",
        dirty: { plates: 1, bowls: 0 },
      });
      expect(d.kind).toBe("dirty-stack");
    }
    placeSomewhere(state, slot, rng);
  }
  return state;
}

/** What selectPrepKind gets: the id of the burning station in the aim (these states have no floor fires), or null. */
function fireSignal(state: MatchState, body: ChefBody): number | null {
  const t = findFireTarget(
    body,
    state.level.stations.filter((s) => s.fire !== null),
    [],
  );
  return t?.kind === "station" ? t.id : null;
}

/** Asserts the snapshot prompt equals the server's selection for `slot`; returns the rule label. */
function expectAgreement(state: MatchState, slot: Slot): string {
  const view = buildInteractView(state, slot);
  const body = getPlayer(state, slot)?.body;
  if (body === undefined) throw new Error("no chef");
  const serverTarget = findTarget(body, {
    stations: state.level.stations,
    floorItems: [...state.items.values()].flatMap((i) =>
      i.loc.kind === "onFloor" ? [{ id: i.id, tx: i.loc.tx, ty: i.loc.ty }] : [],
    ),
  });
  const serverRule = selectInteractRule(view);
  const serverPrep = selectPrepKind(view, fireSignal(state, body));
  const p = promptFor(inputFor(state, slot));
  expect(p.interact).toEqual(serverRule);
  expect(p.target).toEqual(serverTarget);
  expect(p.prep).toEqual(serverPrep);
  return serverRule.kind === "reject" ? `reject:${serverRule.reason}` : serverRule.kind;
}

describe("promptFor agrees with the server's rule selection", () => {
  it("names the dish the rack gives, for every mix of dishes and orders", () => {
    const seen = new Set<string>();
    for (const [plates, bowls] of [
      [2, 0],
      [0, 2],
      [2, 2],
    ] as const) {
      for (const recipes of [[], ["ramen"], ["fried-rice", "ramen"], ["ramen", "ramen"]]) {
        const state = newMatch();
        const [rack] = state.level.stations.filter((s) => s.type === "dish-rack");
        if (rack === undefined) throw new Error("no rack");
        Object.assign(rack, { rackPlates: plates, rackBowls: bowls });
        for (const s of state.level.stations) if (s.clean > 0) s.clean = 1;
        orderAll(state, recipes);
        placeChef(state, 0, 1.5, 6.5, 64);
        expect(expectAgreement(state, 0)).toBe("takeClean");
        const { subject, interact } = prompt(state);
        expect(interact).toEqual({ kind: "takeClean", dish: subject });
        resolveInteract(state, 0, []);
        expect(heldItem(state, 0)?.def).toBe(subject);
        seen.add(`${plates}/${bowls} ${subject}`);
      }
    }
    expect([...seen].sort()).toEqual(["0/2 bowl", "2/0 plate", "2/2 bowl", "2/2 plate"]);
  });

  it("names the same rule, target and prep over 300 random states", () => {
    const rng = createRng(11);
    const kinds = new Set<string>();
    const preps = new Set<string | null>();
    for (let n = 0; n < 300; n++) {
      const state = randomState(rng);
      for (const slot of [0, 1] as const) {
        const player = getPlayer(state, slot);
        if (player !== null && n % 2 === 1) player.tookAtTick = state.tick;
        kinds.add(expectAgreement(state, slot));
        const view = buildInteractView(state, slot);
        const body = getPlayer(state, slot)?.body;
        if (body === undefined) throw new Error("no chef");
        preps.add(selectPrepKind(view, fireSignal(state, body)));
      }
    }
    expect(kinds.size).toBeGreaterThanOrEqual(12);
    expect([...kinds].some((k) => k.startsWith("reject:"))).toBe(true);
    expect(preps.has(null)).toBe(true);
    expect(preps.has("chop") || preps.has("wash") || preps.has("spray")).toBe(true);
  });

  const STAGED: [string, (state: MatchState) => void][] = [
    ["takeFromCrate", (st) => placeChef(st, 0, 5.5, 2.5, 192)],
    ["takeClean", (st) => placeChef(st, 0, 7.5, 2.5, 192)],
    [
      "takeDirty",
      (st) => {
        const ret = st.level.stations[21 - 1];
        if (ret === undefined) throw new Error("no return");
        ret.dirtyPlates = 1;
        placeChef(st, 0, 3.5, 6.5, 64);
      },
    ],
    [
      "loadSink",
      (st) => {
        give(st, 0, { kind: "dirty-stack", def: "dirty-stack", dirty: { plates: 1, bowls: 0 } });
        placeChef(st, 0, 2.5, 6.5, 64);
      },
    ],
    [
      "pickUp",
      (st) => {
        putOn(st, 10, ingredientInit("carrot"));
        placeChef(st, 0, 3.5, 3.5, 0);
      },
    ],
    [
      "putDown",
      (st) => {
        give(st, 0, ingredientInit("carrot"));
        placeChef(st, 0, 2.5, 3.5, 128);
      },
    ],
    [
      "putDown",
      (st) => {
        give(st, 0, { kind: "container", def: "plate" });
        placeChef(st, 0, 7.5, 2.5, 192);
      },
    ],
    [
      "putDown",
      (st) => {
        const stove = st.level.stations[26 - 1];
        if (stove === undefined) throw new Error("no stove");
        stove.fire = { spreadTicks: 0, sprayTicks: 0 };
        give(st, 0, { kind: "cookware", def: "pot" });
        placeChef(st, 0, 8.5, 6.5, 64);
      },
    ],
    [
      "reject:not_accepted",
      (st) => {
        placeChef(st, 0, 7.5, 2.5, 192);
        resolveInteract(st, 0, []); // a plate off the stack
        st.tick += 29;
      },
    ],
    [
      "putDown",
      (st) => {
        placeChef(st, 0, 7.5, 2.5, 192);
        resolveInteract(st, 0, []);
        st.tick += 30;
      },
    ],
    [
      "reject:on_fire",
      (st) => {
        const stove = st.level.stations[12 - 1];
        if (stove === undefined) throw new Error("no stove");
        stove.fire = { spreadTicks: 0, sprayTicks: 0 };
        placeChef(st, 0, 7.5, 3.5, 0);
        resolveInteract(st, 0, []); // the pot off the burning stove
      },
    ],
    [
      "sendBack",
      (st) => {
        give(st, 0, { kind: "extinguisher", def: "extinguisher" });
        placeChef(st, 0, 4.5, 6.5, 64);
      },
    ],
    [
      "addToCookware",
      (st) => {
        give(st, 0, ingredientInit("rice"));
        placeChef(st, 0, 7.5, 3.5, 0);
      },
    ],
    [
      "addToContainer",
      (st) => {
        putOn(st, 10, { kind: "container", def: "plate" });
        give(st, 0, ingredientInit("carrot", "chopped"));
        placeChef(st, 0, 3.5, 3.5, 0);
      },
    ],
    [
      "addToContainer",
      (st) => {
        const [plates] = st.level.stations.filter((s) => s.type === "plate-stack");
        if (plates === undefined) throw new Error("no plates");
        plates.clean = 1;
        give(st, 0, ingredientInit("carrot", "chopped"));
        placeChef(st, 0, 7.5, 2.5, 192);
      },
    ],
    [
      "scoopIngredient",
      (st) => {
        putOn(st, 10, ingredientInit("carrot", "chopped"));
        give(st, 0, { kind: "container", def: "plate" });
        placeChef(st, 0, 3.5, 3.5, 0);
      },
    ],
    [
      "pourIntoContainer",
      (st) => {
        putOn(st, 10, { kind: "container", def: "plate" });
        const pot = give(st, 0, { kind: "cookware", def: "pot" });
        putIn(st, pot.id, ingredientInit("rice", "cooked"), { method: "boil" });
        placeChef(st, 0, 3.5, 3.5, 0);
      },
    ],
    [
      "pourFromCookware",
      (st) => {
        putIn(st, 1, ingredientInit("rice", "cooked"), { method: "boil" });
        give(st, 0, { kind: "container", def: "plate" });
        placeChef(st, 0, 7.5, 3.5, 0);
      },
    ],
    [
      "serve",
      (st) => {
        const plate = give(st, 0, { kind: "container", def: "plate" });
        putIn(st, plate.id, ingredientInit("carrot", "chopped"));
        placeChef(st, 0, 6.5, 2.5, 192);
      },
    ],
    [
      "trash",
      (st) => {
        give(st, 0, ingredientInit("carrot"));
        placeChef(st, 0, 4.5, 6.5, 64);
      },
    ],
    ["reject:nothing_to_take", (st) => placeChef(st, 0, 3.5, 6.5, 64)],
    ["reject:no_target", (st) => placeChef(st, 0, 5.5, 5.5, 0)],
    [
      "reject:no_target",
      (st) => {
        give(st, 0, ingredientInit("carrot"));
        placeChef(st, 0, 5.5, 5.5, 0);
      },
    ],
    [
      "pickUp",
      (st) => {
        putOnFloor(st, 3, 5, ingredientInit("carrot", "chopped"));
        placeChef(st, 0, 4.5, 5.5, 128);
      },
    ],
    [
      "scoopIngredient",
      (st) => {
        putOnFloor(st, 3, 5, ingredientInit("carrot", "chopped"));
        give(st, 0, { kind: "container", def: "plate" });
        placeChef(st, 0, 4.5, 5.5, 128);
      },
    ],
  ];

  it.each(STAGED)("agrees on the staged %s case", (label, setup) => {
    const state = newMatch();
    setup(state);
    expect(expectAgreement(state, 0)).toBe(label);
  });
});

// ---- finishedDishOf ----------------------------------------------------------------------

function snap(
  id: number,
  def: string,
  loc: ItemSnap["loc"],
  state?: ItemSnap["state"],
  method?: ItemSnap["method"],
): ItemSnap {
  const s: ItemSnap = { id, def, loc };
  if (state !== undefined) s.state = state;
  if (method !== undefined) s.method = method;
  return s;
}

function table(...snaps: ItemSnap[]): Map<number, ItemSnap> {
  return new Map(snaps.map((s) => [s.id, s]));
}

const MENU = FIXTURE_RECIPES;

describe("finishedDishOf", () => {
  const plate = snap(10, "plate", { t: "station", id: 10 });
  const rice = snap(11, "rice", { t: "in", item: 10, index: 2 }, "cooked", "boil");
  const egg = snap(12, "egg", { t: "in", item: 10, index: 0 }, "cooked", "fry");
  const carrot = snap(13, "carrot", { t: "in", item: 10, index: 3 }, "chopped");
  const onion = snap(14, "onion", { t: "in", item: 10, index: 1 }, "chopped");

  it("returns fried-rice for the four components in any index order", () => {
    const dish = finishedDishOf(plate, table(plate, rice, egg, carrot, onion), MENU);
    expect(dish?.id).toBe("fried-rice");
  });

  it("returns null for three components", () => {
    expect(finishedDishOf(plate, table(plate, rice, egg, carrot), MENU)).toBeNull();
  });

  it("returns null for the same four in a bowl", () => {
    const bowl = snap(10, "bowl", { t: "station", id: 10 });
    expect(finishedDishOf(bowl, table(bowl, rice, egg, carrot, onion), MENU)).toBeNull();
  });

  it("returns null when the egg was boiled, not fried", () => {
    const boiled = snap(12, "egg", { t: "in", item: 10, index: 0 }, "cooked", "boil");
    expect(finishedDishOf(plate, table(plate, rice, boiled, carrot, onion), MENU)).toBeNull();
  });

  it("returns null for a pot, an empty plate and a plate holding a non-ingredient", () => {
    const pot = snap(10, "pot", { t: "station", id: 12 });
    expect(finishedDishOf(pot, table(pot, rice, egg, carrot, onion), MENU)).toBeNull();
    expect(finishedDishOf(plate, table(plate), MENU)).toBeNull();
    const pan = snap(15, "pan", { t: "in", item: 10, index: 4 });
    expect(finishedDishOf(plate, table(plate, rice, egg, carrot, onion, pan), MENU)).toBeNull();
  });

  /** Stages an exact dish (or a near miss) for each fixture recipe on free holder stations. */
  function stageDishes(state: MatchState, rng: ReturnType<typeof createRng>): void {
    const free = state.level.stations.filter(
      (s) => s.itemId === null && ["counter", "board", "grill"].includes(s.type),
    );
    // Two recipes per state, rotating, so every recipe gets many stagings.
    const menu = state.menu;
    const first = Math.floor(rng.next() * menu.length);
    for (const recipe of [menu[first], menu[(first + 1) % menu.length]]) {
      const s = free.shift();
      if (s === undefined || recipe === undefined) return;
      const flaw = rng.next();
      const container =
        flaw < 0.15 ? (recipe.container === "plate" ? "bowl" : "plate") : recipe.container;
      const c = putOn(state, s.id, { kind: "container", def: container });
      const parts = recipe.components.slice(
        0,
        flaw >= 0.15 && flaw < 0.3 ? recipe.components.length - 1 : undefined,
      );
      parts.forEach((r, i) => {
        const wrongState = flaw >= 0.3 && flaw < 0.45 && i === 0;
        const method = wrongState ? null : (r.method ?? null);
        putIn(
          state,
          c.id,
          ingredientInit(
            r.ingredient,
            wrongState ? (r.state === "raw" ? "chopped" : "raw") : r.state,
          ),
          {
            method: method ?? undefined,
          },
        );
      });
      if (flaw >= 0.45 && flaw < 0.6) putIn(state, c.id, ingredientInit("onion", "raw"));
    }
  }

  it("matches the server's isExactDish on every plate and bowl of the random states", () => {
    const rng = createRng(11);
    let dishes = 0;
    const found = new Set<string>();
    for (let n = 0; n < 300; n++) {
      const state = randomState(rng);
      stageDishes(state, rng);
      const input = inputFor(state, 0);
      for (const item of state.items.values()) {
        if (item.def !== "plate" && item.def !== "bowl") continue;
        const container = item.def;
        const comps = item.contents.map((id) => componentOf(getItem(state, id)));
        const expected =
          comps.length === 0 || comps.some((c) => c === null)
            ? null
            : (state.menu.find((r) =>
                isExactDish(
                  { container, contents: comps.flatMap((c) => (c === null ? [] : [c])) },
                  r,
                ),
              ) ?? null);
        const snapOf = input.items.get(item.id);
        if (snapOf === undefined) throw new Error("missing snap");
        const got = finishedDishOf(snapOf, input.items, state.menu);
        expect(got?.id ?? null).toBe(expected?.id ?? null);
        if (got !== null) {
          dishes++;
          found.add(`${got.id}/${container}`);
        }
      }
    }
    expect(dishes).toBeGreaterThan(0);
    // Every recipe of the level menu is recognised at least once, in its own container (plate and bowl both occur).
    for (const r of newMatch().menu) expect(found.has(`${r.id}/${r.container}`), r.id).toBe(true);
    expect([...found].some((f) => f.endsWith("/plate"))).toBe(true);
    expect([...found].some((f) => f.endsWith("/bowl"))).toBe(true);
  });

  it("returns null for near misses of each recipe: wrong state, extra component, wrong container", () => {
    for (const recipe of MENU) {
      const build = (opts: { wrongState?: boolean; extra?: boolean; container?: string }) => {
        const box = snap(100, opts.container ?? recipe.container, { t: "station", id: 10 });
        const kids = recipe.components.map((r, i) =>
          snap(
            101 + i,
            r.ingredient,
            { t: "in", item: 100, index: i },
            opts.wrongState === true && i === 0 ? (r.state === "raw" ? "chopped" : "raw") : r.state,
            opts.wrongState === true && i === 0 ? undefined : r.method,
          ),
        );
        if (opts.extra === true) {
          kids.push(snap(150, "onion", { t: "in", item: 100, index: 9 }, "chopped"));
        }
        return finishedDishOf(box, table(box, ...kids), MENU);
      };
      expect(build({})?.id, `${recipe.id} exact`).toBe(recipe.id);
      expect(build({ wrongState: true }), `${recipe.id} wrong state`).toBeNull();
      expect(build({ extra: true }), `${recipe.id} extra`).toBeNull();
      expect(
        build({ container: recipe.container === "plate" ? "bowl" : "plate" }),
        `${recipe.id} container`,
      ).toBeNull();
    }
  });
});

// ---- the kind rule behind the client view ------------------------------------------------

describe("the snapshot view classifies every known def like game-content", () => {
  const defs = [
    ...listIngredients().map((i) => i.id),
    ...FIXTURE_INGREDIENTS.map((i) => i.id),
    ...FIXTURE_COOKWARE.map((c) => c.id),
    "plate",
    "bowl",
    "extinguisher",
    "dirty-stack",
  ];
  it.each([...new Set(defs)])("holding %s on an empty counter: same rule as the server", (def) => {
    const state = newMatch();
    const kind = itemKindOf(def);
    give(
      state,
      0,
      kind === "dirty-stack"
        ? { kind, def, dirty: { plates: 1, bowls: 0 } }
        : kind === "ingredient"
          ? ingredientInit(def)
          : { kind, def },
    );
    placeChef(state, 0, 3.5, 3.5, 0);
    expectAgreement(state, 0);
  });
});

// ---- predicted bodies --------------------------------------------------------------------
// promptFor reads only the LOCAL body (other chefs never enter a prompt), so the realistic error is the
// local prediction, taken here as 0.005 tile per axis. Agreement is required except when the chef stands
// within that step of a tie, range or cone boundary. The random poses are deliberately aimed at station centres (exact ties
// between neighbours), so the bound is generous: measured 21 of 600 (3.5%), limit 30 (5%).

describe("promptFor with a predicted body offset by a small step", () => {
  const STEP = 0.005;
  function offsetInput(state: MatchState, slot: Slot, rng: ReturnType<typeof createRng>) {
    const input = inputFor(state, slot);
    return {
      ...input,
      body: {
        ...input.body,
        x: input.body.x + (rng.next() * 2 - 1) * STEP,
        y: input.body.y + (rng.next() * 2 - 1) * STEP,
      },
    };
  }

  it("staged cases (clear of every boundary) agree exactly", () => {
    const rng = createRng(5);
    const cases: [number, number, number][] = [
      [5.5, 2.5, 192],
      [7.5, 2.5, 192],
      [2.5, 3.5, 128],
      [3.5, 3.5, 0],
      [7.5, 3.5, 0],
    ];
    for (const [x, y, f] of cases) {
      const state = newMatch();
      give(state, 0, ingredientInit("carrot"));
      placeChef(state, 0, x, y, f);
      const exact = promptFor(inputFor(state, 0));
      for (let i = 0; i < 20; i++) {
        expect(promptFor(offsetInput(state, 0, rng))).toEqual(exact);
      }
    }
  });

  it("random states: disagreements with the server stay under 5% of 600 prompts", () => {
    const rng = createRng(11);
    let total = 0;
    let disagree = 0;
    for (let n = 0; n < 300; n++) {
      const state = randomState(rng);
      for (const slot of [0, 1] as const) {
        const exact = promptFor(inputFor(state, slot));
        const shifted = promptFor(offsetInput(state, slot, rng));
        total++;
        if (JSON.stringify(exact) !== JSON.stringify(shifted)) disagree++;
      }
    }
    expect(total).toBe(600);
    expect(disagree).toBeLessThanOrEqual(30);
  });
});
