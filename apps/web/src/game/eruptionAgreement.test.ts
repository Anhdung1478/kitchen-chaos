// The predicted chef against the REAL server under falling embers and beside burning floor tiles
// (milestone-12.md B5), on game-core's volcano that never erupts by itself: the tests let the embers
// fall where they need them. Row 2 is free floor from x 1 to 9; the extinguisher stands at (5, 3).
import { TUNING } from "@kc/game-content";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { InputFrame } from "./inputSampler";
import { RECONCILE_EPS } from "./prediction";
import { eruptionOf, LEVEL_QUIET_VOLCANO } from "./testing/levels";
import { DELAYS, LiveScene, largestError, shown, type LiveOptions } from "./testing/liveScene";

/** From the start of an eruption to the landing of its first ember. */
const FALL_TICKS = 90;

let scene: LiveScene;
afterEach(() => scene.dispose());

function start(opts: Omit<LiveOptions, "level">): LiveScene {
  scene = new LiveScene({ level: LEVEL_QUIET_VOLCANO, ...opts });
  return scene;
}

/** An eruption begins now: the first ember lands on `tiles[0]` in 90 ticks, each later one 24 ticks on. */
function erupt(s: LiveScene, ...tiles: [number, number][]): number {
  const env = eruptionOf(s.state);
  env.phase = 2;
  env.sinceTick = s.state.tick;
  env.embers = tiles.map(([x, y], i) => ({
    x,
    y,
    landTick: s.state.tick + FALL_TICKS + 24 * i,
  }));
  return env.embers[0]!.landTick;
}

function expectAgreement(s: LiveScene): void {
  expect(largestError(s.corrections)).toBeLessThanOrEqual(RECONCILE_EPS);
  expect(shown(s.corrections)).toEqual([]);
  const server = s.server.get(s.state.tick)!;
  const me = s.runtime.predictor!.current;
  expect(Math.hypot(me.x - server.x, me.y - server.y)).toBeLessThanOrEqual(RECONCILE_EPS);
}

const LANDINGS: {
  name: string;
  at: { x: number; y: number };
  drive: (tick: number) => Partial<InputFrame>;
}[] = [
  { name: "standing on the tile", at: { x: 7.7, y: 2.5 }, drive: () => ({}) },
  {
    name: "walking over the tile",
    at: { x: 5.5, y: 2.5 },
    drive: (t) => (t >= 361 ? { mx: 1 } : {}),
  },
  {
    name: "dashing over the tile",
    at: { x: 5.5, y: 2.5 },
    drive: (t) => (t >= 376 ? { mx: 1, dash: true } : {}),
  },
];

describe("prediction agrees with the real server when an ember lands on the own chef", () => {
  for (const c of LANDINGS) {
    for (const delay of DELAYS) {
      it(`${c.name} (delay ${delay})`, () => {
        const s = start({ delay, at: { 0: c.at }, drive: c.drive });
        s.until(300);
        const lands = erupt(s, [7, 2]);
        s.until(lands + 60);
        expect(Math.floor(s.server.get(lands - 1)!.x)).toBe(7);
        expect(Math.floor(s.server.get(lands)!.x)).not.toBe(7);
        expectAgreement(s);
        expect([...s.runtime.view.floorFires.keys()]).toEqual(["7,2"]);
      });
    }
  }
});

describe("a floor fire that is put out", () => {
  // The chef takes the extinguisher at tick 280, goes to the fire, puts it out and walks over the tile.
  const drive = (t: number): Partial<InputFrame> => {
    if (t === 280) return { interact: true };
    if (t >= 420 && t < 450) return { mx: 1 };
    if (t >= 450 && t < 560) return { prep: true };
    if (t >= 620 && t < 660) return { mx: 1 };
    return {};
  };

  for (const delay of DELAYS) {
    it(`frees the tile (delay ${delay})`, () => {
      const s = start({ delay, at: { 0: { x: 5.5, y: 2.5 } }, drive });
      s.until(300);
      const lands = erupt(s, [7, 2]);
      expect(lands).toBe(390);
      const burning = () => s.runtime.view.floorFires.get("7,2");

      s.until(449);
      expect(Math.floor(s.server.get(449)!.x)).toBe(6); // the fire stopped the chef
      expect(burning()).toEqual({ x: 7, y: 2, progress: 0 });
      s.until(510);
      expect(burning()!.progress).toBeGreaterThan(30);
      s.until(615);
      expect(eruptionOf(s.state).fires).toEqual([]);
      expect(s.runtime.view.floorFires.size).toBe(0);
      s.until(720);
      expect(Math.floor(s.server.get(720)!.x)).toBeGreaterThan(7); // over the tile
      expectAgreement(s);
    });
  }
});

describe("a floor fire that goes out under a chef who presses against it", () => {
  // A known limitation (docs/network-protocol.md): the snapshot does not say when a fire will end.
  // The server lets the chef go at once, the client learns of it with the next snapshot.
  const STEP = TUNING.walkSpeed / 60;

  for (const delay of [0, 3, 6, 15]) {
    for (const phase of [0, 1, 2]) {
      it(`gives one correction of a round trip of walking (delay ${delay}, ${phase} ticks before a snapshot)`, () => {
        const s = start({
          delay,
          at: { 0: { x: 5.5, y: 2.5 } },
          drive: (t) => (t >= 420 ? { mx: 1 } : {}),
        });
        s.until(300);
        erupt(s, [7, 2]);
        s.until(500);
        expect(Math.floor(s.server.get(500)!.x)).toBe(6); // the fire holds the chef
        expect(shown(s.corrections)).toEqual([]);
        const out = 600 - phase;
        const [fire] = eruptionOf(s.state).fires;
        fire!.sinceTick = out - TUNING.floorFireSeconds * 60; // it burns out alone on that tick
        s.until(out - 1);
        expect(eruptionOf(s.state).fires).toHaveLength(1);
        s.tick();
        expect(eruptionOf(s.state).fires).toEqual([]);
        s.until(700);

        expect(shown(s.corrections)).toHaveLength(1);
        const roundTrip = delay + Math.max(1, delay);
        expect(largestError(s.corrections)).toBeLessThanOrEqual((roundTrip + 3) * STEP);
        expect(Math.floor(s.server.get(700)!.x)).toBe(9);
        const server = s.server.get(700)!;
        expect(Math.abs(s.runtime.predictor!.current.x - server.x)).toBeLessThanOrEqual(
          RECONCILE_EPS,
        );
      });
    }
  }
});

describe("a rejoin in the middle of an eruption", () => {
  for (const delay of DELAYS) {
    it(`shows the fires and the embers and still agrees (delay ${delay})`, () => {
      const s = start({
        delay,
        at: { 0: { x: 7.7, y: 2.5 } },
        drive: (t) => (t >= 460 ? { mx: 1 } : {}),
      });
      s.until(300);
      // (3, 2) burns from tick 390 on, the chef's tile from tick 438 on.
      const lands = erupt(s, [3, 2], [4, 6], [7, 2]) + 48;
      s.until(391);
      s.corrections.length = 0;
      s.join();
      s.tick(delay + 1);
      expect(s.runtime.view.floorFires.get("3,2")).toEqual({ x: 3, y: 2, progress: 0 });
      expect(s.runtime.view.env.get("eruption")!.embers).toContainEqual([7, 2, lands]);
      s.until(520);
      expect(Math.floor(s.server.get(lands - 1)!.x)).toBe(7);
      expect(Math.floor(s.server.get(lands)!.x)).toBe(8);
      expect(s.runtime.view.floorFires.size).toBe(3);
      expectAgreement(s);
    });
  }
});

describe("bad extra data in a snapshot", () => {
  it("gives one warning per match and no crash, and the good entries count", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const matches of [1, 2]) {
      const s = start({ delay: 6, at: { 0: { x: 7.7, y: 2.5 } } });
      s.until(300);
      const lands = erupt(s, [7, 2]);
      const env = eruptionOf(s.state);
      env.embers.push({ x: 40, y: 2, landTick: lands + 1000 });
      env.fires.push({ x: 3, y: 99, sinceTick: 300, spreadTicks: 0, sprayTicks: 0 });
      s.until(lands + 60);
      expect(warn).toHaveBeenCalledTimes(matches);
      expect([...s.runtime.view.floorFires.keys()]).toEqual(["7,2"]);
      expect(s.runtime.view.env.get("eruption")!.embers).toBeUndefined();
      expectAgreement(s);
      s.dispose();
    }
  });
});
