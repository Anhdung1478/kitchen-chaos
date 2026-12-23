import type { GameEvent } from "@kc/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createAudioEngine, oneShotRegistry } from "./engine";
import { mapEvent } from "./events";
import { SOUND_LEVELS } from "./synth/levels";
import { createFakeContext } from "./testing/fake-audio-context";
import type { EventContext, SoundCue } from "./types";

const local: EventContext = { localSlot: 1 };
const HALF = { gain: 0.5 };

const table: ReadonlyArray<[string, GameEvent, SoundCue[]]> = [
  ["orderNew", { e: "orderNew", id: 3, recipeId: "banh-mi" }, [{ name: "orderNew" }]],
  [
    "orderServed combo 1",
    { e: "orderServed", id: 3, slot: 0, base: 20, tip: 5, combo: 1, total: 25 },
    [{ name: "serve" }],
  ],
  [
    "orderServed combo 2",
    { e: "orderServed", id: 3, slot: 0, base: 20, tip: 5, combo: 2, total: 25 },
    [{ name: "serve" }],
  ],
  [
    "orderServed combo 3",
    { e: "orderServed", id: 3, slot: 0, base: 20, tip: 5, combo: 3, total: 25 },
    [{ name: "serve" }, { name: "success", options: { pitch: 1.122 } }],
  ],
  [
    "orderServed combo 4",
    { e: "orderServed", id: 3, slot: 2, base: 20, tip: 5, combo: 4, total: 25 },
    [{ name: "serve" }, { name: "success", options: { pitch: 1.122 } }],
  ],
  ["orderExpired", { e: "orderExpired", id: 4, penalty: 10 }, [{ name: "expired" }]],
  ["dishRejected local", { e: "dishRejected", slot: 1 }, [{ name: "reject" }]],
  ["dishRejected other", { e: "dishRejected", slot: 0 }, []],
  ["chopDone", { e: "chopDone", itemId: 11 }, [{ name: "chopDone" }]],
  ["cookDone", { e: "cookDone", itemId: 12 }, [{ name: "cookDone" }]],
  ["washDone", { e: "washDone", stationId: 8 }, [{ name: "washDone" }]],
  ["burnWarning", { e: "burnWarning", itemId: 12 }, [{ name: "burnWarning" }]],
  ["burnt", { e: "burnt", itemId: 12 }, [{ name: "burnt" }]],
  ["fireStart", { e: "fireStart", stationId: 21 }, [{ name: "fireStart" }]],
  ["fireOut", { e: "fireOut", stationId: 21 }, [{ name: "fireOut" }]],
  ["pickup local", { e: "pickup", slot: 1, itemId: 5 }, [{ name: "pickup" }]],
  ["pickup other", { e: "pickup", slot: 0, itemId: 5 }, [{ name: "pickup", options: HALF }]],
  ["place local", { e: "place", slot: 1, itemId: 5 }, [{ name: "place" }]],
  ["place other", { e: "place", slot: 3, itemId: 5 }, [{ name: "place", options: HALF }]],
  ["throw local", { e: "throw", slot: 1, itemId: 5 }, [{ name: "throw" }]],
  ["throw other", { e: "throw", slot: 2, itemId: 5 }, [{ name: "throw", options: HALF }]],
  ["catch local", { e: "catch", slot: 1, itemId: 5 }, [{ name: "catch" }]],
  ["catch other", { e: "catch", slot: 0, itemId: 5 }, [{ name: "catch", options: HALF }]],
  ["trash local", { e: "trash", slot: 1, itemId: 5 }, [{ name: "trash" }]],
  ["trash other", { e: "trash", slot: 0, itemId: 5 }, [{ name: "trash", options: HALF }]],
  [
    "interactRejected",
    { e: "interactRejected", slot: 1, reason: "out_of_range" },
    [{ name: "reject" }],
  ],
  ["countdown 3", { e: "countdown", n: 3 }, [{ name: "countdownTick" }]],
  ["countdown 2", { e: "countdown", n: 2 }, [{ name: "countdownTick" }]],
  ["countdown 1", { e: "countdown", n: 1 }, [{ name: "countdownTick" }]],
  ["countdown 0", { e: "countdown", n: 0 }, [{ name: "countdownGo" }]],
  ["playerLeft", { e: "playerLeft", slot: 2 }, [{ name: "playerLeft" }]],
  ["playerBack", { e: "playerBack", slot: 2 }, [{ name: "playerBack" }]],
  ["knockedOut local", { e: "knockedOut", slot: 1, x: 850, y: 512 }, [{ name: "knockout" }]],
  ["knockedOut other", { e: "knockedOut", slot: 0, x: 850, y: 512 }, [{ name: "knockout" }]],
  ["chefBack local", { e: "chefBack", slot: 1 }, [{ name: "chefBack" }]],
  ["chefBack other", { e: "chefBack", slot: 2 }, [{ name: "chefBack", options: HALF }]],
  ["rumble", { e: "rumble" }, [{ name: "rumble" }]],
  ["emberLanded", { e: "emberLanded", x: 0, y: 6 }, [{ name: "emberLand" }]],
  ["floorFireOut sprayed", { e: "floorFireOut", x: 4, y: 0, sprayed: true }, [{ name: "fireOut" }]],
  [
    "floorFireOut burnt out",
    { e: "floorFireOut", x: 4, y: 6, sprayed: false },
    [{ name: "fireOut" }],
  ],
];

describe("mapEvent table", () => {
  it.each(table)("%s", (_name, event, expected) => {
    expect(mapEvent(event, local)).toEqual(expected);
  });

  it("success pitch exists only from combo 3", () => {
    const cues = (combo: number) =>
      mapEvent({ e: "orderServed", id: 1, slot: 0, base: 1, tip: 0, combo, total: 1 }, local);
    expect(cues(2)[1]).toBeUndefined();
    expect(cues(3)[1]?.options?.pitch).toBe(1.122);
    expect(cues(1)[0]?.options).toBeUndefined();
  });

  it("the local slot has no options, another slot has gain 0.5", () => {
    expect(mapEvent({ e: "pickup", slot: 1, itemId: 1 }, local)[0]?.options).toBeUndefined();
    expect(mapEvent({ e: "pickup", slot: 2, itemId: 1 }, local)[0]?.options?.gain).toBe(0.5);
  });

  it("is pure: same input gives equal output, input is not changed", () => {
    const event: GameEvent = { e: "throw", slot: 2, itemId: 5 };
    const frozen = Object.freeze({ ...event });
    expect(mapEvent(frozen, local)).toEqual(mapEvent(frozen, local));
  });

  it("every cue name is a real one-shot and no cue carries the table level", () => {
    const names = Object.keys(SOUND_LEVELS);
    for (const [, event] of table) {
      for (const cue of mapEvent(event, local)) {
        expect(names).toContain(cue.name);
        expect(cue.options?.gain ?? 0.5).toBe(0.5);
      }
    }
  });
});

describe("malformed events give no cue and do not throw", () => {
  const bad = (event: unknown) => event as GameEvent;
  it.each([
    bad({ e: "pickup", slot: -1, itemId: 1 }),
    bad({ e: "pickup", slot: 1.5, itemId: 1 }),
    bad({ e: "place", slot: Number.NaN, itemId: 1 }),
    bad({ e: "throw", itemId: 1 }),
    bad({ e: "dishRejected", slot: -1 }),
    bad({ e: "dishRejected" }),
    bad({ e: "playerLeft", slot: Number.NaN }),
    bad({ e: "playerBack" }),
    bad({ e: "washDone" }),
    bad({ e: "fireStart", stationId: -3 }),
    bad({ e: "chopDone", itemId: "x" }),
    bad({ e: "countdown", n: 4 }),
    bad({ e: "countdown", n: -1 }),
    bad({ e: "countdown" }),
    bad({ e: "explode" }),
    bad({ e: "knockedOut", x: 1, y: 1 }),
    bad({ e: "chefBack", slot: -1 }),
    bad({ e: "emberLanded", x: -1, y: 2 }),
    bad({ e: "floorFireOut", x: 1, sprayed: true }),
  ])("%j", (event) => {
    expect(mapEvent(event, local)).toEqual([]);
  });
});

describe("coverage of every GameEvent kind", () => {
  // Written out by hand: a kind added to GameEvent must be added here (compile error) and mapped.
  const examples = {
    orderNew: { e: "orderNew", id: 1, recipeId: "salad" },
    orderServed: { e: "orderServed", id: 1, slot: 0, base: 1, tip: 0, combo: 1, total: 1 },
    orderExpired: { e: "orderExpired", id: 1, penalty: 1 },
    dishRejected: { e: "dishRejected", slot: 1 },
    chopDone: { e: "chopDone", itemId: 1 },
    cookDone: { e: "cookDone", itemId: 1 },
    washDone: { e: "washDone", stationId: 1 },
    burnWarning: { e: "burnWarning", itemId: 1 },
    burnt: { e: "burnt", itemId: 1 },
    fireStart: { e: "fireStart", stationId: 1 },
    fireOut: { e: "fireOut", stationId: 1 },
    pickup: { e: "pickup", slot: 1, itemId: 1 },
    place: { e: "place", slot: 1, itemId: 1 },
    throw: { e: "throw", slot: 1, itemId: 1 },
    catch: { e: "catch", slot: 1, itemId: 1 },
    trash: { e: "trash", slot: 1, itemId: 1 },
    interactRejected: { e: "interactRejected", slot: 1, reason: "out_of_range" },
    countdown: { e: "countdown", n: 3 },
    playerLeft: { e: "playerLeft", slot: 1 },
    playerBack: { e: "playerBack", slot: 1 },
    knockedOut: { e: "knockedOut", slot: 0, x: 850, y: 512 },
    chefBack: { e: "chefBack", slot: 0 },
    rumble: { e: "rumble" },
    emberLanded: { e: "emberLanded", x: 4, y: 6 },
    floorFireOut: { e: "floorFireOut", x: 4, y: 6, sprayed: true },
  } satisfies Record<GameEvent["e"], GameEvent>;
  it("lists exactly the kinds of the literal list below", () => {
    expect(Object.keys(examples).sort()).toEqual(
      [
        "orderNew",
        "orderServed",
        "orderExpired",
        "dishRejected",
        "chopDone",
        "cookDone",
        "washDone",
        "burnWarning",
        "burnt",
        "fireStart",
        "fireOut",
        "pickup",
        "place",
        "throw",
        "catch",
        "trash",
        "interactRejected",
        "countdown",
        "playerLeft",
        "playerBack",
        "knockedOut",
        "chefBack",
        "rumble",
        "emberLanded",
        "floorFireOut",
      ].sort(),
    );
  });

  it.each(Object.entries(examples))("%s is mapped", (_kind, event) => {
    const cues = mapEvent(event, local);
    expect(Array.isArray(cues)).toBe(true);
    expect(cues.length).toBeGreaterThan(0);
  });
});

describe("playEvent", () => {
  afterEach(() => {
    delete oneShotRegistry.serve;
    delete oneShotRegistry.success;
  });

  it("plays each cue once with its options", async () => {
    const harness = createFakeContext();
    const engine = createAudioEngine({ createContext: harness.createContext });
    await engine.unlock();
    const spy = vi.spyOn(engine, "play");
    engine.playEvent(
      { e: "orderServed", id: 1, slot: 0, base: 1, tip: 0, combo: 3, total: 1 },
      local,
    );
    expect(spy.mock.calls).toEqual([
      ["serve", undefined],
      ["success", { pitch: 1.122 }],
    ]);
    spy.mockClear();
    engine.playEvent({ e: "pickup", slot: 0, itemId: 1 }, local);
    expect(spy.mock.calls).toEqual([["pickup", { gain: 0.5 }]]);
    await engine.dispose();
  });

  it("a locked engine plays nothing and does not throw", () => {
    const harness = createFakeContext();
    const engine = createAudioEngine({ createContext: harness.createContext });
    const spy = vi.spyOn(engine, "play");
    expect(() => engine.playEvent({ e: "orderNew", id: 1, recipeId: "x" }, local)).not.toThrow();
    expect(spy.mock.results.every((r) => r.value === false)).toBe(true);
    expect(harness.calls).toBe(0);
  });
});
