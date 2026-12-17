// The predicted tick and the environment steps keep advancing when the ring of unacknowledged
// inputs is full (about 4 s without an ack): every input is still sent, and the server still
// processes it at its own tick, so the plank must follow that tick, not the ring's size.
import { getLevel } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { describe, expect, it } from "vitest";
import type { EnvSnap } from "../net/protocol";
import { createPredictionWorld, type ChefBody } from "./coreAdapter";
import type { InputFrame } from "./inputSampler";
import { Predictor, RECONCILE_EPS } from "./prediction";
import { quantiseOwnSnap } from "./testing/fakeServer";

// floating-restaurant: the plank (tile 8,5) is extended for ticks 181-780, retracted 781-1260.
const PLANK: EnvSnap = { id: "gangplank", phase: 0, since: 181 };
const START_TICK = 700;
const STOP: InputFrame = { mx: 0, my: 0, dash: false, interact: false, throw: false, prep: false };
const ON_PLANK: ChefBody = {
  x: 8.5,
  y: 5.5,
  vx: 0,
  vy: 0,
  facing: 64,
  dashTicks: 0,
  dashCooldownTicks: 0,
};

function make(capacity: number): Predictor {
  const world = createPredictionWorld(loadLevel(getLevel("floating-restaurant"), 2));
  const p = new Predictor({
    world,
    initial: ON_PLANK,
    firstSeq: 1,
    snapshotTick: START_TICK,
    capacity,
  });
  p.setEnv([PLANK]);
  return p;
}

const onPlank = (p: Predictor): boolean => Math.floor(p.current.x) === 8;

describe("Predictor with a full input ring", () => {
  it("keeps advancing its tick and its environment steps, so a retract pushes the body off", () => {
    const p = make(4);
    for (let i = 0; i < 60; i++) p.step(STOP); // tick 760, plank still extended
    expect(onPlank(p)).toBe(true);
    for (let i = 0; i < 40; i++) p.step(STOP); // past the retract at 781, ring long full
    expect(p.pendingCount()).toBe(4);
    expect(p.predictedTick()).toBe(START_TICK + 100);
    expect(onPlank(p)).toBe(false);
  });

  it("never lets the ring exceed its size and sends every input once, with consecutive seqs", () => {
    const p = make(4);
    const seqs: number[] = [];
    for (let i = 0; i < 100; i++) {
      seqs.push(p.step(STOP).seq);
      expect(p.pendingCount()).toBeLessThanOrEqual(4);
    }
    expect(seqs).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
  });

  it("reconciles the next snapshot without a snap when the server agrees", () => {
    const p = make(4);
    const reference = make(1000); // the server: the same inputs at the same ticks, nothing lost
    const bodies: ChefBody[] = [];
    for (let i = 0; i < 120; i++) {
      p.step(STOP);
      reference.step(STOP);
      bodies.push({ ...reference.current });
    }
    expect(onPlank(p)).toBe(false);
    // An ack at 110: inside the kept ring (seq 117-120 are kept; 110 is below), so it waits.
    const early = p.reconcile(quantiseOwnSnap(0, bodies[109]!), 110, 0, START_TICK + 110);
    expect(early.kind).toBe("waiting");
    const r = p.reconcile(quantiseOwnSnap(0, bodies[117]!), 118, 0, START_TICK + 118);
    expect(r.replayed).toBe(2);
    expect(r.kind).toBe("none");
    expect(r.error).toBeLessThanOrEqual(RECONCILE_EPS);
    expect(p.predictedTick()).toBe(START_TICK + 120);
    expect(p.pendingCount()).toBe(2);
  });
});
