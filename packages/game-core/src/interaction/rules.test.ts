import type {
  ContainerKind,
  CookMethod,
  ItemState,
  RecipeComponent,
  RecipeDef,
  StationType,
} from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { useFixtureContent } from "../testing/content";
import {
  FIXTURE_COOKWARE,
  FIXTURE_INGREDIENTS,
  FIXTURE_RECIPES,
  FIXTURE_STATION_TYPES,
} from "../testing/fixtures";
import { selectInteractRule, selectPrepKind } from "./rules";
import type {
  InteractRule,
  InteractView,
  ItemView,
  PrepKind,
  RejectReason,
  StationView,
} from "./types";

useFixtureContent();

// ---- builders --------------------------------------------------------------------------------

let nextId = 1;
const id = () => nextId++;

function ing(
  def: string,
  state: ItemState,
  method: CookMethod | null = null,
  contents: ItemView[] = [],
): ItemView {
  return { id: id(), kind: "ingredient", def, state, method, contents };
}
function cw(def: string, contents: ItemView[] = []): ItemView {
  return { id: id(), kind: "cookware", def, state: null, method: null, contents };
}
function ct(def: string, contents: ItemView[] = []): ItemView {
  return { id: id(), kind: "container", def, state: null, method: null, contents };
}
const ext = (): ItemView => ({
  id: id(),
  kind: "extinguisher",
  def: "extinguisher",
  state: null,
  method: null,
  contents: [],
});
const dirty = (): ItemView => ({
  id: id(),
  kind: "dirty-stack",
  def: "dirty-stack",
  state: null,
  method: null,
  contents: [],
});
function st(
  type: StationType,
  opts: {
    item?: ItemView | null;
    count?: number;
    onFire?: boolean;
    crate?: string | null;
    gives?: ContainerKind;
  } = {},
): StationView {
  const kind = type === "plate-stack" ? "plate" : type === "bowl-stack" ? "bowl" : null;
  const gives = opts.gives ?? ((opts.count ?? 0) > 0 ? kind : null);
  return {
    id: id(),
    type,
    onFire: opts.onFire ?? false,
    item: opts.item ?? null,
    count: opts.count ?? 0,
    crateIngredient: opts.crate ?? null,
    gives,
  };
}

function recipe(recipeId: string): RecipeDef {
  const found = FIXTURE_RECIPES.find((r) => r.id === recipeId);
  if (found === undefined) throw new Error(`no fixture recipe ${recipeId}`);
  return found;
}
const MENU = [recipe("fried-rice"), recipe("banh-mi"), recipe("ramen")];

const at = (held: ItemView | null, station: StationView): InteractView => ({
  held,
  target: { kind: "station", station },
  menu: MENU,
  justTook: false,
});
const onFloor = (held: ItemView | null, item: ItemView): InteractView => ({
  held,
  target: { kind: "floorItem", item },
  menu: MENU,
  justTook: false,
});
const nowhere = (held: ItemView | null): InteractView => ({
  held,
  target: null,
  menu: MENU,
  justTook: false,
});

const rule = (view: InteractView) => selectInteractRule(view);
const ok = (kind: Exclude<InteractRule["kind"], "reject" | "takeClean">): InteractRule => ({
  kind,
});
const takes = (dish: ContainerKind): InteractRule => ({ kind: "takeClean", dish });
const rej = (reason: RejectReason): InteractRule => ({ kind: "reject", reason });

// ---- one test per row and branch -------------------------------------------------------------

describe("selectInteractRule, empty hands", () => {
  it("row 1: burning counter with a plate → pickUp", () => {
    expect(rule(at(null, st("counter", { onFire: true, item: ct("plate") })))).toEqual(
      ok("pickUp"),
    );
  });
  it("row 1: burning empty counter → reject on_fire", () => {
    expect(rule(at(null, st("counter", { onFire: true })))).toEqual(rej("on_fire"));
  });
  it("row 2: empty rice crate → takeFromCrate", () => {
    expect(rule(at(null, st("crate", { crate: "rice" })))).toEqual(ok("takeFromCrate"));
  });
  it("row 2: crate with an egg on top → pickUp", () => {
    expect(rule(at(null, st("crate", { crate: "rice", item: ing("egg", "raw") })))).toEqual(
      ok("pickUp"),
    );
  });
  it("row 3: counter with a pot → pickUp", () => {
    expect(rule(at(null, st("counter", { item: cw("pot") })))).toEqual(ok("pickUp"));
  });
  it("row 3: floor item → pickUp", () => {
    expect(rule(onFloor(null, ing("carrot", "raw")))).toEqual(ok("pickUp"));
  });
  it("row 4: plate stack with 2 → takeClean; with 0 → nothing_to_take", () => {
    expect(rule(at(null, st("plate-stack", { count: 2 })))).toEqual(takes("plate"));
    expect(rule(at(null, st("plate-stack", { count: 0 })))).toEqual(rej("nothing_to_take"));
  });
  it("row 4: bowl stack with 1 → takeClean", () => {
    expect(rule(at(null, st("bowl-stack", { count: 1 })))).toEqual(takes("bowl"));
  });
  it("row 4: a dish rack gives the kind it says; an empty one → nothing_to_take", () => {
    for (const gives of ["plate", "bowl"] as const) {
      expect(rule(at(null, st("dish-rack", { count: 3, gives })))).toEqual(takes(gives));
    }
    expect(rule(at(null, st("dish-rack")))).toEqual(rej("nothing_to_take"));
  });
  it("row 3: a dish with food on it is picked up from its stack station", () => {
    const filled = ct("plate", [ing("carrot", "chopped")]);
    expect(rule(at(null, st("plate-stack", { item: filled })))).toEqual(ok("pickUp"));
  });
  it("row 5: dirty return with 3 → takeDirty; with 0 → nothing_to_take", () => {
    expect(rule(at(null, st("dirty-return", { count: 3 })))).toEqual(ok("takeDirty"));
    expect(rule(at(null, st("dirty-return", { count: 0 })))).toEqual(rej("nothing_to_take"));
  });
  it("row 6: no target → no_target", () => {
    expect(rule(nowhere(null))).toEqual(rej("no_target"));
  });
  it("row 6: empty sink, serving window, bare counter → nothing_to_take", () => {
    expect(rule(at(null, st("sink", { count: 0 })))).toEqual(rej("nothing_to_take"));
    expect(rule(at(null, st("serving-window")))).toEqual(rej("nothing_to_take"));
    expect(rule(at(null, st("counter")))).toEqual(rej("nothing_to_take"));
  });
});

describe("selectInteractRule, holding something", () => {
  it("row 7: carrot at a burning board → on_fire", () => {
    expect(rule(at(ing("carrot", "raw"), st("board", { onFire: true })))).toEqual(rej("on_fire"));
  });
  it("row 7: only empty cookware goes on a burning stove, and only on an empty one", () => {
    const burning = (item: ItemView | null = null) => st("stove", { onFire: true, item });
    expect(rule(at(cw("pot"), burning()))).toEqual(ok("putDown"));
    expect(rule(at(cw("pot"), burning(cw("pan"))))).toEqual(rej("on_fire"));
    expect(rule(at(cw("pot", [ing("rice", "raw")]), burning()))).toEqual(rej("on_fire"));
    expect(rule(at(ct("plate"), burning()))).toEqual(rej("on_fire"));
    expect(rule(at(cw("pot"), st("counter", { onFire: true })))).toEqual(rej("on_fire"));
  });
  it("row 9: an empty plate or bowl goes back on a stack of its own kind, also on an empty stack", () => {
    for (const count of [0, 2]) {
      expect(rule(at(ct("plate"), st("plate-stack", { count })))).toEqual(ok("putDown"));
      expect(rule(at(ct("bowl"), st("bowl-stack", { count })))).toEqual(ok("putDown"));
    }
    expect(rule(at(ct("plate"), st("bowl-stack", { count: 2 })))).toEqual(rej("not_accepted"));
    expect(rule(at(ct("bowl"), st("plate-stack", { count: 2 })))).toEqual(rej("not_accepted"));
    const used = ct("plate", [ing("carrot", "chopped")]);
    for (const count of [0, 1, 2]) {
      expect(rule(at(used, st("plate-stack", { count })))).toEqual(rej("not_accepted"));
    }
    expect(rule(at(ct("plate"), st("plate-stack", { item: used })))).toEqual(rej("occupied"));
  });
  it("row 9: the last dish of a stack takes food like a dish on a counter", () => {
    const cooked = (def: string): ItemView => ({ ...ing(def, "cooked"), method: "boil" });
    const held = [
      ing("carrot", "chopped"),
      ing("carrot", "raw"),
      ing("rice", "burnt"),
      cw("pot", [cooked("rice")]),
      cw("pot", [ing("rice", "raw")]),
      cw("pot", [ing("rice", "burnt")]),
    ];
    const answers = held.map((h) => rule(at(h, st("plate-stack", { count: 1 }))));
    expect(answers).toEqual(held.map((h) => rule(at(h, st("counter", { item: ct("plate") })))));
    expect(answers.map((r) => r.kind)).toContain("addToContainer");
    expect(answers.map((r) => r.kind)).toContain("pourIntoContainer");
  });
  it("row 9: a stack with no dish or more than one takes no food, nor does it take anything else", () => {
    for (const count of [0, 2, 3]) {
      const carrot = ing("carrot", "chopped");
      expect(rule(at(carrot, st("plate-stack", { count })))).toEqual(rej("not_accepted"));
    }
    for (const h of [cw("pot"), ext(), dirty()]) {
      expect(rule(at(h, st("plate-stack", { count: 1 })))).toEqual(rej("not_accepted"));
    }
  });
  it("row 9: a clean empty plate or bowl goes onto a dish rack, whatever stands there", () => {
    for (const h of [ct("plate"), ct("bowl")]) {
      for (const count of [0, 1, 2]) {
        const rack = st("dish-rack", { count, ...(count > 0 ? { gives: "plate" } : {}) });
        expect(rule(at(h, rack))).toEqual(ok("putDown"));
        expect(rule({ ...at(h, rack), justTook: true })).toEqual(rej("not_accepted"));
      }
    }
  });
  it("row 14: nothing else goes onto a dish rack, and no food into a dish on it", () => {
    const held = [
      ct("plate", [ing("carrot", "chopped")]),
      ct("bowl", [ing("rice", "burnt")]),
      ing("carrot", "chopped"),
      cw("pot", [ing("rice", "cooked")]),
      cw("pan"),
      ext(),
      dirty(),
    ];
    for (const h of held) {
      for (const count of [0, 1, 2]) {
        const rack = st("dish-rack", { count, ...(count > 0 ? { gives: "plate" } : {}) });
        expect(rule(at(h, rack))).toEqual(rej("not_accepted"));
      }
    }
  });

  describe("row 8: holding a dirty stack", () => {
    it("at the sink → loadSink", () => {
      expect(rule(at(dirty(), st("sink", { count: 0 })))).toEqual(ok("loadSink"));
      expect(rule(at(dirty(), st("sink", { count: 4 })))).toEqual(ok("loadSink"));
    });
    it("at a dirty return with 2 → takeDirty; with 0 → not_accepted", () => {
      expect(rule(at(dirty(), st("dirty-return", { count: 2 })))).toEqual(ok("takeDirty"));
      expect(rule(at(dirty(), st("dirty-return", { count: 0 })))).toEqual(rej("not_accepted"));
    });
    it("at an empty counter → putDown (falls through to row 9)", () => {
      expect(rule(at(dirty(), st("counter")))).toEqual(ok("putDown"));
    });
    it("at the trash → nothing_to_trash", () => {
      expect(rule(at(dirty(), st("trash")))).toEqual(rej("nothing_to_trash"));
    });
  });

  describe("row 9: an empty station that holds items", () => {
    it("plate onto an empty counter; pot onto an empty crate top → putDown", () => {
      expect(rule(at(ct("plate"), st("counter")))).toEqual(ok("putDown"));
      expect(rule(at(cw("pot"), st("crate", { crate: "rice" })))).toEqual(ok("putDown"));
    });
    it("board: raw carrot → putDown; chopped carrot → cannot_process; plate → not_accepted", () => {
      expect(rule(at(ing("carrot", "raw"), st("board")))).toEqual(ok("putDown"));
      expect(rule(at(ing("carrot", "chopped"), st("board")))).toEqual(rej("cannot_process"));
      expect(rule(at(ct("plate"), st("board")))).toEqual(rej("not_accepted"));
    });
    it("grill: raw bread → putDown; raw pork → cannot_process; chopped pork → putDown; pan → not_accepted", () => {
      expect(rule(at(ing("bread", "raw"), st("grill")))).toEqual(ok("putDown"));
      expect(rule(at(ing("pork", "raw"), st("grill")))).toEqual(rej("cannot_process"));
      expect(rule(at(ing("pork", "chopped"), st("grill")))).toEqual(ok("putDown"));
      expect(rule(at(cw("pan"), st("grill")))).toEqual(rej("not_accepted"));
    });
    it("stove: pot → putDown; carrot → not_accepted", () => {
      expect(rule(at(cw("pot"), st("stove")))).toEqual(ok("putDown"));
      expect(rule(at(ing("carrot", "raw"), st("stove")))).toEqual(rej("not_accepted"));
    });
  });

  describe("row 10: cookware target", () => {
    it("raw rice into an empty pot → addToCookware", () => {
      expect(rule(at(ing("rice", "raw"), st("stove", { item: cw("pot") })))).toEqual(
        ok("addToCookware"),
      );
    });
    it("a fifth item into a full pot → full", () => {
      const full = cw(
        "pot",
        [1, 2, 3, 4].map(() => ing("rice", "raw")),
      );
      expect(rule(at(ing("rice", "raw"), st("stove", { item: full })))).toEqual(rej("full"));
    });
    it("raw pork into a pot → cannot_process", () => {
      expect(rule(at(ing("pork", "raw"), st("stove", { item: cw("pot") })))).toEqual(
        rej("cannot_process"),
      );
    });
    it("anything into a pot holding a burnt item → burnt", () => {
      const pot = cw("pot", [ing("rice", "burnt", "boil")]);
      expect(rule(at(ing("rice", "raw"), st("stove", { item: pot })))).toEqual(rej("burnt"));
      expect(rule(at(ing("pork", "raw"), st("counter", { item: pot })))).toEqual(rej("burnt"));
    });
  });

  describe("row 10: container target", () => {
    it("chopped carrot onto a plate on a counter → addToContainer", () => {
      expect(rule(at(ing("carrot", "chopped"), st("counter", { item: ct("plate") })))).toEqual(
        ok("addToContainer"),
      );
    });
    it("burnt carrot onto a plate → burnt", () => {
      expect(rule(at(ing("carrot", "burnt"), st("counter", { item: ct("plate") })))).toEqual(
        rej("burnt"),
      );
    });
    it("raw carrot onto a plate → not_in_recipe", () => {
      expect(rule(at(ing("carrot", "raw"), st("counter", { item: ct("plate") })))).toEqual(
        rej("not_in_recipe"),
      );
    });
    it("chopped carrot onto a plate on the floor → addToContainer", () => {
      expect(rule(onFloor(ing("carrot", "chopped"), ct("plate")))).toEqual(ok("addToContainer"));
    });
    it("a second chopped carrot onto a plate that has one → not_in_recipe", () => {
      const plate = ct("plate", [ing("carrot", "chopped")]);
      expect(rule(onFloor(ing("carrot", "chopped"), plate))).toEqual(rej("not_in_recipe"));
    });
    it("a container holding a non-ingredient fails the partial check", () => {
      const plate = ct("plate", [cw("pan")]);
      expect(rule(onFloor(ing("carrot", "chopped"), plate))).toEqual(rej("not_in_recipe"));
    });
  });

  describe("row 10: pours and scoops", () => {
    it("pan with a fried egg onto a plate → pourIntoContainer", () => {
      const pan = cw("pan", [ing("egg", "cooked", "fry")]);
      expect(rule(at(pan, st("counter", { item: ct("plate") })))).toEqual(ok("pourIntoContainer"));
    });
    it("pot with cooked rice and raw rice onto a plate → not_cooked", () => {
      const pot = cw("pot", [ing("rice", "cooked", "boil"), ing("rice", "raw")]);
      expect(rule(at(pot, st("counter", { item: ct("plate") })))).toEqual(rej("not_cooked"));
    });
    it("pot with burnt rice onto a plate → burnt (also when mixed with raw)", () => {
      const pot = cw("pot", [ing("rice", "burnt", "boil")]);
      expect(rule(at(pot, st("counter", { item: ct("plate") })))).toEqual(rej("burnt"));
      const mixed = cw("pot", [ing("rice", "raw"), ing("rice", "burnt", "boil")]);
      expect(rule(at(mixed, st("counter", { item: ct("plate") })))).toEqual(rej("burnt"));
    });
    it("pot with a boiled egg onto a plate (fried rice wants a fried egg) → not_in_recipe", () => {
      const pot = cw("pot", [ing("egg", "cooked", "boil")]);
      expect(rule(at(pot, st("counter", { item: ct("plate") })))).toEqual(rej("not_in_recipe"));
    });
    it("pot with a boiled egg onto a bowl (ramen) → pourIntoContainer", () => {
      const pot = cw("pot", [ing("egg", "cooked", "boil")]);
      expect(rule(onFloor(pot, ct("bowl")))).toEqual(ok("pourIntoContainer"));
    });
    it("holding a plate, a stove's pot with cooked rice → pourFromCookware", () => {
      const pot = cw("pot", [ing("rice", "cooked", "boil")]);
      expect(rule(at(ct("plate"), st("stove", { item: pot })))).toEqual(ok("pourFromCookware"));
    });
    it("holding a plate, pots that fail the pour checks → burnt, not_cooked, not_in_recipe", () => {
      const burnt = cw("pot", [ing("rice", "burnt", "boil")]);
      const raw = cw("pot", [ing("rice", "raw")]);
      const boiledEgg = cw("pot", [ing("egg", "cooked", "boil")]);
      expect(rule(at(ct("plate"), st("stove", { item: burnt })))).toEqual(rej("burnt"));
      expect(rule(at(ct("plate"), st("stove", { item: raw })))).toEqual(rej("not_cooked"));
      expect(rule(at(ct("plate"), st("stove", { item: boiledEgg })))).toEqual(rej("not_in_recipe"));
    });
    it("holding a plate, chopped carrot on a board → scoopIngredient", () => {
      expect(rule(at(ct("plate"), st("board", { item: ing("carrot", "chopped") })))).toEqual(
        ok("scoopIngredient"),
      );
    });
    it("holding a plate, raw carrot on a board → not_in_recipe; burnt carrot → burnt", () => {
      expect(rule(at(ct("plate"), st("board", { item: ing("carrot", "raw") })))).toEqual(
        rej("not_in_recipe"),
      );
      expect(rule(at(ct("plate"), st("board", { item: ing("carrot", "burnt") })))).toEqual(
        rej("burnt"),
      );
    });
    it("holding a plate, grilled bread on a grill → scoopIngredient", () => {
      expect(rule(at(ct("plate"), st("grill", { item: ing("bread", "cooked", "grill") })))).toEqual(
        ok("scoopIngredient"),
      );
    });
  });

  describe("row 10: occupied", () => {
    it("holding a carrot, an egg on a counter", () => {
      expect(rule(at(ing("carrot", "raw"), st("counter", { item: ing("egg", "raw") })))).toEqual(
        rej("occupied"),
      );
    });
    it("holding an empty pot, a plate", () => {
      expect(rule(at(cw("pot"), st("counter", { item: ct("plate") })))).toEqual(rej("occupied"));
    });
    it("holding a plate, an empty pot on a stove", () => {
      expect(rule(at(ct("plate"), st("stove", { item: cw("pot") })))).toEqual(rej("occupied"));
    });
    it("holding a plate, a plate on the floor", () => {
      expect(rule(onFloor(ct("plate"), ct("plate")))).toEqual(rej("occupied"));
    });
    it("holding the extinguisher or a dirty stack, any item", () => {
      expect(rule(at(ext(), st("counter", { item: ct("plate") })))).toEqual(rej("occupied"));
      expect(rule(onFloor(dirty(), ing("carrot", "raw")))).toEqual(rej("occupied"));
    });
  });

  it("row 11: serving window: plate with contents → serve; empty plate, carrot → nothing_to_serve", () => {
    const window = () => st("serving-window");
    expect(rule(at(ct("plate", [ing("carrot", "chopped")]), window()))).toEqual(ok("serve"));
    expect(rule(at(ct("plate"), window()))).toEqual(rej("nothing_to_serve"));
    expect(rule(at(ing("carrot", "chopped"), window()))).toEqual(rej("nothing_to_serve"));
  });

  it("row 12: trash: ingredient, plate or pot with contents → trash; empty plate or pot, dirty stack → nothing_to_trash", () => {
    const trash = () => st("trash");
    expect(rule(at(ing("carrot", "raw"), trash()))).toEqual(ok("trash"));
    expect(rule(at(ct("plate", [ing("carrot", "chopped")]), trash()))).toEqual(ok("trash"));
    expect(rule(at(cw("pot", [ing("rice", "burnt", "boil")]), trash()))).toEqual(ok("trash"));
    expect(rule(at(ct("plate"), trash()))).toEqual(rej("nothing_to_trash"));
    expect(rule(at(cw("pot"), trash()))).toEqual(rej("nothing_to_trash"));
    expect(rule(at(dirty(), trash()))).toEqual(rej("nothing_to_trash"));
  });

  it("row 12: the extinguisher at the trash → sendBack (it goes back to its home)", () => {
    expect(rule(at(ext(), st("trash")))).toEqual(ok("sendBack"));
  });

  it("row 13: no target → no_target, whatever is held: nothing is put on the floor", () => {
    for (const held of [ing("carrot", "raw"), ct("plate"), cw("pot"), ext(), dirty()]) {
      expect(rule(nowhere(held))).toEqual(rej("no_target"));
    }
  });

  it("just after taking something: nothing goes back on a stack or a burning stove, all else is as before", () => {
    const just = (held: ItemView, station: StationView) =>
      rule({ ...at(held, station), justTook: true });
    expect(just(ct("plate"), st("plate-stack", { count: 2 }))).toEqual(rej("not_accepted"));
    expect(just(ct("bowl"), st("bowl-stack"))).toEqual(rej("not_accepted"));
    expect(just(cw("pot"), st("stove", { onFire: true }))).toEqual(rej("on_fire"));
    expect(just(cw("pot"), st("stove"))).toEqual(ok("putDown"));
    expect(just(ct("plate"), st("counter"))).toEqual(ok("putDown"));
    expect(just(ext(), st("trash"))).toEqual(ok("sendBack"));
  });

  it("row 14: plate at the sink, pot at a plate stack → not_accepted", () => {
    expect(rule(at(ct("plate"), st("sink", { count: 1 })))).toEqual(rej("not_accepted"));
    expect(rule(at(cw("pot"), st("plate-stack", { count: 3 })))).toEqual(rej("not_accepted"));
  });
});

// ---- adjacent rows whose conditions can hold at once: the earlier row wins -------------------

describe("selectInteractRule, the earlier row wins", () => {
  it("row 1 over row 6: a burning empty counter is on_fire, not nothing_to_take", () => {
    expect(rule(at(null, st("counter", { onFire: true })))).toEqual(rej("on_fire"));
  });
  it("row 2 over row 6: an empty crate gives an ingredient, not nothing_to_take", () => {
    expect(rule(at(null, st("crate", { crate: "egg" })))).toEqual(ok("takeFromCrate"));
  });
  it("row 2 (O-7): an item on a crate is picked up before the crate gives anything", () => {
    expect(rule(at(null, st("crate", { crate: "egg", item: cw("pan") })))).toEqual(ok("pickUp"));
  });
  it("row 3 over row 6: a counter with an item gives pickUp", () => {
    expect(rule(at(null, st("counter", { item: ext() })))).toEqual(ok("pickUp"));
  });
  it("rows 4 and 5 over row 6: a stack or return with dishes gives them", () => {
    expect(rule(at(null, st("bowl-stack", { count: 2 })))).toEqual(takes("bowl"));
    expect(rule(at(null, st("dirty-return", { count: 1 })))).toEqual(ok("takeDirty"));
  });
  it("row 7 over row 9: a plate at a burning empty counter is on_fire, not putDown", () => {
    expect(rule(at(ct("plate"), st("counter", { onFire: true })))).toEqual(rej("on_fire"));
    expect(rule(at(dirty(), st("counter", { onFire: true })))).toEqual(rej("on_fire"));
  });
  it("row 7 over row 10: chopped carrot at a burning counter with a plate is on_fire", () => {
    expect(
      rule(at(ing("carrot", "chopped"), st("counter", { onFire: true, item: ct("plate") }))),
    ).toEqual(rej("on_fire"));
    const pot = cw("pot", [ing("rice", "cooked", "boil")]);
    expect(rule(at(ct("plate"), st("stove", { onFire: true, item: pot })))).toEqual(rej("on_fire"));
  });
  it("row 8 over row 14: a dirty stack at a dirty return with dishes merges", () => {
    expect(rule(at(dirty(), st("dirty-return", { count: 1 })))).toEqual(ok("takeDirty"));
  });
  it("row 9 over row 14: a non-choppable ingredient on a board is cannot_process", () => {
    expect(rule(at(ing("rice", "raw"), st("board")))).toEqual(rej("cannot_process"));
  });
  it("row 11 over row 14: a carrot at the serving window is nothing_to_serve", () => {
    expect(rule(at(ing("carrot", "raw"), st("serving-window")))).toEqual(rej("nothing_to_serve"));
  });
  it("row 12 over row 14: an empty pot at the trash is nothing_to_trash", () => {
    expect(rule(at(cw("pot"), st("trash")))).toEqual(rej("nothing_to_trash"));
  });
});

// ---- selectPrepKind --------------------------------------------------------------------------

describe("selectPrepKind", () => {
  const prep = (view: InteractView, fire: number | null = null) => selectPrepKind(view, fire);
  it("extinguisher with fire target 5 → spray; with null → null", () => {
    expect(prep(nowhere(ext()), 5)).toBe("spray");
    expect(prep(at(ext(), st("counter")), 5)).toBe("spray");
    expect(prep(nowhere(ext()), null)).toBeNull();
  });
  it("a fire target without the extinguisher → null", () => {
    expect(prep(nowhere(null), 5)).toBeNull();
    expect(prep(nowhere(ing("carrot", "raw")), 5)).toBeNull();
  });
  it("empty hands at a board: raw carrot → chop; chopped carrot → null", () => {
    expect(prep(at(null, st("board", { item: ing("carrot", "raw") })))).toBe("chop");
    expect(prep(at(null, st("board", { item: ing("carrot", "chopped") })))).toBeNull();
    expect(prep(at(null, st("board")))).toBeNull();
  });
  it("burning board → null", () => {
    expect(prep(at(null, st("board", { onFire: true, item: ing("carrot", "raw") })))).toBeNull();
  });
  it("holding anything at a board → null", () => {
    const board = () => st("board", { item: ing("carrot", "raw") });
    expect(prep(at(ing("onion", "raw"), board()))).toBeNull();
    expect(prep(at(ct("plate"), board()))).toBeNull();
    expect(prep(at(ext(), board()))).toBeNull();
  });
  it("a choppable ingredient on a counter or the floor → null", () => {
    expect(prep(at(null, st("counter", { item: ing("carrot", "raw") })))).toBeNull();
    expect(prep(onFloor(null, ing("carrot", "raw")))).toBeNull();
  });
  it("empty hands at a sink: count 1 → wash; count 0 → null; holding a plate → null", () => {
    expect(prep(at(null, st("sink", { count: 1 })))).toBe("wash");
    expect(prep(at(null, st("sink", { count: 0 })))).toBeNull();
    expect(prep(at(ct("plate"), st("sink", { count: 1 })))).toBeNull();
  });
});

// ---- exhaustive cross product of held states × target states ---------------------------------

/** Every ingredient in every state it can reach (and burnt with and without a method), from the data. */
function ingredientStates(): ItemView[] {
  const out = new Map<string, ItemView>();
  const add = (def: string, state: ItemState, method: CookMethod | null) =>
    out.set(`${def}:${state}:${method}`, ing(def, state, method));
  for (const def of FIXTURE_INGREDIENTS) {
    add(def.id, "raw", null);
    add(def.id, "burnt", null);
    for (const t of def.transitions) {
      if (t.via === "chop") add(def.id, "chopped", null);
      else {
        add(def.id, "cooked", t.via);
        add(def.id, "burnt", t.via);
      }
    }
  }
  return [...out.values()];
}

/** Each cookware empty, cooking, done, burnt (per accepted transition), mixed, full and full of cooked food. */
function cookwareStates(): ItemView[] {
  const out: ItemView[] = [];
  for (const def of FIXTURE_COOKWARE) {
    out.push(cw(def.id));
    const accepted = FIXTURE_INGREDIENTS.flatMap((i) =>
      i.transitions.filter((t) => t.via === def.method).map((t) => ({ id: i.id, from: t.from })),
    );
    for (const a of accepted) {
      out.push(cw(def.id, [ing(a.id, a.from)]));
      out.push(cw(def.id, [ing(a.id, "cooked", def.method)]));
      out.push(cw(def.id, [ing(a.id, "burnt", def.method)]));
    }
    const first = accepted[0];
    if (first === undefined) continue;
    const fill = (make: () => ItemView) => Array.from({ length: def.capacity }, make);
    if (def.capacity >= 2) {
      out.push(cw(def.id, [ing(first.id, "cooked", def.method), ing(first.id, first.from)]));
    }
    out.push(
      cw(
        def.id,
        fill(() => ing(first.id, first.from)),
      ),
    );
    out.push(
      cw(
        def.id,
        fill(() => ing(first.id, "cooked", def.method)),
      ),
    );
  }
  return out;
}

const fromComponent = (c: RecipeComponent) => ing(c.ingredient, c.state, c.method ?? null);

/** Each container kind empty, with each single menu component, two components, a full dish, and burnt food. */
function containerStates(): ItemView[] {
  const kinds = [...new Set(FIXTURE_RECIPES.map((r) => r.container))];
  const out: ItemView[] = [];
  for (const kind of kinds) {
    out.push(ct(kind));
    for (const r of MENU.filter((m) => m.container === kind)) {
      for (const c of r.components) out.push(ct(kind, [fromComponent(c)]));
      out.push(ct(kind, r.components.slice(0, 2).map(fromComponent)));
      out.push(ct(kind, r.components.map(fromComponent)));
    }
    const firstIngredient = FIXTURE_INGREDIENTS[0];
    if (firstIngredient !== undefined) out.push(ct(kind, [ing(firstIngredient.id, "burnt")]));
  }
  return out;
}

/** Bread with every number of fillings the fixture menu allows, and burnt with a filling. */
function filledBreadStates(): ItemView[] {
  const pork = () => ing("pork", "cooked", "grill");
  const cucumber = () => ing("cucumber", "chopped");
  const carrot = () => ing("carrot", "chopped");
  const grilled = (...fillings: ItemView[]) => ing("bread", "cooked", "grill", fillings);
  return [
    grilled(pork()),
    grilled(carrot()),
    grilled(cucumber(), carrot()),
    grilled(pork(), cucumber(), carrot()),
    ing("bread", "burnt", "grill", [ing("pork", "burnt", "grill")]),
  ];
}

const ALL_ITEMS: ItemView[] = [
  ...ingredientStates(),
  ...filledBreadStates(),
  ...cookwareStates(),
  ...containerStates(),
  ext(),
  dirty(),
];
const HELD: (ItemView | null)[] = [null, ...ALL_ITEMS];

/** Station types whose count field means something (StationView.count). */
const COUNTED: readonly StationType[] = [
  "plate-stack",
  "bowl-stack",
  "dish-rack",
  "sink",
  "dirty-return",
];
const STACKS: readonly StationType[] = ["plate-stack", "bowl-stack"];

function stationStates(): StationView[] {
  const out: StationView[] = [];
  const stationTypes = Object.keys(FIXTURE_STATION_TYPES) as StationType[];
  for (const type of stationTypes) {
    const def = FIXTURE_STATION_TYPES[type];
    const fires = def.flammable ? [false, true] : [false];
    const items = def.holdsItem ? [null, ...ALL_ITEMS] : [null];
    const counts = COUNTED.includes(type) ? [0, 1, 2] : [0];
    for (const onFire of fires) {
      for (const item of items) {
        for (const count of counts) {
          if (STACKS.includes(type) && item !== null && count > 0) continue; // its last dish only
          if (type === "dish-rack" && count > 0) {
            out.push(st(type, { count, gives: "plate" }), st(type, { count, gives: "bowl" }));
            continue;
          }
          if (type !== "crate") {
            out.push(st(type, { onFire, item, count }));
            continue;
          }
          const crates = item === null ? FIXTURE_INGREDIENTS : FIXTURE_INGREDIENTS.slice(0, 1);
          for (const c of crates) out.push(st(type, { onFire, item, count, crate: c.id }));
        }
      }
    }
  }
  return out;
}

function allTargets(): Pick<InteractView, "target">[] {
  return [
    { target: null },
    ...ALL_ITEMS.map((item) => ({ target: { kind: "floorItem" as const, item } })),
    ...stationStates().map((station) => ({ target: { kind: "station" as const, station } })),
  ];
}

// ---- independent checkers: what must be true for the executor to carry out each rule ------------

function transitionsOf(def: string) {
  const found = FIXTURE_INGREDIENTS.find((d) => d.id === def);
  if (found === undefined) throw new Error(`no fixture ingredient ${def}`);
  return found.transitions;
}
const isIng = (v: ItemView | null): boolean => v?.kind === "ingredient";
const hasVia = (v: ItemView, via: string) =>
  isIng(v) && transitionsOf(v.def).some((t) => t.via === via && t.from === v.state);
function capacityOf(def: string) {
  const found = FIXTURE_COOKWARE.find((c) => c.id === def);
  if (found === undefined) throw new Error(`no fixture cookware ${def}`);
  return found;
}

/** Brute force: the ingredients fit inside some menu recipe using this container (a sub-multiset). */
function fitsMenu(container: string, items: ItemView[]): boolean {
  if (!items.every(isIng)) return false;
  const fits = (components: RecipeComponent[], i: number, used: boolean[]): boolean => {
    const item = items[i];
    if (item === undefined) return true;
    return components.some((r, j) => {
      if (used[j] === true || r.ingredient !== item.def || r.state !== item.state) return false;
      if (r.method !== undefined && r.method !== item.method) return false;
      const next = [...used];
      next[j] = true;
      return fits(components, i + 1, next);
    });
  };
  return MENU.some((r) => r.container === container && fits(r.components, 0, []));
}

const isBread = (v: ItemView): boolean => isIng(v) && v.def === "bread";

/** `from` (an ingredient or cookware with contents) can go into `bread`, which lies on or is held at `S`. */
function canFill(bread: ItemView, from: ItemView, onGrill: boolean): boolean {
  if (!isBread(bread) || bread.state !== "cooked" || isBread(from) || onGrill) return false;
  const added = isIng(from) ? [from] : from.kind === "cookware" ? from.contents : [];
  const after = [...bread.contents, ...added];
  return (
    added.length > 0 &&
    (isIng(from) || allCooked(added)) &&
    added.every((a) => a.state !== "burnt") &&
    after.length <= 3 &&
    fitsMenu("plate", [bread, ...after])
  );
}

const allCooked = (items: ItemView[]) => items.every((c) => c.state === "cooked");

/** Every positive rule whose preconditions hold for this view. */
function feasibleRules(view: InteractView): InteractRule["kind"][] {
  const H = view.held;
  const S = view.target?.kind === "station" ? view.target.station : null;
  const I =
    view.target?.kind === "station" ? view.target.station.item : (view.target?.item ?? null);
  const calm = S === null || !S.onFire;
  const out: InteractRule["kind"][] = [];
  const when = (cond: boolean, kind: InteractRule["kind"]) => {
    if (cond) out.push(kind);
  };
  if (H === null) {
    when(I !== null, "pickUp");
    when(S?.type === "crate" && calm && I === null && S.crateIngredient !== null, "takeFromCrate");
    when(
      S !== null &&
        [...STACKS, "dish-rack"].includes(S.type) &&
        calm &&
        I === null &&
        S.count > 0 &&
        S.gives !== null,
      "takeClean",
    );
    when(S?.type === "dirty-return" && calm && S.count > 0, "takeDirty");
    return out;
  }
  if (!calm) {
    when(
      S.type === "stove" &&
        I === null &&
        H.kind === "cookware" &&
        H.contents.length === 0 &&
        !view.justTook,
      "putDown",
    );
    return out;
  }
  when(
    H.kind === "container" &&
      H.contents.length === 0 &&
      (S?.type === `${H.def}-stack` || S?.type === "dish-rack") &&
      I === null &&
      !view.justTook,
    "putDown",
  );
  when(H.kind === "extinguisher" && S?.type === "trash", "sendBack");
  when(H.kind === "dirty-stack" && S?.type === "dirty-return" && S.count > 0, "takeDirty");
  when(H.kind === "dirty-stack" && S?.type === "sink", "loadSink");
  if (S !== null && FIXTURE_STATION_TYPES[S.type].holdsItem && I === null) {
    const accepts =
      S.type === "board"
        ? hasVia(H, "chop")
        : S.type === "grill"
          ? hasVia(H, "grill")
          : S.type === "stove"
            ? H.kind === "cookware"
            : !STACKS.includes(S.type);
    when(accepts, "putDown");
  }
  if (S !== null && STACKS.includes(S.type) && I === null && S.count === 1) {
    const kind = S.type === "plate-stack" ? "plate" : "bowl";
    const poured = H.kind === "cookware" && H.contents.length > 0 && allCooked(H.contents);
    when(isIng(H) && H.state !== "burnt" && fitsMenu(kind, [H, ...H.contents]), "addToContainer");
    when(poured && fitsMenu(kind, H.contents), "pourIntoContainer");
  }
  if (I !== null) {
    if (isIng(H) && I.kind === "cookware") {
      const def = capacityOf(I.def);
      when(
        !I.contents.some((c) => c.state === "burnt") &&
          I.contents.length < def.capacity &&
          hasVia(H, def.method),
        "addToCookware",
      );
    }
    when(
      isIng(H) &&
        H.state !== "burnt" &&
        I.kind === "container" &&
        fitsMenu(I.def, [...I.contents, H, ...H.contents]),
      "addToContainer",
    );
    when(canFill(I, H, S?.type === "grill"), "addToBread");
    when(canFill(H, I, false), "fillBread");
    when(
      H.kind === "container" &&
        isIng(I) &&
        I.state !== "burnt" &&
        fitsMenu(H.def, [...H.contents, I, ...I.contents]),
      "scoopIngredient",
    );
    when(
      H.kind === "cookware" &&
        H.contents.length > 0 &&
        allCooked(H.contents) &&
        I.kind === "container" &&
        fitsMenu(I.def, [...I.contents, ...H.contents]),
      "pourIntoContainer",
    );
    when(
      H.kind === "container" &&
        I.kind === "cookware" &&
        I.contents.length > 0 &&
        allCooked(I.contents) &&
        fitsMenu(H.def, [...H.contents, ...I.contents]),
      "pourFromCookware",
    );
  }
  when(S?.type === "serving-window" && H.kind === "container" && H.contents.length > 0, "serve");
  when(
    S?.type === "trash" &&
      (isIng(H) || ((H.kind === "container" || H.kind === "cookware") && H.contents.length > 0)),
    "trash",
  );
  return out;
}

const EMPTY_HANDS_REASONS: readonly RejectReason[] = ["on_fire", "nothing_to_take", "no_target"];

const RULE_KINDS: Record<InteractRule["kind"], true> = {
  takeFromCrate: true,
  pickUp: true,
  takeClean: true,
  takeDirty: true,
  loadSink: true,
  putDown: true,
  sendBack: true,
  addToCookware: true,
  addToContainer: true,
  scoopIngredient: true,
  addToBread: true,
  fillBread: true,
  pourIntoContainer: true,
  pourFromCookware: true,
  serve: true,
  trash: true,
  reject: true,
};
const REASONS: Record<RejectReason, true> = {
  no_target: true,
  nothing_to_take: true,
  occupied: true,
  not_accepted: true,
  on_fire: true,
  cannot_process: true,
  full: true,
  burnt: true,
  not_cooked: true,
  not_in_recipe: true,
  nothing_to_serve: true,
  nothing_to_trash: true,
  not_throwable: true,
};

/** Interact and Space agree where the contract relates them. Returns a problem or null. */
function prepProblem(view: InteractView, r: InteractRule, fire: number | null): string | null {
  const prep: PrepKind | null = selectPrepKind(view, fire);
  const H = view.held;
  const S = view.target?.kind === "station" ? view.target.station : null;
  const expected: PrepKind | null =
    H?.kind === "extinguisher" && fire !== null
      ? "spray"
      : H === null && S?.type === "board" && !S.onFire && S.item !== null && hasVia(S.item, "chop")
        ? "chop"
        : H === null && S?.type === "sink" && S.count > 0
          ? "wash"
          : null;
  if (prep !== expected) return `prep ${prep}, expected ${expected}`;
  if (prep === "chop" && r.kind !== "pickUp") return `chop with E ${r.kind}`;
  if (prep === "wash" && !(r.kind === "reject" && r.reason === "nothing_to_take"))
    return `wash with E ${JSON.stringify(r)}`;
  if (r.kind === "putDown" && S?.type === "board" && H !== null) {
    const after: InteractView = {
      ...view,
      held: null,
      target: { kind: "station", station: { ...S, item: H } },
    };
    if (selectPrepKind(after, null) !== "chop") return "putDown on a board that cannot be chopped";
  }
  return null;
}

describe("selectInteractRule, exhaustive over held × target", () => {
  it("returns one valid, executable rule for every combination, consistent with Space", () => {
    const counts = new Map<string, number>();
    const prepCounts = new Map<string, number>();
    const problems: string[] = [];
    const targets = allTargets().flatMap((t) => [
      { ...t, justTook: false },
      { ...t, justTook: true },
    ]);
    let total = 0;
    for (const held of HELD) {
      for (const t of targets) {
        const view: InteractView = { held, ...t, menu: MENU };
        total++;
        const r = selectInteractRule(view);
        const key = r.kind === "reject" ? `reject:${r.reason}` : r.kind;
        counts.set(key, (counts.get(key) ?? 0) + 1);
        const feasible = feasibleRules(view);
        const describeView = () =>
          JSON.stringify(view, [
            "kind",
            "def",
            "state",
            "method",
            "contents",
            "target",
            "station",
            "type",
            "onFire",
            "item",
            "count",
            "crateIngredient",
            "held",
            "dropTile",
            "justTook",
          ]);
        if (!(r.kind in RULE_KINDS)) problems.push(`invalid kind ${key}`);
        if (r.kind === "reject") {
          if (!(r.reason in REASONS) || r.reason === "not_throwable")
            problems.push(`bad reason ${key}`);
          if (held === null && !EMPTY_HANDS_REASONS.includes(r.reason))
            problems.push(`empty hands got ${key}: ${describeView()}`);
          if (feasible.length > 0)
            problems.push(`${key} although ${feasible.join(",")} is possible: ${describeView()}`);
        } else if (feasible.length !== 1 || feasible[0] !== r.kind) {
          problems.push(`${key} but feasible [${feasible.join(",")}]: ${describeView()}`);
        }
        for (const fire of [null, 5]) {
          const p = prepProblem(view, r, fire);
          if (p !== null) problems.push(`${p}: ${describeView()}`);
          const prep = selectPrepKind(view, fire);
          if (prep !== null) prepCounts.set(prep, (prepCounts.get(prep) ?? 0) + 1);
        }
        if (problems.length > 20) break;
      }
      if (problems.length > 20) break;
    }
    expect(problems).toEqual([]);

    const reached = new Set([...counts.keys()].map((k) => k.split(":")[0]));
    for (const kind of Object.keys(RULE_KINDS)) expect(reached, kind).toContain(kind);
    for (const reason of Object.keys(REASONS)) {
      if (reason !== "not_throwable")
        expect(counts.get(`reject:${reason}`), reason).toBeGreaterThan(0);
    }
    for (const p of ["chop", "wash", "spray"]) expect(prepCounts.get(p), p).toBeGreaterThan(0);
    // The full cross product ran, and every combination got exactly one result.
    expect(total).toBe(HELD.length * targets.length);
    expect([...counts.values()].reduce((a, b) => a + b, 0)).toBe(total);
  }, 120_000);
});
