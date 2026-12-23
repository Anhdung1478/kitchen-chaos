import { describe, expect, it } from "vitest";
import { makeItemSnap, makeStationSnap } from "../testing/snapshots";
import { stationIndicator } from "./stationIndicators";
import { viewWith } from "./testing";

const onS1 = { t: "station", id: 1 } as const;
const inS1 = (i: number) => ({ t: "in", item: 1, index: i }) as const;

describe("stationIndicator", () => {
  it("shows chop progress on a board", () => {
    const v = viewWith(["board"], [makeItemSnap(1, onS1, { def: "pork", progress: 40 })]);
    expect(stationIndicator(1, v)).toEqual({
      ring: { kind: "chop", progress: 0.4 },
      warning: false,
      fire: false,
    });
  });
  it("shows the mean cook progress of everything in a pot, unstarted items as 0 and cooked ones as 1", () => {
    const v = viewWith(
      ["stove"],
      [
        makeItemSnap(1, onS1, { def: "pot" }),
        makeItemSnap(2, inS1(0), { def: "rice", progress: 70 }),
        makeItemSnap(3, inS1(1), { def: "carrot", progress: 30 }),
        makeItemSnap(4, inS1(2), { def: "onion", state: "cooked" }),
        makeItemSnap(5, inS1(3), { def: "onion" }),
      ],
    );
    expect(stationIndicator(1, v)?.ring).toEqual({ kind: "cook", progress: 0.5 });
  });
  it("shows no cook ring in a pot with nothing started, or with everything cooked", () => {
    for (const state of ["raw", "cooked"] as const) {
      const v = viewWith(
        ["stove"],
        [makeItemSnap(1, onS1, { def: "pot" }), makeItemSnap(2, inS1(0), { def: "rice", state })],
      );
      expect(stationIndicator(1, v), state).toBeNull();
    }
  });
  it("shows the burn of the vessel, warning from 50 (boundary 49 / 50)", () => {
    const mk = (burn: number) =>
      viewWith(
        ["stove"],
        [
          makeItemSnap(1, onS1, { def: "pot", burn }),
          makeItemSnap(2, inS1(0), { def: "rice", state: "cooked", method: "boil" }),
        ],
      );
    expect(stationIndicator(1, mk(60))).toEqual({
      ring: { kind: "burn", progress: 0.6 },
      warning: true,
      fire: false,
    });
    expect(stationIndicator(1, mk(20))).toEqual({
      ring: { kind: "burn", progress: 0.2 },
      warning: false,
      fire: false,
    });
    expect(stationIndicator(1, mk(49))?.warning).toBe(false);
    expect(stationIndicator(1, mk(50))?.warning).toBe(true);
  });
  it("shows the burn of an item lying on a grill, and its cooking progress", () => {
    const burning = viewWith(["grill"], [makeItemSnap(1, onS1, { def: "pork", burn: 50 })]);
    expect(stationIndicator(1, burning)).toEqual({
      ring: { kind: "burn", progress: 0.5 },
      warning: true,
      fire: false,
    });
    const cooking = viewWith(["grill"], [makeItemSnap(1, onS1, { def: "pork", progress: 25 })]);
    expect(stationIndicator(1, cooking)?.ring).toEqual({ kind: "cook", progress: 0.25 });
  });
  it("shows no ring for leftover progress on a station that neither chops nor heats", () => {
    const v = viewWith(["counter"], [makeItemSnap(1, onS1, { def: "pork", progress: 40 })]);
    expect(stationIndicator(1, v)).toBeNull();
  });
  it("shows fire on a burning station", () => {
    const v = viewWith(["counter"], [], [makeStationSnap(1, { onFire: true })]);
    expect(stationIndicator(1, v)).toEqual({ ring: null, warning: false, fire: true });
  });
  it("shows how far a fire is put out once somebody sprays at it, whatever burns", () => {
    for (const type of ["counter", "stove", "sink"]) {
      const v = viewWith([type], [], [makeStationSnap(1, { onFire: true, progress: 40 })]);
      expect(stationIndicator(1, v), type).toEqual({
        ring: { kind: "extinguish", progress: 0.4 },
        warning: false,
        fire: true,
      });
    }
  });
  it("shows washing on a sink", () => {
    const v = viewWith(["sink"], [], [makeStationSnap(1, { progress: 50 })]);
    expect(stationIndicator(1, v)?.ring).toEqual({ kind: "wash", progress: 0.5 });
  });
  it("is null for an empty counter, a finished item and an unknown station", () => {
    expect(stationIndicator(1, viewWith(["counter"], []))).toBeNull();
    const done = viewWith(["board"], [makeItemSnap(1, onS1, { def: "pork", progress: 100 })]);
    expect(stationIndicator(1, done)).toBeNull();
    expect(stationIndicator(9, done)).toBeNull();
  });
});
