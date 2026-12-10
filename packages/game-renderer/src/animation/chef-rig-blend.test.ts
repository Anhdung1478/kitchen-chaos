import type { Object3D } from "three";
import { afterAll, describe, expect, it } from "vitest";
import { createRendererKit } from "../kit";
import { createChef, type ChefDriveInput, type ChefRig } from "./chef-rig";
import type { ChefGesture } from "./poses";

/**
 * No pose pops: across every transition between two states, at 60 fps and at 20 fps, every bone angle changes by at
 * most ANGLE_RATE * dt per frame (and positions and the stretch by their own rates), and halving the frame time
 * shrinks the largest step (a pop would stay the same size whatever the frame rate).
 */

const kit = createRendererKit();
afterAll(() => kit.dispose());

/**
 * Degrees per second, for every bone angle (the facing included): nothing turns faster than the fastest designed
 * motion, the throw's fling (170° in 0.08 s, eased in and out). A blend starts at its jump times its rate (a 180° jump
 * at the gesture rate 20 is 3600°/s for an instant, 3060°/s over a 60 fps frame).
 */
const ANGLE_RATE = 3300;
/** World units per second, for the bob, the planted-feet sink and the hop. */
const POSITION_RATE = 2.2;
/** Stretch (scale) per second. */
const SCALE_RATE = 8;

interface State {
  readonly name: string;
  readonly input: ChefDriveInput;
  readonly gesture?: ChefGesture;
}

const base: ChefDriveInput = {
  speed: 0,
  dashing: false,
  activity: "none",
  carrying: false,
  connected: true,
};
const state = (name: string, patch: Partial<ChefDriveInput>, gesture?: ChefGesture): State => ({
  name,
  input: { ...base, ...patch },
  ...(gesture ? { gesture } : {}),
});

const STATES: readonly State[] = [
  state("idle", {}),
  state("walk", { speed: 2 }),
  state("run", { speed: 4.2 }),
  state("dash", { speed: 11, dashing: true }),
  state("carry-run", { speed: 4.2, carrying: true }),
  state("carry-idle", { carrying: true }),
  state("chop", { activity: "chop" }),
  state("cook", { activity: "cook" }),
  state("wash", { activity: "wash" }),
  state("spray", { activity: "spray", carrying: true }),
  state("disconnected", { connected: false }),
  state("pickUp", { carrying: true }, "pickUp"),
  state("putDown", {}, "putDown"),
  state("throw", {}, "throw"),
  state("serve", { carrying: true }, "serve"),
  state("catch", { carrying: true }, "catch"),
  state("serve-chop", { activity: "chop" }, "serve"),
];

/** Every channel the rig writes: angles (degrees), positions, scales. */
function sample(rig: ChefRig): { angles: number[]; positions: number[]; scales: number[] } {
  const angles: number[] = [];
  const positions: number[] = [];
  const scales: number[] = [];
  const at = (name: string): Object3D => rig.root.getObjectByName(name) as Object3D;
  for (const name of ["legL", "legR", "armL", "armR", "handR", "body", "head"]) {
    const b = at(`bone:${name}`);
    angles.push(b.rotation.x, b.rotation.y, b.rotation.z);
  }
  angles.push(at("yaw").rotation.y);
  const body = at("bone:body");
  positions.push(body.position.y, at("yaw").position.y);
  scales.push(body.scale.x, body.scale.y, body.scale.z);
  return { angles: angles.map((a) => (a * 180) / Math.PI), positions, scales };
}

function angleStep(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d);
}

interface Worst {
  /** Degrees per frame. */
  angle: number;
  position: number;
  scale: number;
  where: string;
}

/** The largest per-frame change of each kind across the switch from `a` to `b`. */
function transition(a: State, b: State, dt: number): Worst {
  const rig = createChef(kit, "tomato");
  const play = (gesture: ChefGesture | undefined): void => {
    if (gesture) rig.play(gesture);
  };
  const step = (given: ChefDriveInput): void => {
    rig.update(dt, given);
  };
  play(a.gesture);
  for (let i = 0; i < Math.round(1 / dt); i += 1) step(a.input);
  // Switch away from a gesture state in the middle of its gesture.
  play(a.gesture);
  if (a.gesture) for (let i = 0; i < Math.round(0.1 / dt); i += 1) step(a.input);
  let prev = sample(rig);
  const worst: Worst = { angle: 0, position: 0, scale: 0, where: "" };
  play(b.gesture);
  rig.setFacing(b.name.length % 2 === 0 ? Math.PI : -Math.PI / 2);
  for (let i = 0; i < Math.round(0.6 / dt); i += 1) {
    step(b.input);
    const next = sample(rig);
    next.angles.forEach((v, j) => {
      const change = angleStep(v, prev.angles[j] ?? v);
      if (change > worst.angle) {
        worst.angle = change;
        worst.where = `channel ${j}, frame ${i}`;
      }
    });
    next.positions.forEach((v, j) => {
      worst.position = Math.max(worst.position, Math.abs(v - (prev.positions[j] ?? v)));
    });
    next.scales.forEach((v, j) => {
      worst.scale = Math.max(worst.scale, Math.abs(v - (prev.scales[j] ?? v)));
    });
    prev = next;
  }
  rig.dispose();
  return worst;
}

describe("blending between states", () => {
  it.each([
    ["60 fps", 1 / 60],
    ["20 fps", 1 / 20],
  ])("keeps every per-frame change under its rate bound at %s", (_, dt) => {
    for (const a of STATES) {
      for (const b of STATES) {
        const worst = transition(a, b, dt);
        const label = `${a.name} → ${b.name} (${worst.where})`;
        expect(worst.angle, label).toBeLessThanOrEqual(ANGLE_RATE * dt);
        expect(worst.position, label).toBeLessThanOrEqual(POSITION_RATE * dt);
        expect(worst.scale, label).toBeLessThanOrEqual(SCALE_RATE * dt);
      }
    }
  });

  it("shrinks the largest step when the frame time shrinks: nothing jumps whatever the frame rate", () => {
    for (const a of STATES) {
      for (const b of STATES) {
        if (a === b) continue;
        const slow = transition(a, b, 1 / 30);
        const fast = transition(a, b, 1 / 120);
        const label = `${a.name} → ${b.name}`;
        // A smooth motion takes a quarter of the step at four times the rate (an eased blend a little more);
        // a pop would take the whole step at any rate.
        expect(fast.angle, label).toBeLessThanOrEqual(0.5 * slow.angle + 0.5);
        expect(fast.position, label).toBeLessThanOrEqual(0.5 * slow.position + 1e-4);
      }
    }
  });
});
