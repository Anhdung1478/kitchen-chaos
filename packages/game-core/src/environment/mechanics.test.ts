import type { EnvSnap } from "@kc/shared";
import { describe, expect, it } from "vitest";
import { loadLevel } from "../level";
import type { MatchState } from "../match";
import { isSolid } from "../physics";
import { useFixtureContent } from "../testing/content";
import { LEVEL_KITCHEN, LEVEL_WATER } from "../testing/fixtures";
import { newMatch } from "../testing/match";
import { cars } from "./cars";
import { eruption } from "./eruption";
import { gangplank } from "./gangplank";
import { applyEnvSnaps, ENV_MECHANICS, initEnvironment, tickEnvironment } from "./mechanics";
import { envSnaps } from "./snaps";
import { turningPlanks } from "./turningPlanks";
import { walkers } from "./walkers";

useFixtureContent();

function waterMatch(): MatchState {
  const s = newMatch({ level: LEVEL_WATER });
  s.env = initEnvironment(s.level, s.startsAtTick);
  return s;
}

/** Runs tickEnvironment once for every tick after s.tick up to `to`. */
function runTo(s: MatchState, to: number): void {
  for (let t = s.tick + 1; t <= to; t++) {
    s.tick = t;
    tickEnvironment(s, []);
  }
}

describe("ENV_MECHANICS", () => {
  it("maps each mechanic id to its plug-in", () => {
    expect(ENV_MECHANICS).toEqual({
      gangplank,
      walkers,
      cars,
      "turning-planks": turningPlanks,
      eruption,
    });
    for (const [id, mechanic] of Object.entries(ENV_MECHANICS)) expect(mechanic.id).toBe(id);
    expect(ENV_MECHANICS.gangplank.id).toBe("gangplank");
    expect(Object.isFrozen(ENV_MECHANICS)).toBe(true);
  });
});

describe("initEnvironment", () => {
  it("builds one runtime per level mechanic, in level order", () => {
    const s = newMatch({ level: LEVEL_WATER });
    expect(initEnvironment(s.level, 181)).toEqual([
      {
        id: "gangplank",
        def: LEVEL_WATER.environment[0],
        phase: 0,
        sinceTick: 181,
        tiles: [{ x: 4, y: 2 }],
      },
    ]);
  });

  it("is empty for a level without mechanics", () => {
    const s = newMatch({ level: LEVEL_KITCHEN });
    expect(initEnvironment(s.level, 181)).toEqual([]);
  });
});

describe("tickEnvironment", () => {
  it("ticks every mechanic of state.env", () => {
    const s = waterMatch();
    runTo(s, 781);
    expect(envSnaps(s)).toEqual([{ id: "gangplank", phase: 1, since: 781 }]);
    expect(isSolid(s.level.world, 4, 2)).toBe(true);
  });

  it("does nothing without mechanics", () => {
    const s = newMatch({ level: LEVEL_KITCHEN });
    s.env = initEnvironment(s.level, s.startsAtTick);
    const solid = s.level.world.solid.slice();
    const bodies = s.players.map((p) => ({ ...p.body }));
    runTo(s, 2000);
    expect(s.env).toEqual([]);
    expect(s.level.world.solid).toEqual(solid);
    expect(s.players.map((p) => p.body)).toEqual(bodies);
  });
});

describe("applyEnvSnaps", () => {
  it("makes a client world match the server's plank at every tick from a snapshot at 770", () => {
    const server = waterMatch();
    runTo(server, 770);
    const snaps = envSnaps(server);
    const client = loadLevel(LEVEL_WATER, 2);
    for (let t = 771; t <= 800; t++) {
      runTo(server, t);
      applyEnvSnaps(client.world, client, snaps, t);
      expect(isSolid(client.world, 4, 2), `tick ${t}`).toBe(isSolid(server.level.world, 4, 2));
    }
    expect(isSolid(client.world, 4, 2)).toBe(true);
  });

  it("sets the tile both ways and touches no other tile", () => {
    const client = loadLevel(LEVEL_WATER, 2);
    const before = client.world.solid.slice();
    const snaps: EnvSnap[] = [{ id: "gangplank", phase: 1, since: 781 }];
    applyEnvSnaps(client.world, client, snaps, 900);
    expect(isSolid(client.world, 4, 2)).toBe(true);
    applyEnvSnaps(client.world, client, snaps, 1261);
    expect(isSolid(client.world, 4, 2)).toBe(false);
    expect(client.world.solid).toEqual(before);
  });

  it("does nothing with no snaps", () => {
    const client = loadLevel(LEVEL_WATER, 2);
    const before = client.world.solid.slice();
    applyEnvSnaps(client.world, client, [], 900);
    expect(client.world.solid).toEqual(before);
  });

  it("throws for an unknown mechanic id", () => {
    const client = loadLevel(LEVEL_WATER, 2);
    expect(() =>
      applyEnvSnaps(client.world, client, [{ id: "tide", phase: 0, since: 0 }], 900),
    ).toThrow("unknown environment mechanic: tide");
  });
});
