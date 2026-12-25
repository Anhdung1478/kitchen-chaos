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

  it("of two kinds gives the one of which more are missing for the open orders", () => {
    expect(rackGives(1, 1, needs(["plate", "bowl", "bowl"], 1, 1))).toBe("bowl");
    expect(rackGives(1, 1, needs(["bowl", "bowl"], 0, 3))).toBe("plate");
    expect(rackGives(3, 1, needs([], 2, 1))).toBe("bowl");
  });

  it("when equally many are missing, gives what the oldest order is served on, without an order a plate", () => {
    expect(rackGives(1, 1, needs(["bowl", "plate"], 1, 1))).toBe("bowl");
    expect(rackGives(1, 1, needs(["plate", "bowl"], 1, 1))).toBe("plate");
    expect(rackGives(1, 1, needs([], 1, 1))).toBe("plate");
  });

  it("gives the other kind once the first is back on its stack or on its way", () => {
    const ordered: ContainerKind[] = ["plate", "bowl"];
    expect(rackGives(2, 2, needs(ordered, 0, 0))).toBe("plate");
    expect(rackGives(1, 2, needs(ordered, 1, 0))).toBe("bowl");
  });
});

describe("orderedOn", () => {
  it("names the dish of each order in the order of the list", () => {
    const orders = ["ramen", "fried-rice", "nothing"].map((recipeId) => ({ recipeId }));
    expect(orderedOn(orders, FIXTURE_RECIPES)).toEqual(["bowl", "plate"]);
  });
});
