import { Box3, Mesh, Object3D, Vector3, type BufferGeometry } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { CHEF_JOINTS } from "../chefs/parts";
import { createRendererKit, type RendererKit } from "../kit";
import { createChef, type ChefDriveInput, type ChefRig } from "./chef-rig";
import { GESTURE_DURATIONS, POSES } from "./poses";

/**
 * Every pose states its intent in words and checks it in world space (hands, feet, head, tools), not only the
 * numbers. The chef faces +z (forward), +y is up, +x is the chef's left.
 */

const DT = 1 / 200;

const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit();
  kits.push(k);
  return k;
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const STILL: ChefDriveInput = {
  speed: 0,
  dashing: false,
  activity: "none",
  carrying: false,
  connected: true,
};
const input = (patch: Partial<ChefDriveInput>): ChefDriveInput => ({ ...STILL, ...patch });

function run(
  rig: ChefRig,
  seconds: number,
  given: ChefDriveInput,
  each?: () => void,
  dt = DT,
): void {
  const frames = Math.round(seconds / dt);
  for (let i = 0; i < frames; i += 1) {
    rig.update(dt, given);
    each?.();
  }
}

const bone = (rig: ChefRig, name: string): Object3D => {
  const found = rig.root.getObjectByName(`bone:${name}`);
  if (!found) throw new Error(`no bone ${name}`);
  return found;
};
const world = (o: Object3D, local: Vector3 = new Vector3()): Vector3 => {
  o.updateWorldMatrix(true, false);
  return o.localToWorld(local.clone());
};
const hand = (rig: ChefRig, side: "L" | "R"): Vector3 => world(bone(rig, `hand${side}`));
const shoulder = (rig: ChefRig, side: "L" | "R"): Vector3 => world(bone(rig, `arm${side}`));
const hip = (rig: ChefRig, side: "L" | "R"): Vector3 => world(bone(rig, `leg${side}`));
/** The middle of the sole, in leg space. */
const foot = (rig: ChefRig, side: "L" | "R"): Vector3 =>
  world(bone(rig, `leg${side}`), new Vector3(0, -CHEF_JOINTS.hip.y + 0.035, 0.02));
/** The centre of the head sphere. */
const headCentre = (rig: ChefRig): Vector3 =>
  world(bone(rig, "head"), new Vector3(0, 0.86 - CHEF_JOINTS.neck, 0));
/** Where the face looks: the head's forward axis in world space. */
const gaze = (rig: ChefRig): Vector3 => {
  const head = bone(rig, "head");
  head.updateWorldMatrix(true, false);
  return new Vector3(0, 0, 1).transformDirection(head.matrixWorld);
};

function vertices(object: Object3D, visibleOnly = true): Vector3[] {
  object.updateWorldMatrix(true, true);
  const out: Vector3[] = [];
  object.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    let shown = true;
    for (let p: Object3D | null = o; p; p = p.parent) shown &&= p.visible;
    if (visibleOnly && !shown) return;
    const pos = (o.geometry as BufferGeometry).getAttribute("position");
    for (let i = 0; i < pos.count; i += 1) {
      out.push(new Vector3().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
    }
  });
  return out;
}

const lowest = (object: Object3D): number => Math.min(...vertices(object).map((v) => v.y));
const legsLowest = (rig: ChefRig): number =>
  Math.min(lowest(bone(rig, "legL")), lowest(bone(rig, "legR")));
const bodyLowest = (rig: ChefRig): number =>
  Math.min(
    ...vertices(rig.root)
      .filter((v) => Number.isFinite(v.y))
      .map((v) => v.y),
  );

/** A tool's tip (its farthest vertex from the hand) and the mean of its far 40% (the blade, bowl or head). */
function toolEnd(rig: ChefRig, name: string): { tip: Vector3; far: Vector3; hand: Vector3 } {
  const mesh = rig.root.getObjectByName(`chef-tool-${name}`);
  if (!mesh) throw new Error(`no tool ${name}`);
  const h = hand(rig, "R");
  const vs = vertices(mesh, false);
  const dist = vs.map((v) => v.distanceTo(h));
  const max = Math.max(...dist);
  const farPart = vs.filter((_, i) => (dist[i] ?? 0) > 0.6 * max);
  return {
    tip: vs[dist.indexOf(max)] as Vector3,
    far: farPart.reduce((sum, v) => sum.add(v), new Vector3()).divideScalar(farPart.length),
    hand: h,
  };
}

const rest = (() => {
  const rig = createChef(createRendererKit(), "tomato");
  return { head: headCentre(rig) };
})();

describe("chef poses, checked in world space", () => {
  it("idle: hands hang at the sides, feet stand under the hips, flat on the floor", () => {
    const rig = createChef(kit(), "tomato");
    run(rig, 1, STILL);
    for (const side of ["L", "R"] as const) {
      expect(shoulder(rig, side).y - hand(rig, side).y, side).toBeGreaterThan(0.18);
      expect(Math.abs(hand(rig, side).z), side).toBeLessThan(0.08);
      expect(Math.abs(foot(rig, side).z - hip(rig, side).z), side).toBeLessThan(0.05);
    }
    expect(Math.abs(legsLowest(rig))).toBeLessThan(0.005);
  });

  it("walk: at the left footstep the left foot is ahead of its hip, the right behind, arms counter-swinging, a slight lean", () => {
    const rig = createChef(kit(), "basil");
    run(rig, 1, input({ speed: 2 }));
    let checked = 0;
    let lowestFoot = Infinity;
    let highestFoot = -Infinity;
    run(rig, 1, input({ speed: 2 }), () => {
      const low = legsLowest(rig);
      lowestFoot = Math.min(lowestFoot, low);
      highestFoot = Math.max(highestFoot, low);
    });
    for (let i = 0; i < 400 && checked < 2; i += 1) {
      const events = rig.update(DT, input({ speed: 2 }));
      if (!events.some((e) => e.type === "footstep" && e.foot === "L")) continue;
      checked += 1;
      expect(foot(rig, "L").z - hip(rig, "L").z).toBeGreaterThan(0.06);
      expect(foot(rig, "R").z - hip(rig, "R").z).toBeLessThan(-0.06);
      expect(hand(rig, "L").z).toBeLessThan(shoulder(rig, "L").z - 0.04);
      expect(hand(rig, "R").z).toBeGreaterThan(shoulder(rig, "R").z + 0.04);
      expect(headCentre(rig).z).toBeGreaterThan(rest.head.z + 0.01);
    }
    expect(checked).toBe(2);
    // The feet stay planted: the lowest sole touches the floor through the whole cycle, never sinks.
    expect(lowestFoot).toBeGreaterThan(-0.01);
    expect(highestFoot).toBeLessThan(0.015);
  });

  it("run: a longer stride and a stronger lean than the walk, feet still planted", () => {
    const measure = (
      speed: number,
    ): { spread: number; lean: number; low: number; high: number } => {
      const rig = createChef(kit(), "taro");
      run(rig, 1, input({ speed }));
      let spread = 0;
      let lean = 0;
      let low = Infinity;
      let high = -Infinity;
      run(rig, 1, input({ speed }), () => {
        spread = Math.max(spread, Math.abs(foot(rig, "L").z - foot(rig, "R").z));
        lean = Math.max(lean, headCentre(rig).z - rest.head.z);
        const l = legsLowest(rig);
        low = Math.min(low, l);
        high = Math.max(high, l);
      });
      return { spread, lean, low, high };
    };
    const walk = measure(2);
    const fast = measure(4.2);
    expect(fast.spread).toBeGreaterThan(walk.spread * 1.3);
    expect(fast.lean).toBeGreaterThan(walk.lean + 0.03);
    expect(fast.low).toBeGreaterThan(-0.01);
    expect(fast.high).toBeLessThan(0.015);
  });

  it("dash: both feet tucked behind the hips, arms swept back, the body leaning hard and stretched forward", () => {
    const rig = createChef(kit(), "peach");
    run(rig, 0.15, input({ speed: 11, dashing: true }));
    for (const side of ["L", "R"] as const) {
      expect(foot(rig, side).z, side).toBeLessThan(hip(rig, side).z - 0.06);
      expect(hand(rig, side).z, side).toBeLessThan(shoulder(rig, side).z - 0.1);
    }
    expect(headCentre(rig).z).toBeGreaterThan(rest.head.z + 0.1);
    expect(bone(rig, "body").scale.z).toBeGreaterThan(1.15);
    expect(legsLowest(rig)).toBeGreaterThan(-0.01);
    expect(legsLowest(rig)).toBeLessThan(0.02);
  });

  it("carry: both hands forward and turned in, meeting the near rim of a pot, a plate or a bowl", async () => {
    const k = kit();
    for (const key of ["cookware:pot", "container:plate", "container:bowl"] as const) {
      const rig = createChef(k, "tomato");
      const item = await k.registry.create(key);
      rig.attach(item);
      run(rig, 0.6, input({ carrying: true }));
      rig.root.updateMatrixWorld(true);
      const box = new Box3().setFromObject(item, true);
      for (const side of ["L", "R"] as const) {
        const h = hand(rig, side);
        expect(h.z, `${key} ${side}`).toBeGreaterThan(0.2);
        expect(h.z, `${key} ${side}`).toBeLessThan(0.29);
        expect(Math.abs(h.y - CHEF_JOINTS.carry[1]), `${key} ${side}`).toBeLessThan(0.07);
        // Turned in from the hanging arm's splay (the hand hangs at |x| 0.26).
        expect(Math.abs(h.x), `${key} ${side}`).toBeLessThan(0.23);
        // The fist (radius 0.07) is at the item's box at its near side, within 2 cm of touching.
        expect(box.distanceToPoint(h), `${key} ${side}`).toBeLessThan(0.09);
        expect(h.z, `${key} ${side}`).toBeLessThan(box.min.z + 0.1);
      }
    }
  });

  it("carry: a small item (the extinguisher) sits back between the hands, not floating out in front", async () => {
    const k = kit();
    const rig = createChef(k, "tomato");
    const item = await k.registry.create("item:extinguisher");
    rig.attach(item);
    run(rig, 0.6, input({ carrying: true }));
    rig.root.updateMatrixWorld(true);
    const box = new Box3().setFromObject(item, true);
    for (const side of ["L", "R"] as const) {
      expect(box.min.z, side).toBeLessThan(hand(rig, side).z + 0.09);
      expect(box.min.z, side).toBeGreaterThan(0.2);
    }
  });

  it("chop: the knife is raised high, then its tip comes down below the hand, at board height, in front", () => {
    const rig = createChef(kit(), "mango");
    run(rig, 0.6, input({ activity: "chop" }));
    let high = -Infinity;
    let hits = 0;
    for (let i = 0; i < 200; i += 1) {
      const events = rig.update(DT, input({ activity: "chop" }));
      high = Math.max(high, hand(rig, "R").y - shoulder(rig, "R").y);
      if (!events.some((e) => e.type === "chopHit")) continue;
      hits += 1;
      const knife = toolEnd(rig, "knife");
      expect(knife.tip.y).toBeLessThan(knife.hand.y);
      expect(knife.far.y).toBeLessThan(knife.hand.y);
      // The board's top is at 0.66, the counter's front edge 0.35 ahead of a chef pressed against it.
      expect(knife.tip.y).toBeGreaterThan(0.55);
      expect(knife.tip.y).toBeLessThan(0.72);
      expect(knife.tip.z).toBeGreaterThan(0.35);
      // The left hand steadies the food on the board.
      expect(hand(rig, "L").z).toBeGreaterThan(0.15);
      expect(hand(rig, "L").y).toBeGreaterThan(0.55);
    }
    expect(hits).toBeGreaterThanOrEqual(3);
    expect(high).toBeGreaterThan(0.15);
  });

  it("cook: the ladle's bowl stays below the hand and in front of it all through the stir", () => {
    const rig = createChef(kit(), "blueberry");
    run(rig, 0.6, input({ activity: "cook" }));
    const xs: number[] = [];
    run(rig, 0.5, input({ activity: "cook" }), () => {
      const ladle = toolEnd(rig, "ladle");
      expect(ladle.far.y).toBeLessThan(ladle.hand.y - 0.05);
      expect(ladle.far.z).toBeGreaterThan(ladle.hand.z);
      xs.push(ladle.far.x);
    });
    // The stir is a circle: the bowl moves sideways too.
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.05);
  });

  it("wash: both hands forward over the basin, the brush head below the hand, leaning in", () => {
    const rig = createChef(kit(), "taro");
    run(rig, 0.6, input({ activity: "wash" }));
    run(rig, 0.4, input({ activity: "wash" }), () => {
      const brush = toolEnd(rig, "brush");
      expect(brush.far.y).toBeLessThan(brush.hand.y - 0.05);
      expect(brush.far.z).toBeGreaterThan(0.3);
      for (const side of ["L", "R"] as const) expect(hand(rig, side).z).toBeGreaterThan(0.15);
    });
    expect(headCentre(rig).z).toBeGreaterThan(rest.head.z + 0.02);
  });

  it("spray: both hands held out in front at chest height, the body leaning back against the recoil", () => {
    const rig = createChef(kit(), "basil");
    run(rig, 0.6, input({ activity: "spray", carrying: true }));
    for (const side of ["L", "R"] as const) {
      expect(hand(rig, side).z).toBeGreaterThan(0.17);
      expect(hand(rig, side).y).toBeGreaterThan(0.45);
      expect(hand(rig, side).y).toBeLessThan(0.62);
    }
    expect(headCentre(rig).z).toBeLessThan(rest.head.z - 0.01);
  });

  it("throw: the right hand winds back behind the shoulder, then flings out in front and above it, the chest turning with it", () => {
    const rig = createChef(kit(), "tomato");
    run(rig, 0.5, input({ carrying: true }));
    rig.play("throw");
    run(rig, 0.12, input({ carrying: true }));
    expect(hand(rig, "R").z).toBeLessThan(shoulder(rig, "R").z - 0.1);
    // The chest twists the throwing shoulder back, then through to the front.
    expect(shoulder(rig, "R").z).toBeLessThan(shoulder(rig, "L").z - 0.1);
    run(rig, 0.08, input({ carrying: false }));
    expect(hand(rig, "R").z).toBeGreaterThan(shoulder(rig, "R").z + 0.1);
    expect(shoulder(rig, "R").z).toBeGreaterThan(shoulder(rig, "L").z + 0.05);
    expect(hand(rig, "R").y).toBeGreaterThan(shoulder(rig, "R").y);
  });

  it("serve: both hands pushed straight ahead at shoulder height, with a hop off the floor", () => {
    const rig = createChef(kit(), "peach");
    run(rig, 0.5, input({ carrying: true }));
    rig.play("serve");
    run(rig, 0.12, input({ carrying: true }));
    expect(legsLowest(rig)).toBeGreaterThan(0.03);
    run(rig, 0.08, input({ carrying: false }));
    for (const side of ["L", "R"] as const) {
      expect(Math.abs(hand(rig, side).y - shoulder(rig, side).y), side).toBeLessThan(0.05);
      expect(hand(rig, side).z - shoulder(rig, side).z, side).toBeGreaterThan(0.18);
    }
    expect(headCentre(rig).z).toBeGreaterThan(rest.head.z + 0.02);
  });

  it("pickUp: lean in and reach low in front, then end in the carry pose", () => {
    const rig = createChef(kit(), "mango");
    run(rig, 0.5, STILL);
    rig.play("pickUp");
    run(rig, 0.1, STILL);
    expect(headCentre(rig).z).toBeGreaterThan(rest.head.z + 0.1);
    expect(gaze(rig).y).toBeLessThan(-0.25);
    for (const side of ["L", "R"] as const) {
      expect(hand(rig, side).z, side).toBeGreaterThan(0.1);
      expect(hand(rig, side).y, side).toBeLessThan(0.5);
    }
    run(rig, GESTURE_DURATIONS.pickUp, input({ carrying: true }));
    expect(rig.gesture).toBeNull();
    for (const side of ["L", "R"] as const) {
      expect(hand(rig, side).z, side).toBeGreaterThan(0.2);
      expect(Math.abs(hand(rig, side).y - CHEF_JOINTS.carry[1]), side).toBeLessThan(0.07);
    }
  });

  it("putDown: from the carry pose, lean in and reach down in front, then let the arms fall", () => {
    const rig = createChef(kit(), "mango");
    run(rig, 0.5, input({ carrying: true }));
    rig.play("putDown");
    run(rig, 0.12, STILL);
    expect(headCentre(rig).z).toBeGreaterThan(rest.head.z + 0.1);
    for (const side of ["L", "R"] as const) {
      expect(hand(rig, side).z, side).toBeGreaterThan(0.1);
      expect(hand(rig, side).y, side).toBeLessThan(0.5);
    }
    run(rig, 0.5, STILL);
    for (const side of ["L", "R"] as const) {
      expect(shoulder(rig, side).y - hand(rig, side).y, side).toBeGreaterThan(0.18);
    }
  });

  it("catch: the arms snap up to hold while the body recoils back", () => {
    const rig = createChef(kit(), "taro");
    run(rig, 0.5, STILL);
    rig.play("catch");
    run(rig, 0.07, input({ carrying: true }));
    expect(headCentre(rig).z).toBeLessThan(rest.head.z - 0.02);
    for (const side of ["L", "R"] as const) {
      expect(hand(rig, side).z - shoulder(rig, side).z, side).toBeGreaterThan(0.17);
    }
  });

  it("disconnected: standing idle with the head hung down", () => {
    const rig = createChef(kit(), "basil");
    run(rig, 0.6, input({ connected: false, speed: 4 }));
    expect(gaze(rig).y).toBeLessThan(-0.3);
    expect(Math.abs(legsLowest(rig))).toBeLessThan(0.005);
  });

  it("never sinks below the floor, and shows a tool only up at the work, in any pose", () => {
    const rig = createChef(kit(), "tomato");
    const inputs: ChefDriveInput[] = [
      STILL,
      input({ speed: 2 }),
      input({ speed: 4.2, carrying: true }),
      input({ speed: 11, dashing: true }),
      input({ activity: "chop" }),
      input({ activity: "cook" }),
      input({ activity: "wash" }),
      input({ activity: "spray", carrying: true }),
      input({ activity: "chop", speed: 3 }),
      input({ connected: false }),
    ];
    let frame = 0;
    for (const a of inputs) {
      for (const b of inputs) {
        run(rig, 0.3, a, undefined, 1 / 60);
        if (frame % 3 === 0) rig.play(frame % 2 === 0 ? "serve" : "throw");
        frame += 1;
        run(
          rig,
          0.25,
          b,
          () => {
            expect(bodyLowest(rig)).toBeGreaterThan(-0.012);
            for (const name of ["knife", "ladle", "brush"]) {
              const mesh = rig.root.getObjectByName(`chef-tool-${name}`) as Object3D;
              if (mesh.visible) expect(lowest(mesh), name).toBeGreaterThan(0.3);
            }
          },
          1 / 60,
        );
      }
    }
    expect(POSES.carry.arm).toBe(-90);
  });
});
