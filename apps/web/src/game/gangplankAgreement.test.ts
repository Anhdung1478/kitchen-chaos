// The predicted chef against the REAL server (game-core createMatch / tickMatch through the
// match harness) across the Floating Restaurant's gangplank toggles: the plank is extended for
// ticks 181-780, retracts at tick 781 and extends again at 1261. The client is fed the env the
// server would send and the snapshot tick, as the match runtime does.
import { TUNING } from "@kc/game-content";
import { describe, expect, it } from "vitest";
import { bodyFromOwnSnap } from "./coreAdapter";
import type { InputFrame } from "./inputSampler";
import { RECONCILE_EPS } from "./prediction";
import { quantiseOwnSnap } from "./testing/fakeServer";
import { fixedLink, runScenario } from "./testing/matchHarness";

const RETRACT = 781;
const EXTEND = 1261;

function frame(mx: -1 | 0 | 1): InputFrame {
  return { mx, my: 0, dash: false, interact: false, throw: false, prep: false };
}

interface Case {
  name: string;
  startAt: { x: number; y: number };
  /** The server tick at which the input is processed -> its move. */
  move: (processedAt: number) => -1 | 0 | 1;
  /** What must hold on the server before the toggle, so the case is the one it claims to be. */
  precondition: (before: { x: number; y: number; vx: number }) => boolean;
  toggle: number;
}

const CASES: Case[] = [
  {
    name: "walking west onto the plank, still moving at the retract",
    startAt: { x: 9.5, y: 5.5 },
    move: (p) => (p >= 770 ? -1 : 0),
    precondition: (b) => Math.floor(b.x) === 8 && b.vx < -0.5,
    toggle: RETRACT,
  },
  {
    name: "moving west from x 7.9 across the retract (the drift case)",
    startAt: { x: 7.9, y: 5.5 },
    move: (p) => (p >= 777 ? -1 : 0),
    // the chef overlaps the plank tile (8,5) at the flip, so the settle has work to do
    precondition: (b) => Math.floor(b.x) === 7 && b.x > 8 - TUNING.chefRadius && b.vx < -0.5,
    toggle: RETRACT,
  },
  {
    name: "pressing east from (7,5) into the retracted plank through the extend",
    startAt: { x: 7.5, y: 5.5 },
    move: (p) => (p >= 800 ? 1 : 0),
    precondition: (b) => Math.floor(b.x) === 7,
    toggle: EXTEND,
  },
];

describe("prediction agrees with the real server across the gangplank toggles", () => {
  for (const c of CASES) {
    for (const latency of [0, 4, 9]) {
      it(`${c.name} (latency ${latency})`, () => {
        const up = Math.max(1, latency);
        const r = runScenario({
          levelId: "floating-restaurant",
          startAt: c.startAt,
          link: fixedLink(latency, latency),
          durationSeconds: 30,
          remote: () => ({ mx: 0, my: 0 }),
          script: (_i, t) => frame(c.move(t + up)),
        });
        const before = r.serverBodies.get(c.toggle - 1)!;
        expect(c.precondition(before)).toBe(true);
        expect(r.reconciles.map((x) => x.result.kind).filter((k) => k !== "none")).toEqual([]);
        const settled = bodyFromOwnSnap(quantiseOwnSnap(0, r.serverBody));
        const cur = r.predictor.current;
        expect(Math.hypot(cur.x - settled.x, cur.y - settled.y)).toBeLessThanOrEqual(RECONCILE_EPS);
      });
    }
  }
});
