// The renderer's poses at chosen ticks, on game-core's fixture levels (their timetables are in the
// comments of those files). The mechanics' clock starts at SINCE.
import { getLevel, type LevelDef } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import type { CarPose, EruptionPose, PlankPose, WalkerPose } from "@kc/game-renderer";
import { describe, expect, it } from "vitest";
import type { FloorFireView } from "../game/entityView";
import { LEVEL_BALLOONS, LEVEL_QUIET_VOLCANO, LEVEL_STREET } from "../game/testing/levels";
import type { EnvSnap } from "../net/protocol";
import { EnvironmentLooks } from "./environmentLooks";

const SINCE = 181;
const { PI } = Math;

/** What the setters were given last (a copy), and every object and list they were ever given. */
class Recorder {
  walkers: WalkerPose[] = [];
  cars: CarPose[] = [];
  lit: boolean[] = [];
  planks: PlankPose[] = [];
  eruption: EruptionPose = { rumble: -1, shadows: [], fires: [] };
  calls: string[] = [];
  readonly given = new Set<unknown>();
  private note(name: string, ...things: readonly unknown[]): void {
    this.calls.push(name);
    for (const t of things) this.given.add(t);
  }
  setWalkers(poses: readonly WalkerPose[]): void {
    this.note("walkers", poses, ...poses);
    this.walkers = structuredClone(poses) as WalkerPose[];
  }
  setCars(poses: readonly CarPose[]): void {
    this.note("cars", poses, ...poses);
    this.cars = structuredClone(poses) as CarPose[];
  }
  setCarWarnings(lit: readonly boolean[]): void {
    this.note("lit");
    this.lit = [...lit];
  }
  setPlanks(poses: readonly PlankPose[]): void {
    this.note("planks", poses, ...poses);
    this.planks = structuredClone(poses) as PlankPose[];
  }
  setEruption(pose: EruptionPose): void {
    this.note("eruption", pose, pose.shadows, pose.fires, ...pose.shadows, ...pose.fires);
    this.eruption = structuredClone(pose);
  }
}

function setUp(def: LevelDef) {
  const env = new Map<string, EnvSnap>();
  const floorFires = new Map<string, FloorFireView>();
  for (const { id } of def.environment) env.set(id, { id, phase: 0, since: SINCE });
  const shown = new Recorder();
  const looks = new EnvironmentLooks(loadLevel(def, 2), { env, floorFires }, shown);
  /** `at` ticks after the mechanics' start. */
  const show = (at: number): Recorder => {
    looks.update(SINCE + at);
    return shown;
  };
  return { env, floorFires, shown, looks, show };
}

describe("walkers", () => {
  it("stand at the core's place, face where they walk and carry how far they have come", () => {
    const { show } = setUp(LEVEL_STREET);
    expect(show(-50).walkers).toEqual([]);
    expect(show(119).walkers).toEqual([]);
    const [first] = show(120 + 60).walkers;
    expect(first).toMatchObject({ look: "shopper", y: 3.5, angle: 0 });
    expect(first?.x).toBeCloseTo(0.5 + 1.4, 9);
    expect(first?.walked).toBeCloseTo(1.4, 9);
  });

  it("move between two ticks, and turn at a corner: south is a quarter turn, west a half", () => {
    const { show } = setUp(LEVEL_STREET);
    expect(show(180.5).walkers[0]?.x).toBeCloseTo(0.5 + (60.5 * 1.4) / 60, 9);
    // Route 0 has its corner after 9 tiles; route 1 walks to the west.
    const at = show(120 + (10 / 1.4) * 60).walkers;
    expect(at[0]).toMatchObject({ look: "shopper", x: 9.5 });
    expect(at[0]?.y).toBeCloseTo(4.5, 6);
    expect(at[0]?.angle).toBeCloseTo(PI / 2, 9);
    expect(at.find((w) => w.y === 8.5)?.angle).toBeCloseTo(PI, 9);
  });
});

describe("walkers heading north", () => {
  it("face against y, a quarter turn the other way", () => {
    const { show } = setUp({
      ...LEVEL_STREET,
      environment: LEVEL_STREET.environment.map((m) =>
        m.id === "walkers"
          ? { ...m, routes: m.routes.map((r) => ({ ...r, path: [...r.path].reverse() })) }
          : m,
      ),
    });
    const [first] = show(120 + 60).walkers;
    expect(first?.x).toBe(9.5);
    expect(first?.y).toBeCloseTo(12.5 - 1.4, 9);
    expect(first?.angle).toBeCloseTo(-PI / 2, 9);
  });
});

describe("cars", () => {
  it("drive along their lane, turned the way it runs", () => {
    const { show } = setUp(LEVEL_STREET);
    expect(show(359).cars).toEqual([]);
    expect(show(420).cars).toEqual([{ vehicle: "van", x: 5, y: 6.5, angle: 0 }]);
    expect(show(660).cars).toEqual([{ vehicle: "scooter", x: 7, y: 7.5, angle: PI }]);
  });

  it("face south and north on a lane along y", () => {
    const lanes = [
      { axis: "y", at: 6, direction: 1, everySeconds: 8, offsetSeconds: 6, vehicle: "van" },
      { axis: "y", at: 7, direction: -1, everySeconds: 8, offsetSeconds: 6, vehicle: "van" },
    ] as const;
    const { show } = setUp({
      ...LEVEL_STREET,
      environment: [{ id: "cars", lanes: lanes.map((l) => ({ ...l })) }],
    });
    expect(show(420).cars.map((c) => c.angle)).toEqual([PI / 2, -PI / 2]);
  });

  it("are announced by their lane's lights for the 120 ticks before they come", () => {
    const { show } = setUp(LEVEL_STREET);
    expect(show(-50).lit).toEqual([false, false]);
    expect(show(239).lit).toEqual([false, false]);
    expect(show(240).lit).toEqual([true, false]);
    expect(show(359.5).lit).toEqual([true, false]);
    expect(show(360).lit).toEqual([false, false]);
    expect(show(480).lit).toEqual([false, true]);
  });
});

describe("planks", () => {
  it("rest in the first direction before play, in the order of the level", () => {
    const { show } = setUp(LEVEL_BALLOONS);
    expect(show(-100).planks).toEqual([
      { angle: 0, joined: true, warning: false },
      { angle: PI, joined: true, warning: false },
    ]);
  });

  it("warn for the last 90 ticks of a rest, not while they turn", () => {
    const { show } = setUp(LEVEL_BALLOONS);
    expect(show(209).planks.map((p) => p.warning)).toEqual([false, false]);
    expect(show(210).planks.map((p) => p.warning)).toEqual([true, true]);
    expect(show(299).planks.map((p) => p.warning)).toEqual([true, true]);
    expect(show(300).planks.map((p) => [p.warning, p.joined])).toEqual([
      [false, false],
      [false, false],
    ]);
  });

  it("warn before every turn, also while they join nothing: it tells who waits that they come", () => {
    const { show } = setUp(LEVEL_BALLOONS);
    // The second rest, over the open sky, from 348 to 648.
    expect(show(557).planks.map((p) => [p.joined, p.warning])).toEqual([
      [false, false],
      [false, false],
    ]);
    expect(show(558).planks.map((p) => [p.joined, p.warning])).toEqual([
      [false, true],
      [false, true],
    ]);
    expect(show(647.9).planks.every((p) => p.warning)).toBe(true);
    for (const turning of [648, 670, 695.9, 696]) {
      expect(show(turning).planks.some((p) => p.warning)).toBe(false);
    }
  });

  it("lie at exactly the angle of their direction in every rest", () => {
    const { show } = setUp(LEVEL_BALLOONS);
    for (let step = 0; step < 6; step++) {
      for (const into of [0, 0.4, 150, 299.9]) {
        const quarters = show(step * 348 + into).planks.map((p) => p.angle / (PI / 2));
        for (const q of quarters) expect(Math.round(q)).toBe(q);
      }
    }
  });

  it("turn a quarter the short way round and rest, not joined, over the open sky", () => {
    const { show } = setUp(LEVEL_BALLOONS);
    const half = show(324).planks;
    expect(half[0]?.angle).toBeCloseTo(-PI / 4, 9); // east to north
    expect(half[1]?.angle).toBeCloseTo((5 * PI) / 4, 9); // west to north, on over the north-west
    expect(half.some((p) => p.joined)).toBe(false);
    const north = show(348).planks;
    expect(north).toEqual([
      { angle: -PI / 2, joined: false, warning: false },
      { angle: -PI / 2, joined: false, warning: false },
    ]);
    expect(show(348 + 324).planks[0]?.angle).toBeCloseTo(-PI / 4, 9); // and back
    expect(show(696).planks[0]).toEqual({ angle: 0, joined: true, warning: false });
  });
});

describe("the eruption", () => {
  const erupting = () => {
    const made = setUp(LEVEL_QUIET_VOLCANO);
    /** The phase began `at` ticks after SINCE. */
    const phase = (n: number, at: number, embers?: [number, number, number][]): void => {
      const snap: EnvSnap = { id: "eruption", phase: n, since: SINCE + at };
      if (embers !== undefined) snap.embers = embers.map(([x, y, t]) => [x, y, SINCE + t]);
      made.env.set("eruption", snap);
    };
    return { ...made, phase };
  };

  it("is given on every update, empty and still while the volcano is calm", () => {
    const { show, shown } = erupting();
    show(10);
    show(11);
    expect(shown.calls).toEqual(["eruption", "eruption"]);
    expect(shown.eruption).toEqual({ rumble: 0, shadows: [], fires: [] });
  });

  it("rumbles 0 at rest, up to 1 in half a second, 1 until the embers fall, then down to 0 again", () => {
    const { show, phase } = erupting();
    const rumble = (at: number) => show(at).eruption.rumble;
    expect(rumble(99)).toBe(0);
    phase(1, 100);
    expect(rumble(100)).toBeCloseTo(1 / 30, 9);
    expect(rumble(114)).toBeCloseTo(0.5, 9);
    expect(rumble(129)).toBe(1);
    expect(rumble(279)).toBe(1);
    // The rumble's 180 ticks are over, whether or not the word of phase 2 has come.
    expect(rumble(294)).toBeCloseTo(0.5, 9);
    phase(2, 280, [[3, 2, 370]]);
    expect(rumble(309)).toBe(0);
    expect(rumble(360)).toBe(0); // the embers fall
    phase(0, 370);
    expect(rumble(380)).toBe(0);
  });

  it("ramps from 0 when the match is joined in the middle of a rumble", () => {
    const { show, phase } = erupting();
    phase(1, 100);
    expect(show(200).eruption.rumble).toBe(0);
    expect(show(215).eruption.rumble).toBeCloseTo(0.5, 9);
  });

  it("marks a tile only in the last 90 ticks before its ember lands, from 0 up to 1", () => {
    const { show, phase } = erupting();
    const embers: [number, number, number][] = [
      [3, 2, 190],
      [6, 5, 214],
    ];
    phase(2, 100, embers);
    expect(show(99.5).eruption.shadows).toEqual([]);
    expect(show(100).eruption.shadows).toEqual([{ x: 3, y: 2, grown: 0 }]);
    expect(show(123.9).eruption.shadows).toHaveLength(1);
    const two = show(145).eruption;
    expect(two.shadows).toEqual([
      { x: 3, y: 2, grown: 0.5 },
      { x: 6, y: 5, grown: expect.closeTo(21 / 90, 9) as number },
    ]);
    expect(two.fires).toEqual([]);
    // The last 0.4, in which the ember itself falls: from 54 ticks after the shadow began.
    expect(show(154).eruption.shadows[0]?.grown).toBeCloseTo(0.6, 9);
    expect(show(189.9).eruption.shadows[0]?.grown).toBeLessThan(1);
  });

  it("turns a shadow into a fire on the landing tick, before the server's word, and never both", () => {
    const { show, phase, floorFires } = erupting();
    phase(2, 100, [
      [3, 2, 190],
      [6, 5, 214],
    ]);
    const landed = show(190).eruption;
    expect(landed.shadows).toEqual([{ x: 6, y: 5, grown: expect.closeTo(66 / 90, 9) as number }]);
    expect(landed.fires).toEqual([{ x: 3, y: 2 }]);
    // Long past both: a shadow never grows beyond 1.
    expect(show(400).eruption).toMatchObject({ shadows: [], fires: [{ x: 3 }, { x: 6 }] });
    // The word comes: the ember is gone from the list, the tile burns.
    phase(2, 100, [[6, 5, 214]]);
    floorFires.set("3,2", { x: 3, y: 2, progress: 0 });
    const said = show(200).eruption;
    expect(said.fires).toEqual([{ x: 3, y: 2, progress: 0 }]);
    expect(said.shadows).toHaveLength(1);
  });

  it("does not mark a tile that burns already", () => {
    const { show, phase, floorFires } = erupting();
    floorFires.set("3,2", { x: 3, y: 2, progress: 0 });
    phase(2, 100, [[3, 2, 190]]);
    expect(show(150).eruption).toMatchObject({ shadows: [], fires: [{ x: 3, y: 2 }] });
    expect(show(195).eruption.fires).toHaveLength(1);
  });

  it("shows the fires of the last snapshot, and none of a fire that is out", () => {
    const { show, phase, floorFires } = erupting();
    floorFires.set("3,2", { x: 3, y: 2, progress: 0 });
    floorFires.set("6,5", { x: 6, y: 5, progress: 40 });
    phase(0, 100); // each change comes with a new EnvSnap
    expect(show(150).eruption.fires).toHaveLength(2);
    floorFires.delete("3,2");
    phase(0, 100);
    expect(show(151).eruption.fires).toEqual([{ x: 6, y: 5, progress: 40 }]);
  });
});

describe("every frame", () => {
  it("reuses its lists and poses: no new object after a whole timetable has been seen once", () => {
    for (const def of [LEVEL_STREET, LEVEL_BALLOONS]) {
      const { show, shown } = setUp(def);
      for (let t = 0; t < 3000; t++) show(t + 0.5);
      const known = shown.given.size;
      for (let t = 3000; t < 9000; t++) show(t + 0.5);
      expect(shown.given.size).toBe(known);
    }
    const { show, shown, env } = setUp(LEVEL_QUIET_VOLCANO);
    env.set("eruption", {
      id: "eruption",
      phase: 2,
      since: SINCE,
      embers: [
        [3, 2, SINCE + 90],
        [6, 5, SINCE + 114],
      ],
    });
    for (let t = 0; t < 200; t++) show(t);
    const known = shown.given.size;
    for (let t = 0; t < 200; t++) show(t);
    expect(shown.given.size).toBe(known);
  });

  it("sets everything also before the first snapshot: an empty street, resting planks, a calm rim", () => {
    const street = setUp(LEVEL_STREET);
    street.env.clear();
    expect(street.show(400).calls).toEqual(["walkers", "cars", "lit"]);
    expect(street.shown).toMatchObject({ walkers: [], cars: [], lit: [false, false] });
    const sky = setUp(LEVEL_BALLOONS);
    sky.env.clear();
    expect(sky.show(320).planks.map((p) => p.angle)).toEqual([0, PI]);
    const rim = setUp(LEVEL_QUIET_VOLCANO);
    rim.env.clear();
    expect(rim.show(5).eruption).toEqual({ rumble: 0, shadows: [], fires: [] });
  });

  it("calls only the setters of the things the level has", () => {
    const street = setUp(LEVEL_STREET);
    expect(street.show(0).calls).toEqual(["walkers", "cars", "lit"]);
    const sky = setUp(LEVEL_BALLOONS);
    expect(sky.show(0).calls).toEqual(["planks"]);
    const still = setUp(getLevel("starter-kitchen"));
    expect(still.show(0).calls).toEqual([]);
  });
});
