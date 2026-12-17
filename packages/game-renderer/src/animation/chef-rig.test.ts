import { Box3, Group, Mesh, Object3D, Vector3, type BufferGeometry, type Material } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { CHEF_IDS } from "../keys";
import { createRendererKit, type RendererKit } from "../kit";
import { DIMENSIONS } from "../style/proportions";
import {
  createChef,
  getChefRig,
  RIG_MAX_DT,
  RIG_MAX_SPEED,
  yawFromGridDirection,
  type ChefAnimEvent,
  type ChefDriveInput,
  type ChefRig,
} from "./chef-rig";
import { GESTURE_DURATIONS, POSES } from "./poses";

const DT = 1 / 60;
const DEG = Math.PI / 180;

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

interface Timed {
  readonly t: number;
  readonly event: ChefAnimEvent;
}

/** Drives the rig for `seconds` at a fixed dt, calling `sample` after each update; returns the events with times. */
function drive(
  rig: ChefRig,
  seconds: number,
  drive: ChefDriveInput,
  sample?: (t: number) => void,
  dt = DT,
  start = 0,
): Timed[] {
  const out: Timed[] = [];
  const frames = Math.round(seconds / dt);
  for (let i = 1; i <= frames; i += 1) {
    const t = start + i * dt;
    for (const event of rig.update(dt, drive)) out.push({ t, event });
    sample?.(t);
  }
  return out;
}

const deg = (radians: number): number => radians / DEG;
const bodyBob = (rig: ChefRig): number => {
  const body = rig.root.getObjectByName("bone:body");
  const yaw = rig.root.getObjectByName("yaw");
  if (!body || !yaw) throw new Error("no body");
  // The bob as seen from the floor: the body's height plus the whole chef's sink for planted feet.
  return body.position.y + yaw.position.y - 0.22;
};
const bone = (rig: ChefRig, name: string): Object3D => {
  const found = rig.root.getObjectByName(`bone:${name}`);
  if (!found) throw new Error(`no bone ${name}`);
  return found;
};
const tool = (rig: ChefRig, name: string): Object3D => {
  const found = rig.root.getObjectByName(`chef-tool-${name}`);
  if (!found) throw new Error(`no tool ${name}`);
  return found;
};

/** Every transform the rig may write, as numbers. */
function transforms(rig: ChefRig): number[] {
  const values: number[] = [];
  rig.root.traverse((o) => {
    values.push(...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray());
    values.push(o.visible ? 1 : 0);
  });
  return values;
}

describe("createChef: locomotion", () => {
  it("idles in place for 2 s: root still, legs within ±1°, body bob 0.02 ± 0.005", () => {
    const rig = createChef(kit(), "tomato");
    const root = rig.root.position.clone();
    let minY = Infinity;
    let maxY = -Infinity;
    let leg = 0;
    drive(rig, 2, STILL, () => {
      const y = bodyBob(rig);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      leg = Math.max(leg, Math.abs(deg(bone(rig, "legL").rotation.x)));
      leg = Math.max(leg, Math.abs(deg(bone(rig, "legR").rotation.x)));
    });
    expect(rig.locomotion).toBe("idle");
    expect(rig.root.position.equals(root)).toBe(true);
    expect(leg).toBeLessThanOrEqual(1);
    expect(Math.abs((maxY - minY) / 2 - 0.02)).toBeLessThanOrEqual(0.005);
  });

  it("runs at 4.2: leg peak 40 ± 4°, footsteps alternating L/R at about 7.6 per second", () => {
    const rig = createChef(kit(), "taro");
    let peak = 0;
    const events = drive(rig, 2, input({ speed: 4.2 }), (t) => {
      if (t > 0.5) peak = Math.max(peak, Math.abs(deg(bone(rig, "legL").rotation.x)));
    });
    expect(rig.locomotion).toBe("run");
    expect(Math.abs(peak - 40)).toBeLessThanOrEqual(4);
    const steps = events.filter((e) => e.event.type === "footstep").map((e) => e.event);
    expect(Math.abs(steps.length / 2 - (4.2 / 1.1) * 2)).toBeLessThanOrEqual(1);
    steps.forEach((step, i) => {
      expect(step).toEqual({ type: "footstep", foot: i % 2 === 0 ? "L" : "R" });
    });
  });

  it("walks at 2.0 with a leg peak of 28 ± 4°", () => {
    const rig = createChef(kit(), "basil");
    let peak = 0;
    drive(rig, 2, input({ speed: 2 }), (t) => {
      if (t > 0.5) peak = Math.max(peak, Math.abs(deg(bone(rig, "legR").rotation.x)));
    });
    expect(rig.locomotion).toBe("walk");
    expect(Math.abs(peak - 28)).toBeLessThanOrEqual(4);
  });

  it("chooses the gait from the speed and the dash flag", () => {
    const rig = createChef(kit(), "basil");
    const cases: [ChefDriveInput, string][] = [
      [input({ speed: 0.1 }), "idle"],
      [input({ speed: 0.2 }), "walk"],
      [input({ speed: 2.59 }), "walk"],
      [input({ speed: 2.6 }), "run"],
      [input({ speed: 0, dashing: true }), "dash"],
      [input({ speed: 11, dashing: true }), "dash"],
    ];
    for (const [given, expected] of cases) {
      rig.update(DT, given);
      expect(rig.locomotion, JSON.stringify(given)).toBe(expected);
    }
  });

  it("drives the stride by distance: doubling the speed doubles the footsteps over the same time", () => {
    const count = (speed: number): number =>
      drive(createChef(kit(), "mango"), 4, input({ speed })).filter(
        (e) => e.event.type === "footstep",
      ).length;
    const slow = count(1);
    const fast = count(2);
    expect(slow).toBeGreaterThan(8);
    expect(Math.abs(fast - 2 * slow)).toBeLessThanOrEqual(1);
    // And the same distance covered at two speeds lands on the same number of steps.
    expect(
      Math.abs(
        count(1.2) -
          drive(createChef(kit(), "mango"), 2, input({ speed: 2.4 })).filter(
            (e) => e.event.type === "footstep",
          ).length,
      ),
    ).toBeLessThanOrEqual(1);
  });

  it("stretches the body while dashing and recovers within 0.3 s of the dash ending", () => {
    const rig = createChef(kit(), "peach");
    const body = bone(rig, "body");
    let stretched = 0;
    drive(rig, 0.15, input({ speed: 11, dashing: true }), (t) => {
      if (t >= 0.08) stretched = Math.max(stretched, body.scale.z);
    });
    expect(stretched).toBeGreaterThan(1.15);
    expect(body.scale.z).toBeGreaterThan(1.15);
    drive(rig, 0.3, input({ speed: 4.2 }));
    expect(Math.abs(body.scale.z - 1)).toBeLessThanOrEqual(0.02);
    expect(Math.abs(body.scale.x - 1)).toBeLessThanOrEqual(0.02);
    expect(Math.abs(body.scale.y - 1)).toBeLessThanOrEqual(0.02);
  });

  it("holds the carry pose while running: both shoulders within 10° of -100° after 0.3 s", () => {
    const rig = createChef(kit(), "blueberry");
    drive(rig, 1, input({ speed: 4.2 }));
    drive(rig, 0.3, input({ speed: 4.2, carrying: true }));
    expect(Math.abs(deg(bone(rig, "armL").rotation.x) + 100)).toBeLessThanOrEqual(10);
    expect(Math.abs(deg(bone(rig, "armR").rotation.x) + 100)).toBeLessThanOrEqual(10);
  });
});

describe("createChef: activities and gestures", () => {
  it("chops: about 4 chopHit events in 1 s with the knife shown; the knife hides when the chop stops", () => {
    const rig = createChef(kit(), "tomato");
    const events = drive(rig, 1, input({ activity: "chop" }));
    expect(rig.activity).toBe("chop");
    const hits = events.filter((e) => e.event.type === "chopHit").length;
    expect(Math.abs(hits - 4)).toBeLessThanOrEqual(1);
    expect(tool(rig, "knife").visible).toBe(true);
    expect(tool(rig, "ladle").visible).toBe(false);
    rig.update(DT, input({ activity: "none" }));
    expect(tool(rig, "knife").visible).toBe(false);
  });

  it("shows the ladle for cook and the brush for wash, and no tool for spray", () => {
    const rig = createChef(kit(), "tomato");
    const shown = (): string[] =>
      ["knife", "ladle", "brush"].filter((name) => tool(rig, name).visible);
    drive(rig, 0.5, input({ activity: "cook" }));
    expect(shown()).toEqual(["ladle"]);
    drive(rig, 0.5, input({ activity: "wash" }));
    expect(shown()).toEqual(["brush"]);
    drive(rig, 0.5, input({ activity: "spray" }));
    expect(shown()).toEqual([]);
  });

  it("throws: exactly one throwRelease at 0.16 ± 0.02 s, and no gesture once 0.32 s are over", () => {
    const rig = createChef(kit(), "basil");
    drive(rig, 0.5, input({ carrying: true }));
    rig.play("throw");
    expect(rig.gesture).toBe("throw");
    const events = drive(rig, 0.32 + 0.1, input({ carrying: false }));
    const releases = events.filter((e) => e.event.type === "throwRelease");
    expect(releases).toHaveLength(1);
    expect(Math.abs((releases[0]?.t ?? 0) - 0.16)).toBeLessThanOrEqual(0.02);
    expect(rig.gesture).toBeNull();
  });

  it("lets a serve override the chop: the right shoulder follows the serve, not the chop", () => {
    const rig = createChef(kit(), "mango");
    drive(rig, 1, input({ activity: "chop" }));
    rig.play("serve");
    const r: number[] = [];
    drive(rig, 0.2, input({ activity: "chop" }), () => r.push(deg(bone(rig, "armR").rotation.x)));
    const at = r[r.length - 1] ?? 0;
    expect(Math.abs(at + 90)).toBeLessThanOrEqual(6);
    // The chop alone would swing between -150 and -112 in the same time.
    expect(Math.max(...r.slice(-4)) - Math.min(...r.slice(-4))).toBeLessThan(5);
    expect(tool(rig, "knife").visible).toBe(false);
    drive(rig, 0.5, input({ activity: "chop" }));
    expect(rig.gesture).toBeNull();
    expect(tool(rig, "knife").visible).toBe(true);
  });

  it("ends every gesture by its duration", () => {
    for (const gesture of Object.keys(GESTURE_DURATIONS) as (keyof typeof GESTURE_DURATIONS)[]) {
      const rig = createChef(kit(), "taro");
      rig.play(gesture);
      drive(rig, GESTURE_DURATIONS[gesture] - 0.02, STILL);
      expect(rig.gesture, gesture).toBe(gesture);
      drive(rig, 0.04, STILL);
      expect(rig.gesture, gesture).toBeNull();
    }
  });
});

describe("createChef: facing, items, rings, lifecycle", () => {
  it("turns towards setFacing by the shortest way at up to 18 rad/s, and snaps when immediate", () => {
    const rig = createChef(kit(), "tomato");
    const yaw = rig.root.getObjectByName("yaw") as Object3D;
    rig.setFacing(Math.PI);
    drive(rig, 0.25, STILL);
    expect(Math.abs(Math.abs(yaw.rotation.y) - Math.PI)).toBeLessThanOrEqual(0.05);
    // Shortest way: from -170° to +170° goes through 180°, not through 0.
    rig.setFacing((-170 * Math.PI) / 180, true);
    expect(yaw.rotation.y).toBeCloseTo((-170 * Math.PI) / 180, 9);
    rig.setFacing((170 * Math.PI) / 180);
    rig.update(DT, STILL);
    expect(Math.abs(yaw.rotation.y)).toBeGreaterThan((170 * Math.PI) / 180);
    rig.setFacing(0.5, true);
    expect(yaw.rotation.y).toBeCloseTo(0.5, 9);
  });

  it("converts a grid direction to the yaw that points +z along it", () => {
    expect(yawFromGridDirection(0, 1)).toBeCloseTo(0, 12);
    expect(yawFromGridDirection(1, 0)).toBeCloseTo(Math.PI / 2, 12);
    expect(Math.abs(yawFromGridDirection(0, -1))).toBeCloseTo(Math.PI, 12);
    const forward = new Vector3(0, 0, 1).applyAxisAngle(
      new Vector3(0, 1, 0),
      yawFromGridDirection(-1, 0),
    );
    expect(forward.x).toBeCloseTo(-1, 12);
  });

  it("attaches items at carry scale and hands back the previous one, detached and at its fresh transform", () => {
    const rig = createChef(kit(), "tomato");
    const a = new Group();
    const b = new Group();
    const fresh = new Group();
    expect(rig.attach(a)).toBeNull();
    expect(a.parent).toBe(rig.carryAnchor);
    expect(a.scale.toArray()).toEqual(Array(3).fill(DIMENSIONS.carryScale));
    expect(a.position.toArray()).toEqual([0, 0, 0]);
    drive(rig, 0.5, input({ speed: 3, carrying: true }));
    expect(rig.attach(b)).toBe(a);
    expect(a.parent).toBeNull();
    expect(b.parent).toBe(rig.carryAnchor);
    expect(a.position.toArray()).toEqual(fresh.position.toArray());
    expect(a.quaternion.toArray()).toEqual(fresh.quaternion.toArray());
    expect(a.rotation.toArray()).toEqual(fresh.rotation.toArray());
    expect(a.scale.toArray()).toEqual(fresh.scale.toArray());
    expect(a.matrix.toArray()).toEqual(fresh.matrix.toArray());
    // The anchor itself is never scaled (effects attached there keep their size).
    expect(rig.carryAnchor.scale.toArray()).toEqual([1, 1, 1]);
    expect(rig.attach(null)).toBe(b);
    expect(b.parent).toBeNull();
    expect(rig.attach(null)).toBeNull();
  });

  it("forgets an item the scene has moved into another chef's hands instead of taking it back", () => {
    const k = kit();
    const rigA = createChef(k, "tomato");
    const rigB = createChef(k, "tomato");
    const item = new Group();
    rigA.attach(item);
    rigB.attach(item);
    const seated = item.position.toArray();
    rigA.attach(null);
    expect(item.parent).toBe(rigB.carryAnchor);
    expect(item.scale.toArray()).toEqual(Array(3).fill(DIMENSIONS.carryScale));
    expect(item.position.toArray()).toEqual(seated);
  });

  it("leaves an item the scene put on a station alone when the rig is disposed", () => {
    const rig = createChef(kit(), "tomato");
    const item = new Group();
    const stand = new Object3D();
    rig.attach(item);
    stand.add(item);
    item.position.set(0.1, 0.2, 0.3);
    item.scale.setScalar(0.7);
    rig.dispose();
    expect(item.parent).toBe(stand);
    expect(item.position.toArray()).toEqual([0.1, 0.2, 0.3]);
    expect(item.scale.toArray()).toEqual(Array(3).fill(0.7));
  });

  it("still resets scale and removes an item it is holding on detach", () => {
    const rig = createChef(kit(), "tomato");
    const item = new Group();
    rig.attach(item);
    expect(rig.attach(null)).toBe(item);
    expect(item.parent).toBeNull();
    expect(item.scale.toArray()).toEqual([1, 1, 1]);
  });

  it("carries an ingredient at its own absolute scale and a container at the carry scale", async () => {
    const k = kit();
    const rig = createChef(k, "tomato");
    const carrot = await k.registry.create("ingredient:carrot:raw");
    rig.attach(carrot);
    expect(carrot.scale.toArray()).toEqual(Array(3).fill(DIMENSIONS.carryScaleIngredient));
    const pot = await k.registry.create("cookware:pot");
    rig.attach(pot);
    expect(pot.scale.toArray()).toEqual(Array(3).fill(DIMENSIONS.carryScale));
    expect(DIMENSIONS.carryScaleIngredient).toBeLessThan(DIMENSIONS.carryScale * 1.5);
  });

  it("holds a plate, a pot and an ingredient with their lowest point at or above the counter top", async () => {
    const k = kit();
    for (const key of ["container:plate", "cookware:pot", "ingredient:carrot:raw"] as const) {
      const rig = createChef(k, "tomato");
      const item = await k.registry.create(key);
      rig.attach(item);
      drive(rig, 0.6, input({ carrying: true }));
      rig.root.updateMatrixWorld(true);
      const box = new Box3().setFromObject(item, true);
      expect(box.min.y, key).toBeGreaterThanOrEqual(DIMENSIONS.counterTop);
    }
  });

  it("seats a small item back against the hands, and leaves the largest at the anchor", async () => {
    const k = kit();
    const rig = createChef(k, "tomato");
    const plate = await k.registry.create("container:plate");
    const extinguisher = await k.registry.create("item:extinguisher");
    rig.attach(plate);
    expect(plate.position.toArray()).toEqual([0, 0, 0]);
    rig.attach(extinguisher);
    expect(extinguisher.position.z).toBeLessThan(-0.05);
    expect(rig.attach(null)).toBe(extinguisher);
    expect(extinguisher.position.toArray()).toEqual([0, 0, 0]);
  });

  it("makes registry chefs rigged: getChefRig finds the rig of chef:<id>, and only of chefs", () => {
    const k = kit();
    const basil = k.registry.createSync("chef:basil");
    const rig = getChefRig(basil);
    expect(rig).not.toBeNull();
    expect(rig?.chefId).toBe("basil");
    expect(rig?.root).toBe(basil);
    expect(getChefRig(new Object3D())).toBeNull();
    expect(getChefRig(k.registry.createSync("cookware:pot"))).toBeNull();
  });

  it("sets the slot ring, greys it when disconnected, and fires no events then", () => {
    const k = kit();
    const rig = createChef(k, "peach", { slot: 2 });
    const ring = rig.root.getObjectByName("chef-ring") as Mesh;
    expect(ring.visible).toBe(true);
    expect(ring.geometry).toBe(k.geometries.peek("chef:ring:lime"));
    const events = drive(rig, 1, input({ speed: 3, connected: false, activity: "chop" }));
    expect(events).toEqual([]);
    expect(rig.locomotion).toBe("idle");
    expect(ring.geometry).toBe(k.geometries.peek("chef:ring:ash"));
    expect(deg(bone(rig, "head").rotation.x)).toBeGreaterThan(18);
    rig.play("throw");
    expect(drive(rig, 0.4, input({ connected: false }))).toEqual([]);
    rig.update(DT, input({ connected: true }));
    expect(ring.geometry).toBe(k.geometries.peek("chef:ring:lime"));
    rig.setSlot(null);
    expect(ring.visible).toBe(false);
    rig.setSlot(0);
    expect(ring.geometry).toBe(k.geometries.peek("chef:ring:coral"));
  });

  it("disposes: tools hidden, the item detached but not disposed, the root out of its parent", () => {
    const rig = createChef(kit(), "mango");
    const parent = new Group();
    parent.add(rig.root);
    const item = new Group();
    let disposed = false;
    item.addEventListener("dispose" as never, () => {
      disposed = true;
    });
    rig.attach(item);
    drive(rig, 1, input({ activity: "chop", carrying: true }));
    rig.dispose();
    expect(rig.root.parent).toBeNull();
    expect(item.parent).toBeNull();
    expect(item.scale.toArray()).toEqual([1, 1, 1]);
    expect(disposed).toBe(false);
    for (const name of ["knife", "ladle", "brush"]) expect(tool(rig, name).visible).toBe(false);
    expect(rig.update(DT, input({ speed: 4 }))).toEqual([]);
    expect(getChefRig(rig.root)).toBeNull();
    rig.dispose();
  });
});

describe("createChef: robustness and determinism", () => {
  it("survives dt of 0, negative, NaN, infinite or huge, and NaN or absurd speeds, without a NaN pose", () => {
    const rig = createChef(kit(), "tomato");
    rig.play("serve");
    const dts = [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1e6, 5, 1 / 60, -0, 1e-9];
    const speeds = [Number.NaN, Number.POSITIVE_INFINITY, -4, 1e9, 4.2, 0];
    for (const dt of dts) {
      for (const speed of speeds) {
        for (const dashing of [false, true]) {
          rig.update(dt, input({ speed, dashing, activity: "chop", carrying: true }));
          expect(transforms(rig).every(Number.isFinite), `dt ${dt}, speed ${speed}`).toBe(true);
        }
      }
    }
    rig.setFacing(Number.NaN);
    rig.update(DT, STILL);
    expect(transforms(rig).every(Number.isFinite)).toBe(true);
  });

  it("treats a huge dt as RIG_MAX_DT and a zero dt as no time at all", () => {
    const a = createChef(kit(), "basil");
    const b = createChef(kit(), "basil");
    a.update(30, input({ speed: 3 }));
    b.update(RIG_MAX_DT, input({ speed: 3 }));
    expect(transforms(a)).toEqual(transforms(b));
    const before = transforms(a);
    a.update(0, input({ speed: 3 }));
    expect(transforms(a)).toEqual(before);
  });

  it("bounds the stride on a reconciliation jump: at most one footstep a frame, legs within the run's swing", () => {
    const rig = createChef(kit(), "taro");
    drive(rig, 1, input({ speed: 4.2 }));
    for (let i = 0; i < 30; i += 1) {
      const events = rig.update(DT, input({ speed: i % 5 === 0 ? 900 : 4.2 }));
      expect(events.length).toBeLessThanOrEqual(1);
      expect(Math.abs(deg(bone(rig, "legL").rotation.x))).toBeLessThanOrEqual(POSES.run.leg + 1);
    }
  });

  it("counts a reconciliation jump as no more than RIG_MAX_SPEED for the stride", () => {
    const a = createChef(kit(), "taro");
    const b = createChef(kit(), "taro");
    for (const rig of [a, b]) drive(rig, 1, input({ speed: 4.2 }));
    a.update(DT, input({ speed: 900 }));
    b.update(DT, input({ speed: RIG_MAX_SPEED }));
    expect(transforms(a)).toEqual(transforms(b));
  });

  it("is deterministic: the same inputs and dts give the same transforms, bit for bit, blinks included", () => {
    const script = (rig: ChefRig): number[][] => {
      const frames: number[][] = [];
      const dts = [1 / 60, 1 / 30, 1 / 144, 0.05];
      for (let i = 0; i < 900; i += 1) {
        const speed = i < 200 ? 0 : i < 400 ? 2 : i < 420 ? 11 : 4.2;
        if (i === 450) rig.play("throw");
        if (i === 600) rig.setFacing(2);
        rig.update(dts[i % dts.length] ?? DT, {
          speed,
          dashing: i >= 400 && i < 420,
          activity: i > 700 ? "wash" : "none",
          carrying: i > 300 && i < 460,
          connected: i < 850,
        });
        if (i % 7 === 0) frames.push(transforms(rig));
      }
      return frames;
    };
    expect(script(createChef(kit(), "blueberry"))).toEqual(script(createChef(kit(), "blueberry")));
  });

  it("blinks every 3.2 ± 1.2 s for 0.12 s, on a schedule seeded by the chef", () => {
    const blinks = (id: (typeof CHEF_IDS)[number]): number[] => {
      const rig = createChef(kit(), id);
      const eyes = rig.root.getObjectByName("chef-eyes") as Object3D;
      const starts: number[] = [];
      let shut = 0;
      let wasShut = false;
      drive(rig, 30, STILL, (t) => {
        const closed = eyes.scale.y < 0.5;
        if (closed) {
          expect(eyes.scale.y).toBeCloseTo(0.1, 9);
          shut += DT;
        }
        if (closed && !wasShut) starts.push(t);
        wasShut = closed;
      });
      expect(shut / starts.length).toBeCloseTo(0.12, 1);
      return starts;
    };
    const tomato = blinks("tomato");
    expect(tomato.length).toBeGreaterThanOrEqual(6);
    let previous = 0;
    for (const start of tomato) {
      expect(start - previous).toBeGreaterThanOrEqual(2 - 0.02);
      expect(start - previous).toBeLessThanOrEqual(4.4 + 0.12 + 0.02);
      previous = start;
    }
    expect(blinks("tomato")).toEqual(tomato);
    expect(blinks("basil")).not.toEqual(tomato);
  });

  it("changes only transforms, visibility and the eyes' scale: shared geometry and materials stay as they were", () => {
    const k = kit();
    const rig = createChef(k, "peach", { slot: 1 });
    const meshes: Mesh[] = [];
    rig.root.traverse((o) => {
      if (o instanceof Mesh) meshes.push(o);
    });
    const refs = meshes.map((m) => [m.geometry, m.material] as [BufferGeometry, Material]);
    const vertices = meshes.map((m) => Array.from(m.geometry.getAttribute("position").array));
    const created = [k.geometries.stats().created, k.materials.stats().created];
    const materialState = meshes.map((m) => JSON.stringify((m.material as Material).toJSON()));
    drive(rig, 1, input({ speed: 4.2, carrying: true }));
    drive(rig, 1, input({ activity: "chop" }));
    drive(rig, 1, input({ activity: "cook" }));
    rig.play("serve");
    drive(rig, 1, input({ connected: false }));
    meshes.forEach((m, i) => {
      if (m.name === "chef-ring") return; // setRing swaps between cached ring geometries
      expect(m.geometry, m.name).toBe(refs[i]?.[0]);
      expect(m.material, m.name).toBe(refs[i]?.[1]);
      expect(Array.from(m.geometry.getAttribute("position").array), m.name).toEqual(vertices[i]);
      expect(JSON.stringify((m.material as Material).toJSON()), m.name).toBe(materialState[i]);
    });
    expect([k.geometries.stats().created, k.materials.stats().created]).toEqual(created);
  });
});
