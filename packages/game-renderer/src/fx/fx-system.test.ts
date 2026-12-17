import { Group, InstancedMesh, Scene, Vector3, type Material } from "three";
import { describe, expect, it } from "vitest";
import { linearRgb } from "../geometry";
import { createRendererKit, type RendererKit } from "../kit";
import { instancedMaterial } from "../materials";
import { setModelMeta } from "../meta";
import { createPrng } from "../prng";
import { FOOD } from "../style/palette";
import { createFxSystem, fxColorFor, type FxSystem } from "./fx-system";
import {
  FX_BURST_KINDS,
  FX_LOOP_KINDS,
  LOOK_CAPACITY,
  PARTICLE_LOOKS,
  type ParticleLook,
} from "./kinds";
import { nextRandom, seedStream } from "./stream";

const FRAME = 1 / 60;

function setup(quality: "low" | "medium" | "high" = "high", seed?: number) {
  const kit = createRendererKit({ quality });
  const fx = createFxSystem(kit, seed === undefined ? undefined : { seed });
  const scene = new Scene();
  scene.add(fx.root);
  return { kit, fx, scene };
}

function meshOf(fx: FxSystem, look: ParticleLook): InstancedMesh {
  const mesh = fx.root.getObjectByName(`fx-${look}`);
  if (!(mesh instanceof InstancedMesh)) throw new Error(`no mesh for ${look}`);
  return mesh;
}

/** Live instances of one look: [m0..m15, r, g, b] per live slot. */
function liveInstances(fx: FxSystem, look: ParticleLook): number[][] {
  const mesh = meshOf(fx, look);
  const m = mesh.instanceMatrix.array;
  const c = mesh.instanceColor?.array ?? new Float32Array(0);
  const out: number[][] = [];
  for (let i = 0; i < mesh.count; i += 1) {
    if (m[i * 16 + 15] === 0) continue; // dead: zero matrix
    out.push([
      ...Array.from(m.slice(i * 16, i * 16 + 16)),
      ...Array.from(c.slice(i * 3, i * 3 + 3)),
    ]);
  }
  return out;
}

/** Copies of every pool's buffers (typed arrays: comparing them is cheap even on a loaded machine). */
function snapshot(fx: FxSystem): Float32Array[] {
  return PARTICLE_LOOKS.flatMap((look) => {
    const mesh = meshOf(fx, look);
    return [
      Float32Array.from(mesh.instanceMatrix.array),
      Float32Array.from(mesh.instanceColor?.array ?? []),
    ];
  });
}

const sameBuffers = (a: readonly Float32Array[], b: readonly Float32Array[]): boolean =>
  a.length === b.length && a.every((buffer, i) => buffer.every((v, j) => Object.is(v, b[i]?.[j])));

const steps = (kit: RendererKit, n: number, dt = FRAME): void => {
  for (let i = 0; i < n; i += 1) kit.update(dt, null);
};

describe("createFxSystem", () => {
  it("draws with exactly 6 instanced meshes, one per look, whatever is alive", () => {
    const { kit, fx } = setup();
    const meshes = (): InstancedMesh[] =>
      fx.root.children.filter((c): c is InstancedMesh => c instanceof InstancedMesh);
    expect(meshes()).toHaveLength(6);
    expect(fx.root.children).toHaveLength(6);
    for (const kind of FX_BURST_KINDS) fx.burst(kind, { x: 0, y: 0, z: 0 });
    for (const kind of FX_LOOP_KINDS) fx.loop(kind, { x: 1, y: 0, z: 0 });
    steps(kit, 60);
    expect(fx.root.children).toHaveLength(6);
    expect(fx.stats().drawCalls).toBe(6);
    for (const mesh of meshes()) {
      expect(mesh.castShadow).toBe(false);
      expect(mesh.frustumCulled).toBe(false);
    }
  });

  it("reports live particles, total capacity and 6 draw calls", () => {
    const { fx } = setup();
    const capacity = PARTICLE_LOOKS.reduce((sum, look) => sum + LOOK_CAPACITY[look], 0);
    expect(capacity).toBe(1248);
    expect(fx.stats()).toEqual({ live: 0, capacity, drawCalls: 6 });
    fx.burst("sparkle", { x: 0, y: 0, z: 0 });
    expect(fx.stats().live).toBe(12);
  });

  it("keeps geometries in the kit cache and materials in the library", () => {
    const { kit, fx } = setup();
    for (const look of PARTICLE_LOOKS) {
      const mesh = meshOf(fx, look);
      expect(kit.geometries.peek(`fx:${look}`)).toBe(mesh.geometry);
    }
    // The pools are instanced with per-instance colour: each takes the instanced clone of its library material.
    const variant = (base: Material): Material => instancedMaterial(kit.materials, base, true);
    expect(meshOf(fx, "puff").material).toBe(variant(kit.materials.unlit));
    expect(meshOf(fx, "fleck").material).toBe(variant(kit.materials.matte));
    expect(meshOf(fx, "spark").material).toBe(variant(kit.materials.unlit));
    expect(meshOf(fx, "flame").material).toBe(variant(kit.materials.unlit));
    expect(meshOf(fx, "drop").material).toBe(variant(kit.materials.glossy));
    const confetti = meshOf(fx, "confetti").material;
    const base = kit.materials.custom("fx-confetti", () => kit.materials.unlit);
    expect(confetti).toBe(variant(base));
    // No pool shares a material with a plain mesh of the library.
    for (const look of PARTICLE_LOOKS) {
      const material = meshOf(fx, look).material;
      for (const shared of [kit.materials.unlit, kit.materials.matte, kit.materials.glossy, base])
        expect(material, look).not.toBe(shared);
    }
  });

  it("spawns 40 confetti at high and 16 at low", () => {
    expect(setupBurst("high")).toBe(40);
    expect(setupBurst("low")).toBe(16);
    const { kit, fx } = setup("high");
    kit.setQuality("low");
    fx.burst("confetti", { x: 0, y: 0, z: 0 });
    expect(fx.stats().live).toBe(16);
  });

  it("spawns every burst kind at least once even at low", () => {
    for (const kind of FX_BURST_KINDS) {
      const { fx } = setup("low");
      fx.burst(kind, { x: 0, y: 0, z: 0 });
      expect(fx.stats().live, kind).toBeGreaterThan(0);
    }
  });

  it("runs a steam loop at 6 per second; after stop, live particles finish", () => {
    const { kit, fx } = setup();
    const handle = fx.loop("steam", new Vector3(0, 0, 0));
    expect(handle.kind).toBe("steam");
    expect(handle.active).toBe(true);
    // A birth is a slot going from a zero matrix to a live one (slots are reused only once dead).
    const mesh = meshOf(fx, "puff");
    const wasLive = new Uint8Array(LOOK_CAPACITY.puff);
    let births = 0;
    for (let frame = 0; frame < 120; frame += 1) {
      kit.update(FRAME, null);
      for (let i = 0; i < LOOK_CAPACITY.puff; i += 1) {
        const isLive = mesh.instanceMatrix.array[i * 16 + 15] === 1 ? 1 : 0;
        if (isLive === 1 && wasLive[i] === 0) births += 1;
        wasLive[i] = isLive;
      }
    }
    expect(births).toBeGreaterThanOrEqual(11);
    expect(births).toBeLessThanOrEqual(13);
    handle.stop();
    expect(handle.active).toBe(false);
    steps(kit, 1);
    expect(fx.stats().live).toBeGreaterThan(0); // no pop
    steps(kit, 77); // 1.3 s in all
    expect(fx.stats().live).toBe(0);
    handle.stop();
    expect(handle.active).toBe(false);
  });

  it("scales a loop's rate by intensity and quality", () => {
    const count = (quality: "low" | "high", intensity: number): number => {
      const { kit, fx } = setup(quality);
      fx.loop("steam", { x: 0, y: 0, z: 0 }).setIntensity(intensity);
      steps(kit, 60); // 1 s, shorter than the shortest life
      return fx.stats().live;
    };
    expect(count("high", 1)).toBe(6);
    expect(count("high", 0.5)).toBe(3);
    expect(count("high", 0)).toBe(0);
    expect(count("high", 7)).toBe(6); // clamped to 1
    expect(count("low", 1)).toBe(2); // 6 × 0.4 = 2.4 per second
  });

  it("follows an object, plus its anchors.fx rotated by its world rotation", () => {
    const run = (move: boolean): FxSystem => {
      const { kit, fx, scene } = setup();
      const obj = new Group();
      scene.add(obj);
      const handle = fx.loop("smoke", obj);
      steps(kit, 30);
      if (move) obj.position.x += 1;
      steps(kit, 24);
      expect(handle.active).toBe(true);
      return fx;
    };
    const still = liveInstances(run(false), "puff");
    const moved = liveInstances(run(true), "puff");
    expect(moved).toHaveLength(still.length);
    let shifted = 0;
    for (let i = 0; i < still.length; i += 1) {
      const a = still[i] ?? [];
      const b = moved[i] ?? [];
      const dx = (b[12] ?? 0) - (a[12] ?? 0);
      if (dx === 0) continue;
      shifted += 1;
      expect(dx).toBeCloseTo(1, 5);
      expect(b.filter((_, k) => k !== 12)).toEqual(a.filter((_, k) => k !== 12));
    }
    expect(shifted).toBeGreaterThanOrEqual(1);
    expect(shifted).toBeLessThan(still.length);

    // The anchor: a quarter turn about y carries fx (0.5, 0.3, 0) to (0, 0.3, -0.5).
    const { kit, fx, scene } = setup();
    const pot = new Group();
    setModelMeta(pot, {
      key: "cookware:pot",
      family: "cookware",
      blockout: false,
      anchors: { fx: [0.5, 0.3, 0] },
      footprint: [0.3, 0.3],
    });
    pot.position.set(2, 1, 3);
    pot.rotation.y = Math.PI / 2;
    scene.add(pot);
    fx.loop("steam", pot);
    steps(kit, 12);
    const [first] = liveInstances(fx, "puff");
    // Within the steam's ±0.06 jitter and its drift over a fraction of a second.
    expect(first?.[12]).toBeCloseTo(2, 0);
    expect(Math.abs((first?.[12] ?? 0) - 2)).toBeLessThan(0.1);
    expect(Math.abs((first?.[14] ?? 0) - 2.5)).toBeLessThan(0.1);
    expect(first?.[13]).toBeGreaterThan(1.3);
  });

  it("stops a loop whose object leaves the scene, without throwing", () => {
    const { kit, fx, scene } = setup();
    const obj = new Group();
    scene.add(obj);
    const handle = fx.loop("steam", obj);
    steps(kit, 60);
    const live = fx.stats().live;
    expect(live).toBeGreaterThan(0);
    scene.remove(obj);
    expect(() => steps(kit, 1)).not.toThrow();
    expect(handle.active).toBe(false);
    expect(fx.stats().live).toBeLessThanOrEqual(live);
    steps(kit, 90);
    expect(fx.stats().live).toBe(0);
    scene.add(obj);
    steps(kit, 60);
    expect(fx.stats().live).toBe(0);
  });

  it("follows the anchor through the object's scale and rotation; particle sizes stay", () => {
    const { kit, fx, scene } = setup();
    const hand = new Group();
    hand.position.set(1, 0.5, 0);
    hand.scale.setScalar(0.65);
    hand.rotation.y = Math.PI / 2;
    scene.add(hand);
    const pot = new Group();
    setModelMeta(pot, {
      key: "cookware:pot",
      family: "cookware",
      blockout: false,
      anchors: { fx: [1, 0, 0] },
      footprint: [0.3, 0.3],
    });
    hand.add(pot);
    fx.loop("flames", pot); // flames: jitter ±0.1, no lift, 26 a second
    steps(kit, 3);
    // (1, 0, 0) scaled by 0.65 and turned a quarter about y: (0, 0, -0.65), from (1, 0.5, 0).
    const flames = liveInstances(fx, "flame");
    expect(flames.length).toBeGreaterThan(0);
    for (const p of flames) {
      expect(Math.abs((p[12] ?? 0) - 1)).toBeLessThanOrEqual(0.1 + 1e-6);
      expect(Math.abs((p[14] ?? 0) + 0.65)).toBeLessThanOrEqual(0.1 + 1e-6);
      expect(p[13]).toBeGreaterThan(0.5);
    }
    // Particles keep their own size: some flame flares past 0.65 × the largest it could be (0.26 × 1.5).
    steps(kit, 27);
    const scales = liveInstances(fx, "flame").map((p) =>
      Math.hypot(p[4] ?? 0, p[5] ?? 0, p[6] ?? 0),
    );
    expect(Math.max(...scales)).toBeGreaterThan(0.65 * 0.26 * 1.5);
  });

  it("turns a followed spray with its object", () => {
    const { kit, fx, scene } = setup();
    const chef = new Group();
    chef.rotation.y = Math.PI / 2; // local +z faces world +x
    scene.add(chef);
    const handle = fx.loop("extinguisherSpray", chef, { direction: { x: 0, y: 0, z: 1 } });
    steps(kit, 20);
    const sprayed = liveInstances(fx, "puff");
    expect(sprayed.length).toBeGreaterThan(5);
    for (const p of sprayed) {
      expect(p[12]).toBeGreaterThanOrEqual(0);
      expect(Math.abs(p[14] ?? 0)).toBeLessThanOrEqual(
        (p[12] ?? 0) * Math.tan((18 * Math.PI) / 180) + 1e-6,
      );
    }
    // setDirection still works, in the object's space: local +x faces world -z.
    fx.clear();
    const turned = fx.loop("extinguisherSpray", chef);
    turned.setDirection({ x: 1, y: 0, z: 0 });
    steps(kit, 20);
    for (const p of liveInstances(fx, "puff")) expect(p[14]).toBeLessThanOrEqual(0);
    expect(handle.active).toBe(false);
  });

  it("keeps fire, smoke and the extinguishing cloud thick at low quality", () => {
    const steady = (quality: "low" | "high"): number => {
      const { kit, fx } = setup(quality);
      fx.loop("flames", { x: 0, y: 0, z: 0 });
      steps(kit, 180);
      return liveInstances(fx, "flame").length;
    };
    // 20 flames a second living 0.5 to 0.7 s: about 12 at high; the 0.75 floor keeps at least 8 at low.
    expect(steady("high")).toBeGreaterThanOrEqual(10);
    expect(steady("low")).toBeGreaterThanOrEqual(8);
    const { fx } = setup("low");
    fx.burst("extinguish", { x: 0, y: 0, z: 0 });
    expect(fx.stats().live).toBe(Math.round(14 * 0.75) + Math.round(6 * 0.75));
  });

  it("uploads nothing while idle", () => {
    const { kit, fx } = setup();
    const versions = (): number[] =>
      PARTICLE_LOOKS.flatMap((look) => [
        meshOf(fx, look).instanceMatrix.version,
        meshOf(fx, look).instanceColor?.version ?? -1,
      ]);
    const idle = versions();
    steps(kit, 60);
    expect(versions()).toEqual(idle);
    fx.burst("sparkle", { x: 0, y: 0, z: 0 });
    steps(kit, 60); // the sparkle lives 0.6 s
    const settled = versions();
    expect(settled).not.toEqual(idle);
    steps(kit, 60);
    expect(versions()).toEqual(settled);
  });

  it("waits for a followed object to join a scene before emitting", () => {
    const { kit, fx, scene } = setup();
    const obj = new Group();
    const handle = fx.loop("steam", obj);
    steps(kit, 60);
    expect(fx.stats().live).toBe(0);
    expect(handle.active).toBe(true);
    scene.add(obj);
    steps(kit, 60);
    expect(fx.stats().live).toBeGreaterThan(0);
  });

  it("switches a following loop to a fixed point on setPosition", () => {
    const { kit, fx, scene } = setup();
    const obj = new Group();
    scene.add(obj);
    const handle = fx.loop("steam", obj);
    handle.setPosition({ x: 5, y: 0, z: 0 });
    scene.remove(obj);
    steps(kit, 30);
    expect(handle.active).toBe(true);
    for (const p of liveInstances(fx, "puff")) expect(p[12]).toBeGreaterThan(4.5);
  });

  it("sprays along the direction within an 18 degree cone", () => {
    const { kit, fx } = setup();
    const handle = fx.loop(
      "extinguisherSpray",
      { x: 0, y: 1, z: 0 },
      { direction: { x: 0, y: 0, z: 2 } },
    );
    steps(kit, 30);
    let checked = 0;
    for (const p of liveInstances(fx, "puff")) {
      const x = p[12] ?? 0;
      const y = (p[13] ?? 0) - 1;
      const z = p[14] ?? 0;
      if (z < 0.2) continue;
      checked += 1;
      expect(Math.hypot(x, y) / z).toBeLessThan(Math.tan((18 * Math.PI) / 180) + 1e-4);
    }
    expect(checked).toBeGreaterThan(10);
    handle.setDirection({ x: -1, y: 0, z: 0 });
    fx.clear();
    expect(handle.active).toBe(false);
    const turned = fx.loop(
      "extinguisherSpray",
      { x: 0, y: 1, z: 0 },
      { direction: { x: -1, y: 0, z: 0 } },
    );
    steps(kit, 30);
    expect(turned.active).toBe(true);
    for (const p of liveInstances(fx, "puff")) expect(p[12]).toBeLessThanOrEqual(0);
  });

  it("colours chop flecks with the color option", () => {
    const { fx } = setup();
    fx.burst("chopFlecks", { x: 0, y: 0, z: 0 }, { color: FOOD.carrot.flesh });
    const [r, g, b] = linearRgb(FOOD.carrot.flesh);
    for (const p of liveInstances(fx, "fleck")) {
      expect(p[16]).toBeCloseTo(r, 6);
      expect(p[17]).toBeCloseTo(g, 6);
      expect(p[18]).toBeCloseTo(b, 6);
    }
    expect(liveInstances(fx, "fleck")).toHaveLength(6);
  });

  it("scales an effect's distances with the scale option", () => {
    const reach = (scale: number): number => {
      const { kit, fx } = setup();
      fx.burst("sparkle", { x: 0, y: 0, z: 0 }, { scale });
      steps(kit, 12);
      return Math.max(...liveInstances(fx, "spark").map((p) => p[13] ?? 0));
    };
    expect(reach(2)).toBeCloseTo(2 * reach(1), 4);
  });

  it("keeps a pool full without throwing when bursts overflow it", () => {
    const { kit, fx } = setup();
    for (let i = 0; i < 10; i += 1) fx.burst("confetti", { x: i, y: 0, z: 0 });
    expect(fx.stats().live).toBe(LOOK_CAPACITY.confetti);
    steps(kit, 10);
    expect(fx.stats().live).toBe(LOOK_CAPACITY.confetti);
  });

  it("treats a 5 s update exactly as a 0.1 s one", () => {
    const run = (dt: number): Float32Array[] => {
      const { kit, fx } = setup();
      fx.loop("extinguisherSpray", { x: 0, y: 0, z: 0 });
      fx.loop("steam", { x: 1, y: 0, z: 0 });
      fx.burst("confetti", { x: 0, y: 0, z: 0 });
      kit.update(dt, null);
      return snapshot(fx);
    };
    const clamped = run(0.1);
    expect(run(5)).toEqual(clamped);
    expect(run(Number.POSITIVE_INFINITY)).toEqual(clamped);
  });

  it("clamps a huge dt to 0.1 s and stays finite; dt = 0 changes nothing", () => {
    const { kit, fx } = setup();
    fx.loop("extinguisherSpray", { x: 0, y: 0, z: 0 });
    fx.loop("flames", { x: 0, y: 0, z: 0 });
    fx.burst("confetti", { x: 0, y: 0, z: 0 });
    steps(kit, 10);
    const before = snapshot(fx);
    kit.update(0, null);
    expect(snapshot(fx)).toEqual(before);
    const live = fx.stats().live;
    kit.update(5, null);
    // 0.1 s of a 40/s spray adds 4 particles, not 200.
    expect(fx.stats().live).toBeLessThan(live + 8);
    for (const pool of snapshot(fx)) expect(pool.every(Number.isFinite)).toBe(true);
    kit.update(Number.NaN, null);
    kit.update(Number.POSITIVE_INFINITY, null);
    for (const pool of snapshot(fx)) expect(pool.every(Number.isFinite)).toBe(true);
  });

  it("is deterministic: the same seed and script give identical buffers after every step", () => {
    const a = setup("high", 7);
    const b = setup("high", 7);
    const c = setup("high", 8);
    const script = (s: ReturnType<typeof setup>, frame: number): void => {
      if (frame === 0) {
        s.fx.loop("steam", { x: 0, y: 0, z: 0 });
        s.fx.loop("flames", { x: 2, y: 0, z: 0 });
      }
      if (frame % 20 === 3)
        s.fx.burst("chopFlecks", { x: 1, y: 0.6, z: 0 }, { color: FOOD.carrot.flesh });
      if (frame % 45 === 0) s.fx.burst("confetti", { x: -1, y: 0, z: 1 });
      if (frame === 50) s.fx.burst("splash", { x: 0, y: 0, z: 2 });
    };
    let differs = false;
    for (let frame = 0; frame < 150; frame += 1) {
      script(a, frame);
      script(b, frame);
      script(c, frame);
      const dt = frame % 7 === 0 ? 1 / 30 : FRAME;
      a.kit.update(dt, null);
      b.kit.update(dt, null);
      c.kit.update(dt, null);
      const fromA = snapshot(a.fx);
      expect(sameBuffers(snapshot(b.fx), fromA), `frame ${frame}`).toBe(true);
      if (!sameBuffers(snapshot(c.fx), fromA)) differs = true;
    }
    expect(differs).toBe(true);
  });

  it("gives an effect the same particles whatever else is alive", () => {
    const base = setup("high", 3);
    const extra = setup("high", 3);
    const script = (s: ReturnType<typeof setup>, frame: number): void => {
      if (frame === 0) s.fx.loop("flames", { x: 0, y: 0, z: 0 });
      if (frame % 20 === 3) s.fx.burst("chopFlecks", { x: 1, y: 0.6, z: 0 });
      if (frame === 30) s.fx.burst("confetti", { x: -1, y: 0, z: 1 });
      if (frame === 50) s.fx.burst("splash", { x: 0, y: 0, z: 2 });
    };
    // Unrelated effects that share the spark and puff pools, started before and between the shared ones.
    const unrelated = (s: ReturnType<typeof setup>, frame: number): void => {
      if (frame === 0) s.fx.loop("steam", { x: 4, y: 0, z: 0 });
      if (frame % 25 === 1) s.fx.burst("sparkle", { x: -3, y: 0, z: 0 });
      if (frame === 30) s.fx.burst("dashPuff", { x: -1, y: 0, z: 1 });
    };
    for (let frame = 0; frame < 120; frame += 1) {
      unrelated(extra, frame);
      script(base, frame);
      script(extra, frame);
      base.kit.update(FRAME, null);
      extra.kit.update(FRAME, null);
      // Pools the unrelated effects never touch are identical, bit for bit.
      for (const look of ["fleck", "confetti", "flame", "drop"] as const) {
        expect(liveInstances(extra.fx, look), look).toEqual(liveInstances(base.fx, look));
      }
      // Shared pools: every particle of the shared effects is there, unchanged (slots may differ).
      for (const look of ["spark", "puff"] as const) {
        const pool = new Map<string, number>();
        for (const p of liveInstances(extra.fx, look)) {
          const key = p.join(",");
          pool.set(key, (pool.get(key) ?? 0) + 1);
        }
        for (const p of liveInstances(base.fx, look)) {
          const key = p.join(",");
          const left = pool.get(key) ?? 0;
          expect(left, `${look} particle missing at frame ${frame}`).toBeGreaterThan(0);
          pool.set(key, left - 1);
        }
      }
    }
  });

  it("gives two identical bursts in one frame different particles", () => {
    const { kit, fx } = setup();
    fx.burst("sparkle", { x: 0, y: 0, z: 0 });
    fx.burst("sparkle", { x: 0, y: 0, z: 0 });
    steps(kit, 6);
    const keys = new Set(liveInstances(fx, "spark").map((p) => p.join(",")));
    expect(keys.size).toBe(24);
  });

  it("clears every particle and loop", () => {
    const { kit, fx } = setup();
    const handle = fx.loop("smoke", { x: 0, y: 0, z: 0 });
    fx.burst("confetti", { x: 0, y: 0, z: 0 });
    steps(kit, 30);
    fx.clear();
    expect(fx.stats().live).toBe(0);
    expect(handle.active).toBe(false);
    steps(kit, 30);
    expect(fx.stats().live).toBe(0);
  });

  it("disposes its meshes and nothing shared, and leaves the kit", () => {
    const { kit, fx, scene } = setup();
    fx.loop("steam", { x: 0, y: 0, z: 0 });
    fx.burst("sparkle", { x: 0, y: 0, z: 0 });
    steps(kit, 10);
    const disposed: string[] = [];
    for (const look of PARTICLE_LOOKS) {
      meshOf(fx, look).addEventListener("dispose", () => disposed.push(look));
    }
    const geometries = kit.geometries.stats();
    const materials = kit.materials.stats();
    fx.dispose();
    expect(disposed.sort()).toEqual([...PARTICLE_LOOKS].sort());
    expect(scene.children).not.toContain(fx.root);
    expect(fx.stats().live).toBe(0);
    expect(kit.geometries.stats()).toEqual(geometries);
    expect(kit.materials.stats()).toEqual(materials);
    expect(() => {
      fx.dispose();
      fx.burst("confetti", { x: 0, y: 0, z: 0 });
      fx.loop("steam", { x: 0, y: 0, z: 0 }).stop();
      steps(kit, 10);
      kit.setQuality("low");
    }).not.toThrow();
    expect(fx.stats().live).toBe(0);
    kit.dispose();
    expect(kit.geometries.stats().disposed).toBe(geometries.created);
  });

  it("is disposed by the kit", () => {
    const { kit, fx, scene } = setup();
    let disposed = 0;
    meshOf(fx, "puff").addEventListener("dispose", () => (disposed += 1));
    kit.dispose();
    expect(disposed).toBe(1);
    expect(scene.children).not.toContain(fx.root);
  });

  it("allocates no pool arrays, geometries or materials over 1,000 updates of full loops", () => {
    const { kit, fx } = setup();
    for (const kind of FX_LOOP_KINDS) fx.loop(kind, { x: 0, y: 0, z: 0 });
    steps(kit, 120);
    const arrays = PARTICLE_LOOKS.map((look) => [
      meshOf(fx, look).instanceMatrix.array,
      meshOf(fx, look).instanceColor?.array,
    ]);
    const geometries = kit.geometries.stats().created;
    const materials = kit.materials.stats().created;
    steps(kit, 1000);
    expect(
      PARTICLE_LOOKS.map((look) => [
        meshOf(fx, look).instanceMatrix.array,
        meshOf(fx, look).instanceColor?.array,
      ]),
    ).toEqual(arrays);
    PARTICLE_LOOKS.forEach((look, i) => {
      expect(meshOf(fx, look).instanceMatrix.array).toBe(arrays[i]?.[0]);
      expect(meshOf(fx, look).instanceColor?.array).toBe(arrays[i]?.[1]);
    });
    expect(kit.geometries.stats().created).toBe(geometries);
    expect(kit.materials.stats().created).toBe(materials);
  });
});

describe("fxColorFor", () => {
  it("is the cut flesh where an ingredient has one, else its raw colour", () => {
    expect(fxColorFor("carrot")).toBe(FOOD.carrot.flesh);
    expect(fxColorFor("cucumber")).toBe(FOOD.cucumber.flesh);
    expect(fxColorFor("pork")).toBe(FOOD.pork.raw);
    expect(fxColorFor("herbs")).toBe(FOOD.herbs.raw);
  });
});

describe("the random stream", () => {
  it("is createPrng's sequence", () => {
    const state = new Uint32Array(1);
    seedStream(state, 12345);
    const reference = createPrng(12345);
    for (let i = 0; i < 100; i += 1) expect(nextRandom(state)).toBe(reference());
  });
});

function setupBurst(quality: "low" | "high"): number {
  const { fx } = setup(quality);
  fx.burst("confetti", { x: 0, y: 0, z: 0 });
  return fx.stats().live;
}
