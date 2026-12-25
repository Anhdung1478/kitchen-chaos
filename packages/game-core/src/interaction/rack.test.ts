import type { ContainerKind } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { FIXTURE_RECIPES } from "../testing/fixtures";
import { orderedOn, rackGives } from "./rack";

const needs = (ordered: ContainerKind[], plate: number, bowl: number) => ({
  ordered,
  about: { plate, bowl },
});

describe("rackGives", () => {
  it("gives nothing from an empty rack, and the only kind there whatever is needed", () => {
    expect(rackGives(0, 0, needs(["plate"], 0, 0))).toBeNull();
    expect(rackGives(2, 0, needs(["bowl", "bowl"], 5, 0))).toBe("plate");
    expect(rackGives(0, 1, needs(["plate"], 0, 5))).toBe("bowl");
  });

  it("gives the kind of the oldest order that has no dish yet", () => {
    expect(rackGives(1, 1, needs(["plate", "bowl", "bowl"], 1, 1))).toBe("bowl");
    expect(rackGives(1, 1, needs(["bowl", "plate"], 0, 0))).toBe("bowl");
    expect(rackGives(1, 1, needs(["bowl", "bowl", "plate"], 0, 2))).toBe("plate");
    expect(rackGives(1, 1, needs(["bowl", "plate"], 5, 0))).toBe("bowl");
  });

  it("gives the oldest order its bowl first, however many newer ones want plates", () => {
    const ordered: ContainerKind[] = ["bowl", "plate", "plate", "plate"];
    expect(rackGives(3, 1, needs(ordered, 0, 0))).toBe("bowl");
    // The bowl is about now, and so is each plate after it is taken.
    expect(rackGives(3, 1, needs(ordered, 0, 1))).toBe("plate");
    expect(rackGives(2, 1, needs(ordered, 1, 1))).toBe("plate");
  });

  it("when every order has its dish, gives what the oldest one is served on; without an order a plate", () => {
    expect(rackGives(1, 1, needs(["bowl", "plate"], 1, 1))).toBe("bowl");
    expect(rackGives(1, 1, needs(["plate", "bowl"], 3, 1))).toBe("plate");
    expect(rackGives(1, 1, needs([], 1, 0))).toBe("plate");
    expect(rackGives(3, 1, needs([], 2, 1))).toBe("plate");
  });

  it("changes nothing in what it is given", () => {
    const n = needs(["bowl", "plate"], 1, 1);
    rackGives(1, 1, n);
    expect(n).toEqual(needs(["bowl", "plate"], 1, 1));
  });
});

describe("orderedOn", () => {
  it("names the dish of each order in the order of the list", () => {
    const orders = ["ramen", "fried-rice", "nothing"].map((recipeId) => ({ recipeId }));
    expect(orderedOn(orders, FIXTURE_RECIPES)).toEqual(["bowl", "plate"]);
  });
});
