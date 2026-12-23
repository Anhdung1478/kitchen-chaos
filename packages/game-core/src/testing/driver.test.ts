import { describe, expect, it } from "vitest";
import { buildInteractView } from "../interaction";
import { getPlayer, removePlayer, setPlayerConnected, type MatchState, type Slot } from "../match";
import { useFixtureContent } from "./content";
import { accessTile, createDriver, createNavigator } from "./driver";
import { LEVEL_KITCHEN, LEVEL_OPEN } from "./fixtures";
import { newMatch } from "./match";
import { startPlaying } from "./run";

useFixtureContent();

function chef(state: MatchState, slot: Slot) {
  const p = getPlayer(state, slot);
  if (p === null) throw new Error(`no player in slot ${slot}`);
  return p.body;
}

function playing(level = LEVEL_KITCHEN): MatchState {
  const s = newMatch({ level });
  startPlaying(s);
  return s;
}

describe("driver", () => {
  it("walks slot 0 from spawn (1,2) to (7,6) in under 300 ticks and stops on the tile centre", () => {
    const s = playing();
    const d = createDriver(s);
    const start = s.tick;
    d.walkTo(0, 7, 6);
    expect(s.tick - start).toBeLessThan(300);
    const b = chef(s, 0);
    expect(Math.sqrt((b.x - 7.5) ** 2 + (b.y - 6.5) ** 2)).toBeLessThan(0.08);
    expect(Math.sqrt(b.vx * b.vx + b.vy * b.vy)).toBeLessThan(0.3);
  });

  it("finds (8,2) as station 12's access tile from spawn (1,2)", () => {
    const s = playing();
    expect(accessTile(s, 0, 12)).toEqual({ x: 8, y: 2 });
    // Ties go to the tile the BFS (+x, +y, −x, −y) reaches first: (7,3) is as far, but found later.
    expect(accessTile(s, 0, 9)).toEqual({ x: 1, y: 2 }); // already standing on it
    expect(accessTile(s, 0, 6)).toEqual({ x: 6, y: 2 });
  });

  it("ends walkToStation(0, 12) with station 12 as the target", () => {
    const s = playing();
    removePlayer(s, 1); // its chef stands on (8,2), the access tile
    const d = createDriver(s);
    d.walkToStation(0, 12);
    const target = buildInteractView(s, 0).target;
    expect(target?.kind === "station" ? target.station.id : null).toBe(12);
    expect(Math.floor(chef(s, 0).x)).toBe(8);
    expect(Math.floor(chef(s, 0).y)).toBe(2);
  });

  it("refuses to step once the match has finished", () => {
    const s = playing();
    const d = createDriver(s);
    s.endsAtTick = s.tick + 3;
    d.idle(3);
    expect(s.phase).toBe("finished");
    expect(d.steps).toBe(3);
    expect(() => d.idle(1)).toThrow("the match has finished");
    expect(d.steps).toBe(3);
  });

  it("names a chef that steers and gets nowhere, long before the time is up", () => {
    const s = playing();
    const at = { ...chef(s, 0) };
    // Something holds the chef where it is.
    const d = createDriver(s, { onTick: () => Object.assign(chef(s, 0), at) });
    expect(() => d.walkTo(0, 7, 6)).toThrow("slot 0 is stuck at");
    expect(d.steps).toBeLessThan(200);
  });

  it("reports blocked for a tile that cannot be reached, and walkTo gives up after maxTicks", () => {
    const s = playing();
    expect(createNavigator(s, 0, 0, 0).next()).toBe("blocked"); // a wall
    const d = createDriver(s);
    expect(() => d.walkTo(0, 0, 0, 5)).toThrow("did not reach (0, 0) within 5 ticks");
    expect(s.tick).toBe(181 + 5);
  });

  it("reports arrived at once on the goal centre at rest", () => {
    const s = playing();
    expect(createNavigator(s, 0, 1, 2).next()).toBe("arrived");
  });

  it("feeds only the listed slots, one input each, and records every event", () => {
    const s = newMatch({ level: LEVEL_OPEN });
    const d = createDriver(s, { checkInvariants: false });
    d.until((st) => st.phase === "playing", 200);
    expect(d.events).toContainEqual({ e: "countdown", n: 0 });
    d.step({ 1: { mx: 1, my: 0 } });
    expect(getPlayer(s, 1)?.input.ackSeq).toBe(1);
    expect(getPlayer(s, 0)?.input.ackSeq).toBe(0);
    expect(() => d.until(() => false, 3)).toThrow("not reached within 3 ticks");
  });

  it("holds Space for n ticks with zero moves", () => {
    const s = playing();
    const d = createDriver(s);
    d.holdPrep(0, 4);
    const p = getPlayer(s, 0);
    expect(p?.input.ackSeq).toBe(4);
    expect(p?.input.lastPrep).toBe(true);
    expect(p?.body).toMatchObject({ vx: 0, vy: 0 });
  });

  it("records every input queueInput refused, with its tick and slot; accepted inputs are not listed", () => {
    const s = newMatch();
    const d = createDriver(s);
    d.step({ 0: { mx: 1 } }); // countdown: queueInput takes nothing yet
    startPlaying(s);
    d.step({ 0: { mx: 1 }, 1: { mx: 1 } });
    expect(d.refused).toEqual([{ tick: 1, slot: 0 }]);
    setPlayerConnected(s, 1, false);
    d.step({ 0: { mx: 1 }, 1: { mx: 1 } });
    removePlayer(s, 0);
    d.step({ 0: { mx: 1 } });
    expect(d.refused).toEqual([
      { tick: 1, slot: 0 },
      { tick: 183, slot: 1 },
      { tick: 184, slot: 0 },
    ]);
    expect(getPlayer(s, 0)?.input.ackSeq).toBe(2);
  });

  it("throws on the first invariant violation, naming the tick", () => {
    const s = playing();
    const d = createDriver(s);
    const plates = s.level.stations[6];
    if (plates === undefined) throw new Error("no station 7");
    plates.clean += 1; // a plate out of nowhere
    expect(() => d.idle(1)).toThrow(`invariants broken after tick ${181 + 1}`);
  });
});
