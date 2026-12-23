import { describe, expect, it } from "vitest";
import type { GameEvent } from "../../net/protocol";
import { comboAfter, hudEffectsForEvents, orderFraction } from "./hudEvents";

const NAMES = new Map([
  [0, "Lan"],
  [1, "Minh"],
]);
const served = (id: number, combo: number): GameEvent => ({
  e: "orderServed",
  id,
  slot: 0,
  base: 20,
  tip: 0,
  combo,
  total: 20,
});

describe("orderFraction", () => {
  it("is the share of the duration left, clamped to 0..1", () => {
    const order = { id: 1, recipeId: "fried-rice", duration: 80, expiresAtTick: 1000 };
    expect(orderFraction(order, 1000 - 2400)).toBe(0.5);
    expect(orderFraction(order, 1000 - 4800)).toBe(1);
    expect(orderFraction(order, 1000 - 9999)).toBe(1);
    expect(orderFraction(order, 1000)).toBe(0);
    expect(orderFraction(order, 5000)).toBe(0);
  });
  it("is 0 for a zero duration", () => {
    expect(orderFraction({ id: 1, recipeId: "x", duration: 0, expiresAtTick: 10 }, 0)).toBe(0);
  });
});

describe("hudEffectsForEvents", () => {
  it("flashes and marks an expired order; the combo is lost only above 1", () => {
    const ev: GameEvent[] = [{ e: "orderExpired", id: 4, penalty: 5 }];
    const lost = hudEffectsForEvents(ev, NAMES, 3);
    expect(lost.flash).toBe(true);
    expect(lost.comboLost).toBe(true);
    expect(lost.cardStatus).toEqual([{ id: 4, status: "expired" }]);
    expect(hudEffectsForEvents(ev, NAMES, 1).comboLost).toBe(false);
  });

  it("marks a served order", () => {
    const r = hudEffectsForEvents([served(2, 3)], NAMES, 2);
    expect(r.cardStatus).toEqual([{ id: 2, status: "served" }]);
    expect(r.flash).toBe(false);
  });

  it("says who left the match for good", () => {
    const r = hudEffectsForEvents([{ e: "playerLeft", slot: 1 }], NAMES, 1, new Set([1]));
    expect(r.toasts).toEqual([
      { variant: "info", key: "hud.playerQuit", params: { name: "Minh" }, about: "player:1" },
    ]);
  });

  it("follows the combo through a batch", () => {
    const r = hudEffectsForEvents(
      [served(1, 3), { e: "orderExpired", id: 2, penalty: 5 }],
      NAMES,
      2,
    );
    expect(r.comboLost).toBe(true);
  });

  it("toasts a player leaving and coming back with the name", () => {
    const r = hudEffectsForEvents(
      [
        { e: "playerLeft", slot: 1 },
        { e: "playerBack", slot: 1 },
      ],
      NAMES,
      1,
    );
    expect(r.toasts).toEqual([
      { variant: "info", key: "hud.playerLeft", params: { name: "Minh" }, about: "player:1" },
      { variant: "info", key: "hud.playerBack", params: { name: "Minh" }, about: "player:1" },
    ]);
  });

  it("falls back to a generic name for an unknown slot", () => {
    const r = hudEffectsForEvents([{ e: "playerLeft", slot: 3 }], NAMES, 1);
    expect(r.toasts[0]?.params).toEqual({ name: "#4" });
  });

  it("warns about fire and about food about to burn, once per batch each", () => {
    const r = hudEffectsForEvents(
      [
        { e: "fireStart", stationId: 1 },
        { e: "fireStart", stationId: 2 },
        { e: "burnWarning", itemId: 9 },
      ],
      NAMES,
      1,
    );
    expect(r.toasts).toEqual([
      { variant: "warning", key: "hud.fire" },
      { variant: "warning", key: "hud.burnWarning" },
    ]);
  });

  it("is empty for events the HUD does not show", () => {
    const r = hudEffectsForEvents([{ e: "chopDone", itemId: 1 }], NAMES, 1);
    expect(r).toEqual({
      toasts: [],
      flash: false,
      cardStatus: [],
      comboLost: false,
    });
  });
});

describe("comboAfter", () => {
  it("tracks served and expired events", () => {
    expect(comboAfter([served(1, 4)], 2)).toBe(4);
    expect(comboAfter([{ e: "orderExpired", id: 1, penalty: 1 }], 4)).toBe(1);
    expect(comboAfter([{ e: "fireOut", stationId: 1 }], 4)).toBe(4);
  });
});
