import type { ItemKind, ItemState } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { useFixtureContent } from "../testing/content";
import { FIXTURE_COOKWARE, FIXTURE_INGREDIENTS } from "../testing/fixtures";
import { canChop, canGrill, cookwareRejects } from "./predicates";

useFixtureContent();

const ing = (def: string, state: ItemState) => ({ kind: "ingredient" as ItemKind, def, state });
const pot = { kind: "cookware" as ItemKind, def: "pot", state: null };
const pan = { kind: "cookware" as ItemKind, def: "pan", state: null };
const s = (state: ItemState) => ({ state });

describe("canChop", () => {
  it("raw carrot can be chopped", () => {
    expect(canChop(ing("carrot", "raw"))).toBe(true);
  });
  it("chopped carrot cannot be chopped again", () => {
    expect(canChop(ing("carrot", "chopped"))).toBe(false);
  });
  it("raw rice has no chop transition", () => {
    expect(canChop(ing("rice", "raw"))).toBe(false);
  });
  it("a pot is not an ingredient", () => {
    expect(canChop(pot)).toBe(false);
  });
  it("burnt carrot cannot be chopped", () => {
    expect(canChop(ing("carrot", "burnt"))).toBe(false);
  });
  it("an ingredient without a state cannot be chopped", () => {
    expect(canChop({ kind: "ingredient", def: "carrot", state: null })).toBe(false);
  });
  it("agrees with the data: true exactly for (ingredient, state) pairs with a chop transition", () => {
    for (const def of FIXTURE_INGREDIENTS) {
      for (const state of ["raw", "chopped", "cooked", "burnt"] as const) {
        const expected = def.transitions.some((t) => t.via === "chop" && t.from === state);
        expect(canChop(ing(def.id, state)), `${def.id} ${state}`).toBe(expected);
      }
    }
  });
});

describe("canGrill", () => {
  it("raw bread can be grilled", () => {
    expect(canGrill(ing("bread", "raw"))).toBe(true);
  });
  it("raw pork must be chopped first", () => {
    expect(canGrill(ing("pork", "raw"))).toBe(false);
  });
  it("chopped pork can be grilled", () => {
    expect(canGrill(ing("pork", "chopped"))).toBe(true);
  });
  it("a pan is not an ingredient", () => {
    expect(canGrill(pan)).toBe(false);
  });
  it("agrees with the data: true exactly for (ingredient, state) pairs with a grill transition", () => {
    for (const def of FIXTURE_INGREDIENTS) {
      for (const state of ["raw", "chopped", "cooked", "burnt"] as const) {
        const expected = def.transitions.some((t) => t.via === "grill" && t.from === state);
        expect(canGrill(ing(def.id, state)), `${def.id} ${state}`).toBe(expected);
      }
    }
  });
});

describe("cookwareRejects", () => {
  it("accepts raw rice into an empty pot", () => {
    expect(cookwareRejects(pot, [], ing("rice", "raw"))).toBeNull();
  });
  it("accepts chopped carrot into a pot that already cooks something", () => {
    expect(cookwareRejects(pot, [s("raw"), s("cooked")], ing("carrot", "chopped"))).toBeNull();
  });
  it("burnt: any content is burnt", () => {
    expect(cookwareRejects(pot, [s("cooked"), s("burnt")], ing("rice", "raw"))).toBe("burnt");
  });
  it("full: contents reach the capacity", () => {
    expect(cookwareRejects(pot, [s("raw"), s("raw"), s("raw"), s("raw")], ing("rice", "raw"))).toBe(
      "full",
    );
    expect(cookwareRejects(pan, [s("raw")], ing("egg", "raw"))).toBe("full");
  });
  it("cannot_process: no transition via the cookware's method from the ingredient's state", () => {
    expect(cookwareRejects(pot, [], ing("pork", "raw"))).toBe("cannot_process");
    expect(cookwareRejects(pot, [], ing("carrot", "raw"))).toBe("cannot_process");
    expect(cookwareRejects(pan, [], ing("rice", "raw"))).toBe("cannot_process");
    expect(cookwareRejects(pot, [], ing("rice", "cooked"))).toBe("cannot_process");
    expect(cookwareRejects(pot, [], ing("rice", "burnt"))).toBe("cannot_process");
  });
  it("cannot_process: the added thing is not an ingredient", () => {
    expect(cookwareRejects(pot, [], pan)).toBe("cannot_process");
  });
  it("precedence: burnt before full", () => {
    expect(
      cookwareRejects(pot, [s("burnt"), s("raw"), s("raw"), s("raw")], ing("rice", "raw")),
    ).toBe("burnt");
    expect(cookwareRejects(pan, [s("burnt")], ing("egg", "raw"))).toBe("burnt");
  });
  it("precedence: burnt before cannot_process", () => {
    expect(cookwareRejects(pot, [s("burnt")], ing("pork", "raw"))).toBe("burnt");
  });
  it("precedence: full before cannot_process", () => {
    expect(cookwareRejects(pan, [s("cooked")], ing("rice", "raw"))).toBe("full");
  });
  it("capacity comes from the cookware data", () => {
    for (const cw of FIXTURE_COOKWARE) {
      const processable = FIXTURE_INGREDIENTS.find((d) =>
        d.transitions.some((t) => t.via === cw.method && t.from === "raw"),
      );
      if (processable === undefined) throw new Error(`no raw ingredient for ${cw.id}`);
      const below = Array.from({ length: cw.capacity - 1 }, () => s("raw"));
      const at = Array.from({ length: cw.capacity }, () => s("raw"));
      const item = ing(processable.id, "raw");
      expect(cookwareRejects({ def: cw.id }, below, item), cw.id).toBeNull();
      expect(cookwareRejects({ def: cw.id }, at, item), cw.id).toBe("full");
    }
  });
});
