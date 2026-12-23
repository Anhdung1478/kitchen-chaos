// The mechanics of a real match in the mounted kitchen: a real server and client (LiveScene) or a
// scripted keyframe, the real renderer, and a list of what the audio bridge is asked for.
import { UPCOMING_LEVELS, type LevelDef } from "@kc/game-content";
import { buildLevel, createRendererKit, type LevelView, type RendererKit } from "@kc/game-renderer";
import { carsAt, walkersAt } from "@kc/game-core";
import { InstancedMesh, Mesh, Scene, Vector3, type Object3D } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isOut } from "../game/coreAdapter";
import type { MatchRuntime, RenderFrame } from "../game/runtime";
import { LEVEL_BALLOONS, LEVEL_QUIET_VOLCANO, LEVEL_STREET } from "../game/testing/levels";
import { LiveScene, type LiveOptions } from "../game/testing/liveScene";
import { makeDelta, makeKeyframe, makePlayerSnap } from "../game/testing/snapshots";
import { PLAYER_FLAG, type EnvSnap } from "../net/protocol";
import { mountKitchen, type Kitchen } from "./KitchenScene";
import { levelLayoutFrom } from "./levelLayout";
import { makeTestRuntime } from "./testing/testRuntime";

const audio = vi.hoisted(() => ({
  loops: [] as [string, string | null][],
  shots: [] as string[],
}));
vi.mock("../game/audioBridge", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../game/audioBridge")>()),
  setLoop: (key: string, name: string | null) => audio.loops.push([key, name]),
  playSound: (name: string) => audio.shots.push(name),
}));

const SINCE = 181;
let kit: RendererKit;
let scene: Scene;
let levelView: LevelView;
let undo: (() => void)[];

beforeEach(() => {
  kit = createRendererKit({ quality: "high" });
  scene = new Scene();
  undo = [];
  audio.loops.length = 0;
  audio.shots.length = 0;
});
afterEach(() => {
  for (const u of undo.reverse()) u();
  kit.dispose();
  vi.restoreAllMocks();
});

function mount(runtime: MatchRuntime): Kitchen {
  levelView = buildLevel(kit, levelLayoutFrom(runtime.level));
  scene.add(levelView.root);
  const kitchen = mountKitchen(kit, scene, runtime, levelView);
  undo.push(
    () => levelView.dispose(),
    () => kitchen.dispose(),
  );
  return kitchen;
}

/** A runtime that joins at `tick` with this in the eruption's snapshot, and frames of it. */
function joinRim(tick: number, snap: Omit<EnvSnap, "id">, level: LevelDef = LEVEL_QUIET_VOLCANO) {
  const players = [makePlayerSnap(0, { x: 250, y: 350 }), makePlayerSnap(1)];
  const env = [{ id: "eruption", ...snap }];
  const rt = makeTestRuntime({ level, keyframe: makeKeyframe(tick, { players, env }) });
  undo.push(() => rt.dispose());
  const kitchen = mount(rt.runtime);
  const frames = (n: number): void => {
    for (let i = 0; i < n; i++) {
      rt.now.t += 1000 / 60;
      kit.update(1 / 60, null);
      kitchen.frame(rt.runtime.frame(rt.now.t), 1 / 60);
    }
  };
  return { rt, kitchen, frames };
}

/** The first of the new stages with this look. */
function realLevel(theme: string): LevelDef {
  const level = UPCOMING_LEVELS.find((l) => l.theme === theme);
  if (level === undefined) throw new Error(theme);
  return level;
}

const count = (name: string) => audio.shots.filter((s) => s === name).length;

describe("a street in a real match", () => {
  it("draws and sounds each car once, 100 ms from the server, and adds no object to the scene", () => {
    const live = new LiveScene({
      level: LEVEL_STREET,
      delay: 6,
      jitter: 2,
      at: { 0: { x: 2.5, y: 4.5 } },
    });
    undo.push(() => live.dispose());
    const kitchen = mount(live.runtime);
    const setCars = vi.spyOn(levelView, "setCars");
    const setWalkers = vi.spyOn(levelView, "setWalkers");
    const setCarWarnings = vi.spyOn(levelView, "setCarWarnings");
    const objects = (): number => {
      let n = 0;
      scene.traverse(() => (n += 1));
      return n;
    };
    const drawn = vi.spyOn(live.runtime, "frame");
    const before = objects();
    let frames = 0;
    let furthest = 0;
    let last: { x: number; y: number } | null = null;
    // Lane 0 starts at SINCE + 360 and 840, lane 1 at 600 and 1080.
    while (live.state.tick < SINCE + 1000) {
      live.tick();
      kitchen.frame(drawn.mock.results.at(-1)?.value as RenderFrame, 1 / 60);
      frames += 1;
      const walker = setWalkers.mock.lastCall?.[0][0];
      if (walker !== undefined && last !== null) {
        const step = Math.hypot(walker.x - last.x, walker.y - last.y);
        if (step < 1) furthest = Math.max(furthest, step);
      }
      last = walker === undefined ? null : { x: walker.x, y: walker.y };
    }
    expect(setCars).toHaveBeenCalledTimes(frames);
    expect(setWalkers).toHaveBeenCalledTimes(frames);
    expect(setCarWarnings).toHaveBeenCalledTimes(frames);
    expect(count("carPass")).toBe(3);
    expect(count("carHorn")).toBe(4); // the fourth car is announced, and not there yet
    expect(count("walkerStep")).toBeGreaterThan(5);
    // Even steps in spite of the jitter: 1.4 tiles a second is 0.023 a frame.
    expect(furthest).toBeLessThan(0.028);
    expect(objects()).toBe(before);
  });

  /** A mounted match on the street, and one frame of it after each of the server's ticks. */
  function liveStreet(opts: Omit<LiveOptions, "level">) {
    const live = new LiveScene({ level: LEVEL_STREET, ...opts });
    undo.push(() => live.dispose());
    const kitchen = mount(live.runtime);
    const drawn = vi.spyOn(live.runtime, "frame");
    const tick = (): void => {
      live.tick();
      kitchen.frame(drawn.mock.results.at(-1)?.value as RenderFrame, 1 / 60);
    };
    return { live, kitchen, tick };
  }

  it("draws every walker and car where the core has it at the runtime's lookTick", () => {
    const { live, tick } = liveStreet({ delay: 6 });
    const setCars = vi.spyOn(levelView, "setCars");
    const setWalkers = vi.spyOn(levelView, "setWalkers");
    const { level, view } = live.runtime;
    const walking = level.def.environment.find((m) => m.id === "walkers")!;
    const driving = level.def.environment.find((m) => m.id === "cars")!;
    let walkers = 0;
    let cars = 0;
    while (live.state.tick < SINCE + 900) {
      tick();
      const at = (id: string) => live.runtime.lookTick - view.env.get(id)!.since;
      // The clock is a rounding error off: not at the very moment at which one comes or goes.
      const count = (off: number) =>
        walkersAt(level, walking, at("walkers") + off).length * 10 +
        carsAt(level, driving, at("cars") + off).length;
      if (count(-1e-6) !== count(1e-6)) continue;
      const place = ({ x, y }: { x: number; y: number }) => [x.toFixed(4), y.toFixed(4)];
      const shownWalkers = setWalkers.mock.lastCall![0].map(place);
      expect(shownWalkers).toEqual(walkersAt(level, walking, at("walkers")).map(place));
      const shownCars = setCars.mock.lastCall![0].map(place);
      expect(shownCars).toEqual(carsAt(level, driving, at("cars")).map(place));
      walkers += shownWalkers.length;
      cars += shownCars.length;
    }
    expect(walkers).toBeGreaterThan(900);
    expect(cars).toBeGreaterThan(200);
  });

  it("leaves everything where it was drawn last when the match ends, on a link of 250 ms", () => {
    const { live, tick } = liveStreet({ delay: 15 });
    const setters = (["setWalkers", "setCars", "setCarWarnings"] as const).map((name) =>
      vi.spyOn(levelView, name),
    );
    while (live.runtime.lookTick < SINCE + 660) tick();
    expect(setters[1]!.mock.lastCall?.[0]).not.toHaveLength(0); // the scooter is on the road
    const before = live.runtime.lookTick;
    live.runtime.onEnd({ reason: "time" } as never);
    for (const s of setters) s.mockClear();
    audio.shots.length = 0;
    tick();
    // The prediction is settled on the last snapshot: the round trip is gone from it.
    expect(live.runtime.lookTick).toBeLessThan(before - 15);
    for (let i = 0; i < 120; i++) tick();
    for (const s of setters) expect(s).not.toHaveBeenCalled();
    expect(audio.shots).toEqual([]);
  });

  it("hears no steps while my chef is knocked out, though a walker is beside it", () => {
    const { live, tick } = liveStreet({ delay: 6, at: { 0: { x: 3.5, y: 4.5 } } });
    while (count("walkerStep") === 0) tick();
    live.player(0).outUntilTick = live.state.tick + 90;
    while (!isOut(live.runtime.view.players.get(0)!)) tick();
    audio.shots.length = 0;
    for (let i = 0; i < 60; i++) tick();
    expect(count("walkerStep")).toBe(0);
    while (isOut(live.runtime.view.players.get(0)!)) tick();
    for (let i = 0; i < 30; i++) tick();
    expect(count("walkerStep")).toBeGreaterThan(0);
  });

  it.each([0, 1] as const)(
    "leaves nothing in the air when a car hits chef %i with a pot",
    (slot) => {
      const { live, kitchen, tick } = liveStreet({
        delay: 6,
        at: { [slot]: { x: 5.5, y: 6.5 } }, // on the road, in the way of the first van
        remote: () => ({}),
      });
      const { state } = live;
      const pot = [...state.items.values()].find((i) => i.def === "pot")!;
      pot.loc = { kind: "held", slot };
      live.player(slot).heldItemId = pot.id;
      const inHands = () => live.runtime.view.heldBy(slot) !== null;
      while (!inHands()) tick();
      tick();
      const root = kitchen.chefs.rig(slot)!.root;
      const at = new Vector3();
      const under = (o: Object3D | null): boolean => o !== null && (o === root || under(o.parent));
      expect(root.visible).toBe(true);
      expect(under(kitchen.items.objectFor(pot.id))).toBe(true);
      let frames = 0;
      while (!isOut(live.runtime.view.players.get(slot)!)) tick();
      while (isOut(live.runtime.view.players.get(slot)!)) {
        expect(root.visible).toBe(false);
        const item = kitchen.items.objectFor(pot.id);
        // From the first frame without the chef the pot is on its way to the floor, or on it.
        expect(under(item)).toBe(false);
        if (frames > 30) expect(item!.getWorldPosition(at).y).toBeLessThan(0.2);
        frames += 1;
        tick();
      }
      expect(frames).toBeGreaterThan(100);
      expect(inHands()).toBe(false);
      expect(root.visible).toBe(true);
    },
  );
});

/** The draw calls under `root` as three would make them, the counting rule of the renderer's budget. */
function draws(root: Object3D): number {
  let n = 0;
  root.traverseVisible((o) => {
    if (o instanceof InstancedMesh ? o.count > 0 : o instanceof Mesh) n += 1;
  });
  return n;
}

describe("the draw calls of a street stage", () => {
  const streets = UPCOMING_LEVELS.filter((l) => l.theme === "busy-street").map((l) => l.id);

  it.each(streets)("on %s are the level's and the chefs' alone, two more at a knock-out", (id) => {
    const level = UPCOMING_LEVELS.find((l) => l.id === id);
    const rt = makeTestRuntime({ level, playerCount: 4 });
    const env = level?.environment.map((m) => ({ id: m.id, phase: 0, since: SINCE }));
    undo.push(() => rt.dispose());
    const kitchen = mount(rt.runtime);
    const slots = [0, 1, 2, 3];
    const flags = (slot: number, out: boolean) =>
      PLAYER_FLAG.connected | (out && slot === 0 ? PLAYER_FLAG.out : 0);
    const step = (tick: number, out = false): void => {
      const players = slots.map((slot) => makePlayerSnap(slot, { flags: flags(slot, out) }));
      rt.now.t += 50;
      rt.runtime.onSnapshot(makeDelta(tick, { players, ...(tick === 3 ? { env } : {}) }));
      kit.update(0.05, null);
      kitchen.frame(rt.runtime.frame(rt.now.t), 0.05);
    };
    const chefs = scene.getObjectByName("kitchen");
    if (chefs === undefined) throw new Error("no kitchen");
    const quiet = draws(levelView.root);
    let most = 0;
    let tick = 0;
    while (tick < 3600) {
      step((tick += 3));
      expect(draws(scene)).toBe(draws(levelView.root) + draws(chefs));
      most = Math.max(most, draws(scene));
    }
    const all = draws(chefs);
    rt.runtime.onEvents([{ e: "knockedOut", slot: 0, x: 450, y: 450 }]);
    step(tick + 3, true);
    expect(draws(kitchen.fx.root)).toBeLessThanOrEqual(2);
    // The chef who is hit takes more away than its stars and its puff add.
    expect(draws(chefs)).toBeLessThan(all - 2);
    // Walkers, cars and lit lamps came and went in the level: 40 to 51 calls in all on these stages.
    expect(most).toBeGreaterThan(quiet + all);
    expect(most).toBeLessThan(60);
  });
});

describe("balloons in a match", () => {
  it("turns every plank from the first frame on", () => {
    const rt = makeTestRuntime({ level: LEVEL_BALLOONS });
    undo.push(() => rt.dispose());
    const kitchen = mount(rt.runtime);
    const setPlanks = vi.spyOn(levelView, "setPlanks");
    kitchen.frame(rt.runtime.frame(rt.now.t), 1 / 60);
    expect(setPlanks).toHaveBeenCalledTimes(1);
    expect(setPlanks.mock.calls[0]?.[0]).toHaveLength(2);
  });

  it("lets the wind blow until the match ends, and not again after it", () => {
    const rt = makeTestRuntime({ level: realLevel("sky-balloons") });
    undo.push(() => rt.dispose());
    const kitchen = mount(rt.runtime);
    const frame = (): void => kitchen.frame(rt.runtime.frame((rt.now.t += 16)), 0.016);
    frame();
    expect(audio.loops).toContainEqual(["wind", "wind"]);
    rt.runtime.onEnd({ reason: "time" } as never);
    audio.loops.length = 0;
    frame();
    for (let i = 0; i < 60; i++) frame();
    expect(audio.loops.filter(([key]) => key === "wind")).toEqual([["wind", null]]);
  });
});

describe("an eruption in a match", () => {
  it("shows, burns and sounds what a player finds who comes back in the middle of it", () => {
    // Phase 2 since tick 1000; two tiles burn, one ember falls on (6, 5) at 1100.
    const { rt, kitchen, frames } = joinRim(1050, {
      phase: 2,
      since: 1000,
      embers: [[6, 5, 1100]],
      fires: [
        [3, 2, 0],
        [4, 2, 0],
      ],
    });
    const setEruption = vi.spyOn(levelView, "setEruption");
    const loop = vi.spyOn(kitchen.fx, "loop");
    frames(1);
    const pose = setEruption.mock.lastCall?.[0];
    expect(pose?.fires).toMatchObject([
      { x: 3, y: 2 },
      { x: 4, y: 2 },
    ]);
    expect(pose?.shadows).toHaveLength(1);
    expect(pose?.rumble).toBe(0);
    expect(loop.mock.calls.filter(([kind]) => kind === "flames")).toHaveLength(2);
    expect(audio.loops).toEqual([
      ["floorfire:3,2", "fire"],
      ["floorfire:4,2", "fire"],
    ]);
    // The five sounds of the events are the audio's own.
    rt.runtime.onEvents([{ e: "rumble" }, { e: "emberLanded", x: 6, y: 5 }]);
    frames(5);
    expect(audio.shots).toEqual([]);
    audio.loops.length = 0;
    kitchen.dispose();
    expect(audio.loops).toEqual([
      ["floorfire:3,2", null],
      ["floorfire:4,2", null],
    ]);
  });

  it("puts out the flames and the sound of a tile with the snapshot that says so", () => {
    const { rt, kitchen, frames } = joinRim(1050, { phase: 0, since: 1000, fires: [[3, 2, 0]] });
    const loop = vi.spyOn(kitchen.fx, "loop");
    frames(1);
    const handle = loop.mock.results[0]?.value as { active: boolean };
    expect(handle.active).toBe(true);
    rt.runtime.onSnapshot(
      makeDelta(1053, {
        players: [makePlayerSnap(0, { x: 250, y: 350 }), makePlayerSnap(1)],
        env: [{ id: "eruption", phase: 0, since: 1000 }],
      }),
    );
    frames(1);
    expect(handle.active).toBe(false);
    expect(audio.loops.at(-1)).toEqual(["floorfire:3,2", null]);
  });

  it("keeps the sound of its fires while my chef is knocked out", () => {
    const { rt, frames } = joinRim(1050, { phase: 0, since: 1000, fires: [[3, 2, 0]] });
    frames(1);
    const flags = PLAYER_FLAG.connected | PLAYER_FLAG.out;
    rt.runtime.onSnapshot(
      makeDelta(1053, { players: [makePlayerSnap(0, { flags }), makePlayerSnap(1)] }),
    );
    audio.loops.length = 0;
    frames(3);
    expect(audio.loops).toEqual([]);
  });

  it.each([
    [false, "hop"],
    [true, "lie still"],
  ])("with reduced motion %s: the glow swells and the loose stones %s", (reduced) => {
    kit.setReducedMotion(reduced);
    const { frames } = joinRim(1000, { phase: 1, since: 1000 }, realLevel("volcano-rim"));
    const setEruption = vi.spyOn(levelView, "setEruption");
    const stones = levelView.root.getObjectByName("env-stones");
    if (!(stones instanceof InstancedMesh)) throw new Error("no loose stones");
    const seen = new Set<string>();
    for (let i = 0; i < 90; i++) {
      frames(1);
      seen.add(Array.from(stones.instanceMatrix.array).join());
    }
    expect(setEruption.mock.lastCall?.[0].rumble).toBe(1);
    if (reduced) expect(seen.size).toBe(1);
    else expect(seen.size).toBeGreaterThan(20);
  });
});

describe("a kitchen of the first chapters", () => {
  it("has none of this: no setter is called and no loop asked for", () => {
    const rt = makeTestRuntime();
    undo.push(() => rt.dispose());
    const kitchen = mount(rt.runtime);
    const setters = (
      ["setWalkers", "setCars", "setCarWarnings", "setPlanks", "setEruption"] as const
    ).map((name) => vi.spyOn(levelView, name));
    for (let i = 0; i < 60; i++) kitchen.frame(rt.runtime.frame((rt.now.t += 16)), 0.016);
    for (const s of setters) expect(s).not.toHaveBeenCalled();
    expect(audio.loops).toEqual([]);
  });
});

/** Every mesh a level of the theme has before its first frame, hidden ones too. */
function materialsOf(root: Object3D): Set<unknown> {
  const out = new Set<unknown>();
  root.traverse((o) => {
    if (o instanceof Mesh) for (const m of [o.material].flat() as unknown[]) out.add(m);
  });
  return out;
}

describe("the shader warm-up", () => {
  // gl.compile and the shadow pass walk the scene with traverse, hidden objects too: a material that
  // is there before the first frame is compiled by them (ShaderWarmupPrograms.ts).
  it.each(["busy-street", "sky-balloons", "volcano-rim"])(
    "finds every material that a whole match of %s draws with",
    (theme) => {
      const level = realLevel(theme);
      const rt = makeTestRuntime({ level });
      const clocks = level.environment.map((m) => ({ id: m.id, phase: 0, since: SINCE }));
      undo.push(() => rt.dispose());
      const kitchen = mount(rt.runtime);
      const before = materialsOf(scene);
      const drawn = materialsOf(scene);
      const players = [makePlayerSnap(0), makePlayerSnap(1)];
      const embers: [number, number, number][] = [[3, 3, 800]];
      for (let t = 3; t < 2400; t += 3) {
        const phase = t < 500 ? 0 : t < 680 ? 1 : t < 900 ? 2 : 0;
        const since = t < 500 ? SINCE : t < 680 ? 500 : t < 900 ? 680 : 900;
        const eruption: EnvSnap = { id: "eruption", phase, since };
        if (phase === 2) eruption.embers = embers;
        if (t > 800 && t < 1500) eruption.fires = [[3, 3, 0]];
        const env = theme === "volcano-rim" ? [eruption] : t === 3 ? clocks : [];
        rt.now.t += 50;
        rt.runtime.onSnapshot(makeDelta(t, { players, env }));
        kit.update(0.05, null);
        kitchen.frame(rt.runtime.frame(rt.now.t), 0.05);
        if (t % 6 === 0) for (const m of materialsOf(scene)) drawn.add(m);
      }
      expect([...drawn].filter((m) => !before.has(m))).toEqual([]);
      expect(before.size).toBeGreaterThan(5);
    },
  );
});
