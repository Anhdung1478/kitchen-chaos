// What the four mechanics of Milestone 12 share from the start: a runtime of their own, and the wire
// form of milestone-12.md §B1. Their behaviour has its own tests.
import { LevelDefSchema, type LevelDef } from "@kc/game-content";
import { SnapshotSchema, type EnvSnap } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { loadLevel, type LevelRuntime } from "../level";
import type { MatchState } from "../match";
import { buildSnapshot, commitSnapshot } from "../snapshot";
import { useFixtureContent } from "../testing/content";
import { LEVEL_OPEN, LEVEL_WATER } from "../testing/fixtures";
import { newMatch } from "../testing/match";
import { LEVEL_CARS, LEVEL_ERUPTION, LEVEL_PLANKS, LEVEL_WALKERS } from "../testing/mechanicLevels";
import { startPlaying } from "../testing/run";
import { applyEnvSnaps, ENV_MECHANICS } from "./mechanics";
import { envSnaps } from "./snaps";
import type { EruptionRuntime } from "./types";

useFixtureContent();

const CASES: [string, LevelDef][] = [
  ["walkers", LEVEL_WALKERS],
  ["cars", LEVEL_CARS],
  ["turning-planks", LEVEL_PLANKS],
  ["eruption", LEVEL_ERUPTION],
];

function eruptionOf(s: MatchState): EruptionRuntime {
  const env = s.env[0];
  if (env?.id !== "eruption") throw new Error("no eruption");
  return env;
}

describe.each(CASES)("%s", (id, def) => {
  const mechanic = ENV_MECHANICS[id as keyof typeof ENV_MECHANICS];

  it("has a fixture level the content schema accepts", () => {
    expect(LevelDefSchema.safeParse(def).error?.issues).toBeUndefined();
  });

  it("starts with phase 0 at startsAtTick, and the wire says just that", () => {
    const s = newMatch({ level: def });
    expect(s.env).toHaveLength(1);
    expect(s.env[0]).toMatchObject({ id, def: def.environment[0], phase: 0, sinceTick: 181 });
    expect(JSON.stringify(envSnaps(s))).toBe(`[{"id":"${id}","phase":0,"since":181}]`);
    startPlaying(s);
    expect(envSnaps(s)).toEqual([{ id, phase: 0, since: 181 }]);
  });

  it("gives the same runtime from the wire, and refuses a phase it does not have", () => {
    const s = newMatch({ level: def });
    const snap: EnvSnap = { id, phase: 0, since: 181 };
    expect(mechanic.fromSnap(snap, s.level)).toEqual(s.env[0]);
    expect(() => mechanic.fromSnap({ ...snap, phase: 3 }, s.level)).toThrow(
      `${id}: snapshot phase 3`,
    );
    expect(() => mechanic.fromSnap(snap, loadLevel(LEVEL_OPEN, 2))).toThrow(`${id}: level fx-open`);
  });

  it("refuses the def of another mechanic", () => {
    const [other] = LEVEL_WATER.environment;
    if (other === undefined) throw new Error("no gangplank");
    expect(() => mechanic.init(other, loadLevel(def, 2), 1)).toThrow(`${id}: expected`);
  });

  it("leaves the loaded level as it is when the snapshot is applied", () => {
    const level: LevelRuntime = loadLevel(def, 2);
    const before = [...level.world.solid];
    applyEnvSnaps(level.world, level, [{ id, phase: 0, since: 181 }], 181);
    expect([...level.world.solid]).toEqual(before);
  });
});

describe("the wire form of an eruption", () => {
  const EMBERS = [
    { x: 4, y: 3, landTick: 1171 },
    { x: 2, y: 1, landTick: 1195 },
  ];
  const fire = (x: number, y: number, sprayTicks: number) => ({
    x,
    y,
    sinceTick: 1100,
    spreadTicks: 71,
    sprayTicks,
  });
  function erupting(): MatchState {
    const s = newMatch({ level: LEVEL_ERUPTION });
    startPlaying(s);
    const env = eruptionOf(s);
    env.phase = 2;
    env.sinceTick = 1081;
    env.embers = EMBERS.map((e) => ({ ...e }));
    env.fires = [fire(4, 1, 0), fire(1, 2, 45), fire(5, 2, 89)];
    return s;
  }
  const WIRE: EnvSnap = {
    id: "eruption",
    phase: 2,
    since: 1081,
    embers: [
      [4, 3, 1171],
      [2, 1, 1195],
    ],
    fires: [
      [4, 1, 0],
      [1, 2, 50],
      [5, 2, 98],
    ],
  };

  it("carries embers and fires through a full snapshot, the schema and back", () => {
    const s = erupting();
    const wire: unknown = JSON.parse(JSON.stringify(buildSnapshot(s, 0, true)));
    const snap = SnapshotSchema.parse(wire);
    expect(snap.env).toEqual([WIRE]);
    const [first] = snap.env ?? [];
    if (first === undefined) throw new Error("no env");
    const back = ENV_MECHANICS.eruption.fromSnap(first, s.level) as EruptionRuntime;
    expect(back).toMatchObject({ phase: 2, sinceTick: 1081, embers: EMBERS });
    expect(back.fires.map((f) => [f.x, f.y])).toEqual([
      [4, 1],
      [1, 2],
      [5, 2],
    ]);
  });

  it("is in a delta when an ember, a fire or its progress changed, and only then", () => {
    const s = erupting();
    commitSnapshot(s);
    expect(buildSnapshot(s, 0, false).env).toBeUndefined();
    const env = eruptionOf(s);
    env.embers.shift();
    expect(buildSnapshot(s, 0, false).env?.[0]?.embers).toEqual([[2, 1, 1195]]);
    commitSnapshot(s);
    const first = env.fires[0];
    if (first === undefined) throw new Error("no fire");
    first.sprayTicks = 1;
    expect(buildSnapshot(s, 0, false).env?.[0]?.fires?.[0]).toEqual([4, 1, 1]);
    commitSnapshot(s);
    env.embers = [];
    env.fires = [];
    expect(buildSnapshot(s, 0, false).env).toEqual([{ id: "eruption", phase: 2, since: 1081 }]);
  });
});
