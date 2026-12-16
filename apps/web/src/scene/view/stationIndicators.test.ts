import { describe, expect, it } from "vitest";
import { makeItemSnap, makeStationSnap } from "../../game/testing/snapshots";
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
  it("shows the lowest cook progress in a pot", () => {
    const v = viewWith(
      ["stove"],
      [
        makeItemSnap(1, onS1, { def: "pot" }),
        makeItemSnap(2, inS1(0), { def: "rice", progress: 70 }),
        makeItemSnap(3, inS1(1), { def: "carrot", progress: 30 }),
        makeItemSnap(4, inS1(2), { def: "onion", progress: 100 }),
      ],
    );
    expect(stationIndicator(1, v)?.ring).toEqual({ kind: "cook", progress: 0.3 });
  });
  it("shows the highest burn, warning from 50", () => {
    const mk = (burn: number) =>
      viewWith(
        ["stove"],
        [
          makeItemSnap(1, onS1, { def: "pot" }),
          makeItemSnap(2, inS1(0), { def: "rice", progress: 50, burn: 10 }),
          makeItemSnap(3, inS1(1), { def: "carrot", burn }),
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
  });
  it("shows fire on a burning station", () => {
    const v = viewWith(["counter"], [], [makeStationSnap(1, { onFire: true })]);
    expect(stationIndicator(1, v)).toEqual({ ring: null, warning: false, fire: true });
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
