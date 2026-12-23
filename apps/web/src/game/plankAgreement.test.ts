// The predicted chef against the REAL server on the turning planks (milestone-12.md B4), on
// game-core's two balloons: from tick 181 plank A joins them over (4..6, 1); it starts to turn at
// 481, rests in the sky from 529, turns again at 829 and joins once more from 877 to 1176.
import { afterEach, describe, expect, it } from "vitest";
import type { InputFrame } from "./inputSampler";
import { RECONCILE_EPS } from "./prediction";
import { LEVEL_BALLOONS } from "./testing/levels";
import { DELAYS, LiveScene, largestError, shown } from "./testing/liveScene";

const TURN = 481;
const JOINED_AGAIN = 877;

interface Case {
  name: string;
  at: { x: number; y: number };
  drive: (tick: number) => Partial<InputFrame>;
  /** The chef's tile column on the server at a tick, so that the case is the one it claims to be. */
  columns: { [tick: number]: number };
  until: number;
}

const CASES: Case[] = [
  {
    name: "crossing the plank",
    at: { x: 3.5, y: 1.5 },
    drive: (t) => (t >= 300 && t < 372 ? { mx: 1 } : {}),
    columns: { 299: 3, 330: 5, 400: 8 },
    until: 440,
  },
  {
    name: "crossing the plank with dashes",
    at: { x: 3.5, y: 1.5 },
    drive: (t) => (t >= 300 && t < 340 ? { mx: 1, dash: true } : {}),
    columns: { 299: 3, 400: 8 },
    until: 440,
  },
  {
    name: "standing near the west end when it turns",
    at: { x: 4.8, y: 1.5 },
    drive: () => ({}),
    columns: { [TURN - 1]: 4, [TURN]: 3 },
    until: 560,
  },
  {
    name: "standing near the east end when it turns",
    at: { x: 6.2, y: 1.5 },
    drive: () => ({}),
    columns: { [TURN - 1]: 6, [TURN]: 7 },
    until: 560,
  },
  {
    name: "walking east in the middle when it turns",
    at: { x: 3.5, y: 1.5 },
    drive: (t) => (t >= 455 ? { mx: 1 } : {}),
    columns: { [TURN - 1]: 5, [TURN]: 3 },
    until: 560,
  },
  {
    name: "dashing onto the plank as it turns",
    at: { x: 3.5, y: 1.5 },
    drive: (t) => (t >= 477 ? { mx: 1, dash: true } : {}),
    columns: { [TURN - 1]: 4, [TURN]: 3 },
    until: 560,
  },
  {
    name: "pressing towards the gap until the plank is back",
    at: { x: 3.5, y: 1.5 },
    drive: (t) => (t >= 800 && t < 950 ? { mx: 1 } : {}),
    columns: { [JOINED_AGAIN - 1]: 3, [JOINED_AGAIN + 20]: 4, 940: 7 },
    until: 960,
  },
];

let scene: LiveScene;
afterEach(() => scene.dispose());

describe("prediction agrees with the real server on a turning plank", () => {
  for (const c of CASES) {
    for (const delay of DELAYS) {
      it(`${c.name} (delay ${delay})`, () => {
        scene = new LiveScene({ level: LEVEL_BALLOONS, delay, at: { 0: c.at }, drive: c.drive });
        scene.until(c.until);
        for (const [tick, column] of Object.entries(c.columns)) {
          const body = scene.server.get(Number(tick))!;
          expect([tick, Math.floor(body.x), Math.floor(body.y)]).toEqual([tick, column, 1]);
        }
        expect(largestError(scene.corrections)).toBeLessThanOrEqual(RECONCILE_EPS);
        expect(shown(scene.corrections)).toEqual([]);
        const server = scene.server.get(scene.state.tick)!;
        const me = scene.runtime.predictor!.current;
        expect([Math.floor(me.x), Math.floor(me.y)]).toEqual([
          Math.floor(server.x),
          Math.floor(server.y),
        ]);
      });
    }
  }
});
