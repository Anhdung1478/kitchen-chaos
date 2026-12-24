import {
  Group,
  InstancedMesh,
  type Mesh,
  Raycaster,
  Scene,
  ShaderMaterial,
  Vector3,
  type Material,
} from "three";
import { describe, expect, it } from "vitest";
import { linearRgb, triangleCount } from "../geometry";
import { createRendererKit, type RendererKit } from "../kit";
import { instancedMaterial } from "../materials";
import { setModelMeta } from "../meta";
import { createPrng } from "../prng";
import { createSmokeWisp } from "../props/smoke-wisp";
import { CAMERA_ELEVATION_DEG } from "../scene/camera";
import { FOOD } from "../style/palette";
import { HAZE_FORWARD } from "./looks";
import { FLAME, LEAN_FROM, MAX_FIRES, TONGUES, tongueGeometry } from "./flames";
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

/** A particle look, or the flames, which are drawn by a mesh of their own. */
type Drawn = ParticleLook | "flame";
const ALL_DRAWN: readonly Drawn[] = [...PARTICLE_LOOKS, "flame"];

function meshOf(fx: FxSystem, look: Drawn): InstancedMesh {
  const mesh = fx.root.getObjectByName(`fx-${look}`);
  if (!(mesh instanceof InstancedMesh)) throw new Error(`no mesh for ${look}`);
  return mesh;
}

/** Live instances of one look: [m0..m15, r, g, b] per live slot. */
function liveInstances(fx: FxSystem, look: Drawn): number[][] {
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
  return ALL_DRAWN.flatMap((look) => {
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
  it("draws with exactly 7 instanced meshes, one per look and one of flames, whatever is alive, and a hidden wisp", () => {
    const { kit, fx } = setup();
    const meshes = (): InstancedMesh[] =>
      fx.root.children.filter((c): c is InstancedMesh => c instanceof InstancedMesh);
    expect(meshes()).toHaveLength(7);
    // The wisp of burnt food, never shown: its shader is compiled with the scene, not when the first food burns.
    const rest = fx.root.children.filter((c) => !(c instanceof InstancedMesh));
    expect(rest).toHaveLength(1);
    expect(rest[0]?.visible).toBe(false);
    const burnt = createSmokeWisp(kit.materials, kit.geometries);
    expect((rest[0] as Mesh).material).toBe(burnt.material);
    for (const kind of FX_BURST_KINDS) fx.burst(kind, { x: 0, y: 0, z: 0 });
    for (const kind of FX_LOOP_KINDS) fx.loop(kind, { x: 1, y: 0, z: 0 });
    steps(kit, 60);
    expect(fx.root.children).toHaveLength(8);
    expect(rest[0]?.visible).toBe(false);
    expect(fx.stats().drawCalls).toBe(7);
    for (const mesh of meshes()) {
      expect(mesh.castShadow).toBe(false);
      expect(mesh.frustumCulled).toBe(false);
    }
  });

  it("reports live particles, total capacity and at most 7 draw calls", () => {
    const { fx } = setup();
    const flames = meshOf(fx, "flame").instanceMatrix.count;
    const capacity = PARTICLE_LOOKS.reduce((sum, look) => sum + LOOK_CAPACITY[look], flames);
    expect(capacity).toBe(1824);
    expect(fx.stats()).toEqual({ live: 0, capacity, drawCalls: 7 });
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
    expect(meshOf(fx, "flame").material).toBe(
      instancedMaterial(kit.materials, kit.materials.unlit),
    );
    expect(meshOf(fx, "drop").material).toBe(variant(kit.materials.glossy));
    // The haze: see-through and writing no depth, or steam would cut holes in what is drawn after it.
    const haze = meshOf(fx, "haze").material;
    expect(haze).toBe(variant(kit.materials.custom("fx-haze", () => kit.materials.unlit)));
    if (!(haze instanceof ShaderMaterial)) throw new Error("the haze has a shader of its own");
    expect(haze).toMatchObject({ transparent: true, depthWrite: false, depthTest: true });
    // Its shader draws the unit ball on a square that reaches from -1 to 1 in x and y.
    const square = meshOf(fx, "haze").geometry;
    expect(triangleCount(square)).toBe(2);
    expect(square.boundingBox?.min.toArray()).toEqual([-1, -1, 0]);
    expect(square.boundingBox?.max.toArray()).toEqual([1, 1, 0]);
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

  it("runs a steam loop at 8 per second; after stop, live particles finish", () => {
    const { kit, fx } = setup();
    const handle = fx.loop("steam", new Vector3(0, 0, 0));
    expect(handle.kind).toBe("steam");
    expect(handle.active).toBe(true);
    // A birth is a slot going from a zero matrix to a live one (slots are reused only once dead).
    const mesh = meshOf(fx, "haze");
    const wasLive = new Uint8Array(LOOK_CAPACITY.haze);
    let births = 0;
    for (let frame = 0; frame < 120; frame += 1) {
      kit.update(FRAME, null);
      for (let i = 0; i < LOOK_CAPACITY.haze; i += 1) {
        const isLive = mesh.instanceMatrix.array[i * 16 + 15] === 1 ? 1 : 0;
        if (isLive === 1 && wasLive[i] === 0) births += 1;
        wasLive[i] = isLive;
      }
    }
    expect(births).toBeGreaterThanOrEqual(15);
    expect(births).toBeLessThanOrEqual(17);
    handle.stop();
    expect(handle.active).toBe(false);
    steps(kit, 1);
    expect(fx.stats().live).toBeGreaterThan(0); // no pop
    steps(kit, 80); // longer than any wisp lives
    expect(fx.stats().live).toBe(0);
    handle.stop();
    expect(handle.active).toBe(false);
  });

  it("scales a loop's rate by intensity and quality", () => {
    const count = (quality: "low" | "high", intensity: number): number => {
      const { kit, fx } = setup(quality);
      fx.loop("steam", { x: 0, y: 0, z: 0 }).setIntensity(intensity);
      steps(kit, 46); // 0.77 s, shorter than the shortest life
      return fx.stats().live;
    };
    expect(count("high", 1)).toBe(6); // 8 a second
    expect(count("high", 0.5)).toBe(3);
    expect(count("high", 0)).toBe(0);
    expect(count("high", 7)).toBe(6); // clamped to 1
    expect(count("low", 1)).toBe(4); // 8 × the floor of 0.75 = 6 per second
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
    const still = liveInstances(run(false), "haze");
    const moved = liveInstances(run(true), "haze");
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
    const [first] = liveInstances(fx, "haze");
    // On the back half (world -z) of the steam's circle of 0.36 round the anchor, and its drift over a fraction of a
    // second.
    const dx = (first?.[12] ?? 0) - 2;
    const dz = (first?.[14] ?? 0) - 2.5;
    expect(dz).toBeLessThan(0);
    expect(Math.abs(Math.hypot(dx, dz) - 0.36)).toBeLessThan(0.05);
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
    fx.loop("flames", pot);
    steps(kit, 30);
    // (1, 0, 0) scaled by 0.65 and turned a quarter about y: (0, 0, -0.65), from (1, 0.5, 0). The ring keeps its size.
    const flames = liveInstances(fx, "flame");
    expect(flames).toHaveLength(TONGUES);
    for (const [i, p] of flames.entries()) {
      const radius = Math.hypot((p[12] ?? 0) - 1, (p[14] ?? 0) + 0.65);
      if (i === 0) expect(radius).toBeCloseTo(0, 5);
      else expect(Math.abs(radius - FLAME.ring)).toBeLessThan(0.03);
      expect(p[13]).toBeCloseTo(0.5, 5);
    }
  });

  /** Height of each tongue of the only fire: the length of its up axis. */
  const heights = (fx: FxSystem): number[] =>
    liveInstances(fx, "flame").map((p) => Math.hypot(p[4] ?? 0, p[5] ?? 0, p[6] ?? 0));
  /** How far each tongue leans off upright, in degrees. */
  const tilts = (fx: FxSystem): number[] =>
    liveInstances(fx, "flame").map(
      (p) => (Math.atan2(Math.hypot(p[4] ?? 0, p[6] ?? 0), p[5] ?? 0) * 180) / Math.PI,
    );

  it("burns as five swaying tongues, the tallest in the middle, another outline every 100 ms", () => {
    const { kit, fx } = setup();
    fx.loop("flames", { x: 0, y: 0, z: 0 });
    steps(kit, 30);
    const range = FLAME.stretch + 1e-6;
    const seen: number[][] = [];
    for (let frame = 0; frame < 120; frame += 1) {
      steps(kit, 1);
      const now = heights(fx);
      expect(now).toHaveLength(TONGUES);
      expect(Math.abs((now[0] ?? 0) / FLAME.middle - 1)).toBeLessThanOrEqual(range);
      for (const h of now.slice(1)) {
        expect(h).toBeGreaterThanOrEqual(FLAME.outer[0] * (1 - range));
        expect(h).toBeLessThanOrEqual(FLAME.outer[1] * (1 + range));
      }
      for (const tilt of tilts(fx)) expect(tilt).toBeLessThanOrEqual(8 + 1e-3);
      if (frame % 6 === 0) seen.push([...now, ...tilts(fx)]);
    }
    for (let i = 1; i < seen.length; i += 1) {
      const moved = (seen[i] ?? []).map((v, k) => Math.abs(v - (seen[i - 1]?.[k] ?? 0)));
      expect(Math.max(...moved.slice(TONGUES))).toBeGreaterThan(1);
    }
  });

  it("holds the flames still at full height under reduced motion, without sparks but with smoke", () => {
    const { kit, fx } = setup();
    kit.setReducedMotion(true);
    fx.loop("flames", { x: 0, y: 0, z: 0 });
    steps(kit, 30);
    const still = liveInstances(fx, "flame");
    expect(heights(fx)[0]).toBeCloseTo(FLAME.middle, 5);
    for (const tilt of tilts(fx)) expect(tilt).toBeCloseTo(0, 5);
    steps(kit, 90);
    expect(liveInstances(fx, "flame")).toEqual(still);
    expect(liveInstances(fx, "spark")).toHaveLength(0);
    expect(liveInstances(fx, "haze").length).toBeGreaterThan(0);
  });

  it("draws many fires with leaner tongues of the same outline, and at most 64", () => {
    const { kit, fx } = setup();
    const loops = Array.from({ length: LEAN_FROM }, (_, i) =>
      fx.loop("flames", { x: i, y: 0, z: 0 }),
    );
    steps(kit, 30);
    const mesh = meshOf(fx, "flame");
    expect(triangleCount(mesh.geometry)).toBe(144);
    const last = fx.loop("flames", { x: 9, y: 0, z: 0 });
    steps(kit, 30);
    expect(triangleCount(mesh.geometry)).toBe(60);
    last.stop();
    steps(kit, 30);
    expect(triangleCount(mesh.geometry)).toBe(144);
    for (const loop of loops) loop.stop();
    for (let i = 0; i < MAX_FIRES + 6; i += 1) fx.loop("flames", { x: i, y: 0, z: 2 });
    steps(kit, 30);
    expect(mesh.count).toBe(MAX_FIRES * TONGUES);

    // The same outline: every side of the two within 0.07 of a tongue's height.
    const box = (sides: readonly [number, number]) => {
      const geometry = tongueGeometry(sides);
      geometry.computeBoundingBox();
      return geometry.boundingBox;
    };
    const fine = box([9, 9]);
    const lean = box([6, 6]);
    for (const axis of ["x", "y", "z"] as const) {
      expect(Math.abs((fine?.min[axis] ?? 0) - (lean?.min[axis] ?? 1))).toBeLessThan(0.07);
      expect(Math.abs((fine?.max[axis] ?? 0) - (lean?.max[axis] ?? 1))).toBeLessThan(0.07);
    }
  });

  it("lets a fire die down where it stood when its loop stops or its object goes", () => {
    const { kit, fx, scene } = setup();
    const stove = new Group();
    stove.position.set(3, 1, 2);
    scene.add(stove);
    const handle = fx.loop("flames", stove);
    steps(kit, 60);
    scene.remove(stove);
    steps(kit, 1);
    expect(handle.active).toBe(false);
    const [middle] = liveInstances(fx, "flame");
    expect(middle?.slice(12, 15)).toEqual([3, 1, 2]);
    steps(kit, 30);
    expect(liveInstances(fx, "flame")).toHaveLength(0);
  });

  /** Up in the picture: how high a point is seen above the origin by the game's camera, in tiles. */
  const seenAt = (y: number, z: number): number => {
    const elevation = (CAMERA_ELEVATION_DEG * Math.PI) / 180;
    return y * Math.cos(elevation) - z * Math.sin(elevation);
  };

  it("keeps the steam of a grill and the warning smoke off the food on the heat", () => {
    // Every wisp whole, not its middle alone: its lower edge is never seen below the middle of the station.
    const limits = [
      ["grillSteam", 0.35],
      ["smoke", 0.8],
    ] as const;
    for (const [kind, opacity] of limits) {
      const { kit, fx } = setup();
      fx.loop(kind, { x: 0, y: 0, z: 0 });
      let seen = 0;
      for (let frame = 0; frame < 180; frame += 1) {
        steps(kit, 1);
        for (const p of liveInstances(fx, "haze")) {
          seen += 1;
          expect(p[3], kind).toBeLessThanOrEqual(opacity + 1e-6);
          const radius = Math.hypot(p[4] ?? 0, p[5] ?? 0, p[6] ?? 0);
          expect(seenAt(p[13] ?? 0, p[14] ?? 0) - radius, kind).toBeGreaterThan(0);
        }
      }
      expect(seen).toBeGreaterThan(100);
      expect(liveInstances(fx, "puff"), kind).toHaveLength(0);
    }
  });

  it("lets steam hide neither the food in the pot nor what is held or lies behind the stove", () => {
    // Two pots at work side by side, seen by the game's camera. How much of a place is covered: every wisp over it
    // counted, each as dense there as the haze's shader draws it, averaged over a disc the size of the food.
    const { kit, fx } = setup();
    for (const x of [0, 1]) fx.loop("steam", { x, y: 0, z: 0 });
    const cover = (wisps: readonly number[][], x: number, up: number, size: number): number => {
      let sum = 0;
      let points = 0;
      for (let i = -2; i <= 2; i += 1)
        for (let j = -2; j <= 2; j += 1) {
          if (i * i + j * j > 4) continue;
          let clear = 1;
          for (const p of wisps) {
            const radius = Math.hypot(p[4] ?? 0, p[5] ?? 0, p[6] ?? 0);
            const dx = x + (i * size) / 2 - (p[12] ?? 0);
            const dy = up + (j * size) / 2 - seenAt(p[13] ?? 0, p[14] ?? 0);
            const facing = Math.sqrt(Math.max(0, 1 - (dx * dx + dy * dy) / (radius * radius)));
            clear *= 1 - (p[3] ?? 0) * facing * facing * (3 - 2 * facing);
          }
          sum += 1 - clear;
          points += 1;
        }
      return sum / points;
    };
    // What is held behind may be covered up to half for a moment and three tenths on average, no more. The worst place
    // is 0.35 to the side, in the middle of a plume. In a real match on the Night Market's island of four stoves, with
    // sliced beef held just there, the steam lies as a thin veil over a part of it at a time: its red and its slices
    // can be told in every frame.
    // Heights from the stove's top (0.8): the pot's food 0.1 above it; food held by a chef who faces the stove from
    // behind, 0.1 below it and 0.3 back, straight behind a pot or on to the middle between two; food on a counter
    // one tile behind.
    const places = [
      { what: "in the pot", x: 0, up: seenAt(0.1, 0), size: 0.2, mean: 0.02, most: 0.1 },
      ...[0, 0.25, 0.35, 0.5].map((x) => ({
        what: `held behind, ${x} to the side`,
        x,
        up: seenAt(-0.1, -0.4),
        size: 0.18,
        mean: 0.3,
        most: 0.5,
      })),
      { what: "on a counter", x: 0, up: seenAt(-0.1, -1), size: 0.2, mean: 0.02, most: 0.1 },
    ];
    const sums = places.map(() => 0);
    let beside = 0;
    steps(kit, 90);
    const samples = 400;
    for (let i = 0; i < samples; i += 1) {
      steps(kit, 4);
      const wisps = liveInstances(fx, "haze");
      places.forEach((place, k) => {
        const covered = cover(wisps, place.x, place.up, place.size);
        expect(covered, place.what).toBeLessThan(place.most);
        sums[k] = (sums[k] ?? 0) + covered / samples;
      });
      // Beside the ring on the free side of the first pot the steam is there to be seen.
      beside += cover(wisps, -0.38, 0.25, 0.1) / samples;
    }
    places.forEach((place, k) => expect(sums[k], place.what).toBeLessThan(place.mean));
    expect(beside).toBeGreaterThan(0.2);
  });

  it("draws steam and warning smoke clear of the vessels they rise from, whose lid and handles would cut them", () => {
    const elevation = (CAMERA_ELEVATION_DEG * Math.PI) / 180;
    const toCamera = new Vector3(0, Math.sin(elevation), Math.cos(elevation));
    const up = new Vector3(0, Math.cos(elevation), -Math.sin(elevation));
    const away = toCamera.clone().negate();
    const point = new Vector3();
    const ray = new Raycaster();
    let behind = 0;
    for (const key of ["cookware:steamer", "cookware:pot"] as const)
      for (const kind of ["steam", "smoke"] as const) {
        const { kit, fx } = setup();
        // Two stoves side by side: the vessels stand on their tops, the effects start at their fx anchor.
        const vessels = [0, 1].map((x) => {
          const vessel = kit.registry.createSync(key);
          vessel.position.set(x, 0.66, 0);
          vessel.updateMatrixWorld(true);
          fx.loop(kind, { x, y: 0.8, z: 0 });
          return vessel;
        });
        steps(kit, 60);
        for (let i = 0; i < 12; i += 1) {
          steps(kit, 7);
          for (const p of liveInstances(fx, "haze")) {
            const radius = Math.hypot(p[4] ?? 0, p[5] ?? 0, p[6] ?? 0);
            for (let u = -2; u <= 2; u += 1)
              for (let v = -2; v <= 2; v += 1) {
                if (u * u + v * v > 5) continue;
                point.set(p[12] ?? 0, p[13] ?? 0, p[14] ?? 0);
                point.x += u * radius * 0.4;
                point.addScaledVector(up, v * radius * 0.4).addScaledVector(toCamera, 10);
                ray.set(point, away);
                const hit = ray.intersectObjects(vessels, true)[0];
                if (!hit) continue;
                // How far the vessel stands in front of the wisp's middle.
                const inFront = 10 - hit.distance;
                expect(inFront, `${key} ${kind}`).toBeLessThan(HAZE_FORWARD);
                if (inFront > 0) behind += 1;
              }
          }
        }
      }
    // Without the step towards the camera the vessels would cut some of them.
    expect(behind).toBeGreaterThan(5);
  });

  it("brings steam and warning smoke out in front of an awning over the back row", () => {
    // The Night Market's awning: 1.4 high at its front edge, 0.05 behind the middle of the station, whose top is at 0.8.
    for (const kind of ["steam", "smoke"] as const) {
      const { kit, fx } = setup();
      fx.loop(kind, { x: 0, y: 0.8, z: 0 });
      let seen = 0;
      for (let frame = 0; frame < 180; frame += 1) {
        steps(kit, 1);
        for (const p of liveInstances(fx, "haze"))
          if ((p[13] ?? 0) > 1.7 && (p[14] ?? 0) > -0.05) seen += 1;
      }
      expect(seen, kind).toBeGreaterThan(30);
    }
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

  it("keeps fire, smoke, steam and the extinguishing cloud thick at low quality", () => {
    const steady = (quality: "low" | "high", kind: "flames" | "smoke" | "steam"): FxSystem => {
      const { kit, fx } = setup(quality);
      fx.loop(kind, { x: 0, y: 0, z: 0 });
      steps(kit, 180);
      return fx;
    };
    expect(liveInstances(steady("low", "flames"), "flame")).toHaveLength(TONGUES);
    // 3 puffs a second living 0.9 s; the 0.75 floor keeps 2 of them.
    expect(liveInstances(steady("low", "smoke"), "haze").length).toBeGreaterThanOrEqual(2);
    // 6 wisps a second living 0.8 s or more.
    expect(liveInstances(steady("low", "steam"), "haze").length).toBeGreaterThanOrEqual(4);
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
    for (const p of liveInstances(fx, "haze")) expect(p[12]).toBeGreaterThan(4.5);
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
      for (const look of ["spark", "puff", "haze"] as const) {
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
    for (const look of ALL_DRAWN) {
      meshOf(fx, look).addEventListener("dispose", () => disposed.push(look));
    }
    const geometries = kit.geometries.stats();
    const materials = kit.materials.stats();
    fx.dispose();
    expect(disposed.sort()).toEqual([...ALL_DRAWN].sort());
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
