// The sounds of the timetables, through the real looks on game-core's fixture levels.
import type { LevelDef } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { describe, expect, it } from "vitest";
import type { LoopName, OneShotName, PlayOptions } from "../game/audioBridge";
import type { FloorFireView } from "../game/entityView";
import { LEVEL_BALLOONS, LEVEL_QUIET_VOLCANO, LEVEL_STREET } from "../game/testing/levels";
import type { EnvSnap } from "../net/protocol";
import { EnvironmentLooks } from "./environmentLooks";
import { EnvironmentSounds } from "./environmentSounds";

const NO_VIEW = {
  setWalkers: () => undefined,
  setCars: () => undefined,
  setCarWarnings: () => undefined,
  setPlanks: () => undefined,
  setEruption: () => undefined,
};
const FAR = { x: 100, y: 100 };

function setUp(def: LevelDef) {
  const level = loadLevel(def, 2);
  const env = new Map<string, EnvSnap>();
  const floorFires = new Map<string, FloorFireView>();
  for (const { id } of def.environment) env.set(id, { id, phase: 0, since: 0 });
  const looks = new EnvironmentLooks(level, { env, floorFires }, NO_VIEW);
  let now = 0;
  const heard: { name: OneShotName; tick: number; pan: number }[] = [];
  const loops: [string, LoopName | null][] = [];
  const sounds = new EnvironmentSounds(level, {
    play: (name: OneShotName, options?: PlayOptions) =>
      heard.push({ name, tick: now, pan: options?.pan ?? Number.NaN }),
    loop: (key: string, name: LoopName | null) => loops.push([key, name]),
  });
  const at = (tick: number, me: { x: number; y: number } | null = FAR, jumped = false): void => {
    now = tick;
    looks.update(tick);
    sounds.update(looks, tick, jumped, me);
  };
  /** Every third of a tick from `from` to `to`; the first is a jump. */
  const run = (from: number, to: number, me: { x: number; y: number } | null = FAR): void => {
    for (let i = 0; from + i / 3 <= to; i++) at(from + i / 3, me, i === 0);
  };
  const ticksOf = (name: OneShotName) =>
    heard.filter((h) => h.name === name).map((h) => Math.round(h.tick * 100) / 100);
  return { at, run, heard, loops, ticksOf, sounds, env, floorFires };
}

describe("cars", () => {
  // Lane 0 starts a car at 360, 840, 1320; lane 1 at 600, 1080, 1560.
  it("sound the horn once, exactly when a warning begins, and pass once per car", () => {
    const { run, ticksOf } = setUp(LEVEL_STREET);
    run(0, 1400);
    expect(ticksOf("carHorn")).toEqual([240, 480, 720, 960, 1200]);
    expect(ticksOf("carPass")).toEqual([360, 600, 840, 1080, 1320]);
  });

  it("are heard from the side they come from", () => {
    const { run, heard } = setUp(LEVEL_STREET);
    run(0, 620);
    const [first, second] = heard.filter((h) => h.name === "carHorn").map((h) => h.pan);
    expect(first).toBeLessThan(-0.3); // lane 0 comes in from the left
    expect(second).toBeGreaterThan(0.3);
    for (const h of heard) expect(Math.abs(h.pan)).toBeLessThanOrEqual(1);
  });

  it("stay silent for what began before the player came (a rejoin) or while the tab slept", () => {
    const { run, ticksOf } = setUp(LEVEL_STREET);
    run(300, 380); // in the middle of the warning
    expect(ticksOf("carHorn")).toEqual([]);
    expect(ticksOf("carPass")).toEqual([360]);
    run(610, 700); // a jump into the pass of the scooter
    expect(ticksOf("carHorn")).toEqual([]);
    expect(ticksOf("carPass")).toEqual([360]);
  });

  it.each([
    ["a horn", 240, "carHorn"],
    ["a pass", 360, "carPass"],
  ] as const)(
    "sound %s once, wherever the clock is set back from and to round it",
    (_, at, name) => {
      for (const reached of [0, 0.3, 1, 3, 6]) {
        const made = setUp(LEVEL_STREET);
        made.run(at - 20, at + reached);
        for (let t = at + reached - 7; t < at + 30; t += 0.7) made.at(t);
        expect(made.ticksOf(name)).toHaveLength(1);
      }
    },
  );

  it("are not heard twice when the clock stands still", () => {
    const { at, ticksOf } = setUp(LEVEL_STREET);
    at(239.5, FAR, true);
    for (let i = 0; i < 10; i++) at(240.2);
    for (let i = 0; i < 10; i++) at(360.1);
    expect(ticksOf("carHorn")).toHaveLength(1);
    expect(ticksOf("carPass")).toHaveLength(1);
  });
});

describe("planks", () => {
  it("creak once as a turn begins and lock once as it ends, both planks together", () => {
    const { run, ticksOf } = setUp(LEVEL_BALLOONS);
    run(0, 1100);
    // A turn begins at 300, 648 and 996 and takes 48 ticks; `turned` is still 0 on its first moment.
    expect(ticksOf("plankCreak")).toEqual([300.33, 648.33, 996.33]);
    expect(ticksOf("plankLock")).toEqual([348, 696, 1044]);
  });

  it("do not creak or lock again when the clock is set back over it", () => {
    for (const [at, name] of [
      [300, "plankCreak"],
      [348, "plankLock"],
    ] as const) {
      const { run, at: show, ticksOf } = setUp(LEVEL_BALLOONS);
      run(at - 20, at + 3);
      for (let t = at - 6; t < at + 20; t += 0.7) show(t);
      expect(ticksOf(name)).toHaveLength(1);
    }
  });

  it("only lock when the player comes in the middle of a turn", () => {
    const { run, ticksOf } = setUp(LEVEL_BALLOONS);
    run(320, 400);
    expect(ticksOf("plankCreak")).toEqual([]);
    expect(ticksOf("plankLock")).toEqual([348]);
  });
});

describe("walkers", () => {
  // Route 0's first walker sets out at tick 120 from (0.5, 3.5) to the east; route 1's at 240.
  it("step every 0.45 s while the nearest is within 4 tiles of my chef", () => {
    const { run, ticksOf } = setUp(LEVEL_STREET);
    run(0, 230, { x: 2.5, y: 3.5 });
    expect(ticksOf("walkerStep")).toEqual([120, 147, 174, 201, 228]);
  });

  it("are silent beyond 4 tiles, and with no chef of mine on the field", () => {
    const near = setUp(LEVEL_STREET);
    near.run(0, 200, { x: 0.5, y: 7.4 }); // 3.9 tiles from the gate
    expect(near.ticksOf("walkerStep").length).toBeGreaterThan(0);
    const far = setUp(LEVEL_STREET);
    far.run(0, 125, { x: 0.5, y: 7.6 });
    expect(far.ticksOf("walkerStep")).toEqual([]);
    const out = setUp(LEVEL_STREET);
    out.run(0, 200, null);
    expect(out.ticksOf("walkerStep")).toEqual([]);
  });

  it("do not step twice when the clock is set back", () => {
    const { run, at, ticksOf } = setUp(LEVEL_STREET);
    const me = { x: 2.5, y: 3.5 };
    run(100, 121, me);
    for (let t = 115; t < 160; t += 1) at(t, me);
    expect(ticksOf("walkerStep")).toEqual([120, 147]);
  });

  it("do not patter when one hovers at the edge of 4 tiles", () => {
    const { at, ticksOf } = setUp(LEVEL_STREET);
    at(119, FAR, true);
    for (let i = 0; i < 27; i++) at(120 + i, i % 2 === 0 ? { x: 1, y: 3.5 } : FAR);
    expect(ticksOf("walkerStep")).toEqual([120]);
  });
});

describe("the wind", () => {
  it("blows on a level of the sky only, under its own key, until the end", () => {
    const sky = setUp({ ...LEVEL_BALLOONS, theme: "sky-balloons" });
    sky.run(0, 10);
    expect(sky.loops[0]).toEqual(["wind", "wind"]);
    sky.sounds.stop();
    expect(sky.loops.at(-1)).toEqual(["wind", null]);
    const n = sky.loops.length;
    sky.sounds.stop();
    expect(sky.loops).toHaveLength(n);

    const street = setUp({ ...LEVEL_STREET, theme: "busy-street" });
    street.run(0, 100);
    street.sounds.stop();
    expect(street.loops).toEqual([]);
  });

  it("is asked for again now and then: it cannot start before the player's first key", () => {
    const { run, loops } = setUp({ ...LEVEL_BALLOONS, theme: "sky-balloons" });
    run(0, 120);
    expect(loops.length).toBeGreaterThanOrEqual(3);
    expect(loops.length).toBeLessThan(10);
  });
});

describe("floor fires", () => {
  /** What sounds after the calls so far, by the engine's rule: a third is refused, for good. */
  function sounding(loops: readonly [string, LoopName | null][]): string[] {
    const on = new Set<string>();
    for (const [key, name] of loops) {
      if (name === null) on.delete(key);
      else if (on.size < 2) on.add(key);
    }
    return [...on].sort();
  }
  const burn = (fires: Map<string, FloorFireView>, env: Map<string, EnvSnap>, ...at: string[]) => {
    fires.clear();
    for (const key of at) {
      const [x = 0, y = 0] = key.split(",").map(Number);
      fires.set(key, { x, y, progress: 0 });
    }
    env.set("eruption", { id: "eruption", phase: 0, since: 0 });
  };

  it("sound for the two nearest my chef: the unwanted is stopped before the wanted starts", () => {
    const { at, loops, floorFires, env } = setUp(LEVEL_QUIET_VOLCANO);
    burn(floorFires, env, "2,2", "5,2", "8,2");
    at(100, { x: 2.5, y: 3.5 }, true);
    expect(loops).toEqual([
      ["floorfire:2,2", "fire"],
      ["floorfire:5,2", "fire"],
    ]);
    loops.length = 0;
    at(101, { x: 9.5, y: 3.5 });
    expect(loops[0]).toEqual(["floorfire:2,2", null]);
    expect(loops.slice(1)).toEqual([
      ["floorfire:8,2", "fire"],
      ["floorfire:5,2", "fire"],
    ]);
  });

  it("follow the fires as they end, and stop with the match", () => {
    const { at, loops, floorFires, env, sounds } = setUp(LEVEL_QUIET_VOLCANO);
    const me = { x: 2.5, y: 3.5 };
    burn(floorFires, env, "2,2", "5,2", "8,2");
    at(100, me, true);
    burn(floorFires, env, "5,2", "8,2");
    at(101, me);
    expect(sounding(loops)).toEqual(["floorfire:5,2", "floorfire:8,2"]);
    burn(floorFires, env, "8,2");
    at(102, me);
    expect(sounding(loops)).toEqual(["floorfire:8,2"]);
    sounds.stop();
    expect(sounding(loops)).toEqual([]);
  });

  it("are not asked for on every frame, but again after half a second (the engine may refuse)", () => {
    const { at, loops, floorFires, env } = setUp(LEVEL_QUIET_VOLCANO);
    burn(floorFires, env, "2,2");
    for (let t = 100; t < 130; t++) at(t, FAR, t === 100);
    expect(loops).toHaveLength(1);
    at(130);
    expect(loops).toHaveLength(2);
  });

  it("keep their two while I am knocked out", () => {
    const { at, loops, floorFires, env } = setUp(LEVEL_QUIET_VOLCANO);
    burn(floorFires, env, "2,2", "5,2", "8,2");
    at(100, { x: 9.5, y: 3.5 }, true);
    at(101, null);
    expect(sounding(loops)).toEqual(["floorfire:5,2", "floorfire:8,2"]);
  });
});
