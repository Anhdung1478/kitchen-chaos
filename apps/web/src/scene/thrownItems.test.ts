// A thrown item in the real kitchen scene, from one chef's hands to where it ends up, on the real
// simulation: it is never in two places, never left behind and never out of sight.
import { buildLevel, createRendererKit, type LevelView, type RendererKit } from "@kc/game-renderer";
import { Scene, Vector3, type Object3D } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThrowScene, type Stand } from "../game/testing/throwScene";
import { FLOOR_ITEM_Y, FLY_Y } from "./coords";
import { mountKitchen, type Kitchen } from "./KitchenScene";
import { levelLayoutFrom } from "./levelLayout";

let kit: RendererKit;
let level: LevelView | null = null;
let kitchen: Kitchen | null = null;
let game: ThrowScene | null = null;

beforeEach(() => {
  kit = createRendererKit();
});
afterEach(() => {
  kitchen?.dispose();
  level?.dispose();
  game?.dispose();
  kit.dispose();
  kitchen = level = game = null;
  vi.restoreAllMocks();
});

function open(
  levelId?: string,
  mine: 0 | 1 = 0,
): { game: ThrowScene; kitchen: Kitchen; level: LevelView } {
  const scene = new Scene();
  game = new ThrowScene({ mine, ...(levelId === undefined ? {} : { levelId }) });
  level = buildLevel(kit, levelLayoutFrom(game.runtime.level));
  scene.add(level.root);
  kitchen = mountKitchen(kit, scene, game.runtime, level);
  return { game, kitchen, level };
}

/** Throws from slot 0; the item's world position and the owner of its holder after every frame. */
function throwAndWatch(g: ThrowScene, k: Kitchen, id: number, ticks = 70) {
  const out: { at: Vector3 | null; inHandsOf: number | null }[] = [];
  for (let i = 0; i < ticks; i++) {
    const frame = g.tick(i === 0 ? { 0: { throw: true } } : {});
    k.frame(frame, 1 / 60);
    const holder = k.items.objectFor(id);
    let inHandsOf: number | null = null;
    for (const slot of [0, 1]) {
      const rig = k.chefs.rig(slot);
      holder?.traverseAncestors((o) => {
        if (o === rig?.root) inHandsOf = slot;
      });
    }
    const shown = holder !== null && holder.parent !== null && holder.visible;
    out.push({ at: shown ? holder.getWorldPosition(new Vector3()) : null, inHandsOf });
  }
  return out;
}

function flat(a: Vector3, b: Vector3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

describe("a thrown item in the scene", () => {
  it("stays in the hands until it leaves them, then flies to the counter without a jump", () => {
    const { game: g, kitchen: k, level: l } = open();
    const id = g.takeFromCrate(0);
    g.stand(0, { x: 8.5, y: 2.5, facing: 0 });
    for (let i = 0; i < 10; i++) k.frame(g.tick(), 1 / 60);
    const seen = throwAndWatch(g, k, id);
    expect(seen.every((s) => s.at !== null)).toBe(true);
    const leaves = seen.findIndex((s) => s.inHandsOf === null);
    expect(leaves).toBeGreaterThan(3);
    expect(leaves).toBeLessThanOrEqual(9);
    expect(seen.slice(0, leaves).every((s) => s.inHandsOf === 0)).toBe(true);
    for (let i = leaves + 1; i < seen.length; i++) {
      expect(flat(seen[i]!.at!, seen[i - 1]!.at!), `frame ${i}`).toBeLessThan(0.17);
    }
    const loc = g.runtime.view.items.get(id)?.loc;
    if (loc?.t !== "station") throw new Error(`landed ${loc?.t}`);
    expect(seen.at(-1)!.at!.distanceTo(l.itemAnchor(loc.id, new Vector3()))).toBeLessThan(1e-6);
  });

  it("is in the catcher's hands at the end, and in nobody's before it is there", () => {
    const { game: g, kitchen: k } = open();
    const id = g.takeFromCrate(0);
    g.stand(0, { x: 4.5, y: 2.5, facing: 0 });
    g.stand(1, { x: 8.5, y: 2.5, facing: 128 });
    const seen = throwAndWatch(g, k, id);
    const owners = seen.map((s) => s.inHandsOf).filter((o, i, all) => i === 0 || o !== all[i - 1]);
    expect(owners).toEqual([0, null, 1]);
    const caught = seen.findIndex((s) => s.inHandsOf === 1);
    expect(flat(seen[caught]!.at!, seen[caught - 1]!.at!)).toBeLessThan(0.3);
  });

  it("thrown over the water at nothing, it hops to a counter in one arc and lies there", () => {
    const { game: g, kitchen: k, level: l } = open("floating-restaurant");
    const id = g.takeFromCrate(0);
    g.stand(0, { x: 5.5, y: 3.5, facing: 0 });
    g.stand(1, { x: 14.5, y: 7.5, facing: 0 });
    const seen = throwAndWatch(g, k, id, 90);
    const loc = g.runtime.view.items.get(id)?.loc;
    if (loc?.t !== "station") throw new Error(`landed ${loc?.t}`);
    expect(g.runtime.level.stations[loc.id - 1]?.type).toBe("counter");
    expect(seen.at(-1)!.at!.distanceTo(l.itemAnchor(loc.id, new Vector3()))).toBeLessThan(1e-6);
    expect(Math.max(...seen.map((s) => s.at!.y))).toBeGreaterThan(FLY_Y + 0.3);
    const leaves = seen.findIndex((s) => s.inHandsOf === null);
    for (let i = leaves + 1; i < seen.length; i++) {
      expect(flat(seen[i]!.at!, seen[i - 1]!.at!), `frame ${i}`).toBeLessThan(0.4);
    }
  });

  it("with no free counter it falls into the water and is then gone from the scene", () => {
    const { game: g, kitchen: k } = open("floating-restaurant");
    for (const st of g.state.level.stations) {
      if (st.type === "counter") st.fire = { spreadTicks: 0, sprayTicks: 0 };
    }
    const id = g.takeFromCrate(0);
    g.stand(0, { x: 6.4, y: 2.36, facing: 46 });
    const seen = throwAndWatch(g, k, id);
    expect(k.items.objectFor(id)).toBeNull();
    const last = seen.findLast((s) => s.at !== null)!.at!;
    expect(last.y).toBeLessThan(FLOOR_ITEM_Y + 0.45);
  });

  it("is not lost when no frame was drawn during its flight (a hidden tab)", () => {
    const { game: g, kitchen: k, level: l } = open("floating-restaurant");
    const id = g.takeFromCrate(0);
    g.stand(0, { x: 6.4, y: 2.36, facing: 46 });
    g.tick({ 0: { throw: true } });
    let frame = g.tick();
    for (let i = 0; i < 80; i++) frame = g.tick();
    k.frame(frame, 1 / 60);
    const loc = g.runtime.view.items.get(id)?.loc;
    if (loc?.t !== "station") throw new Error(`landed ${loc?.t}`);
    const at = k.items.objectFor(id)!.getWorldPosition(new Vector3());
    expect(at.distanceTo(l.itemAnchor(loc.id, new Vector3()))).toBeLessThan(1e-6);
  });

  /** A chef touching the station of that type, facing it: the flight is over in three ticks. */
  function against(g: ThrowScene, type: string): { stand: Stand; id: number } {
    const { stations, stationIdAt, tiles, width } = g.runtime.level;
    for (const s of stations.filter((x) => x.type === type)) {
      for (const [dx, dy, facing] of [
        [-1, 0, 0],
        [0, -1, 64],
        [1, 0, 128],
        [0, 1, 192],
      ] as const) {
        const i = (s.y + dy) * width + s.x + dx;
        if (stationIdAt[i] !== 0 || tiles[i] !== "floor") continue;
        const stand = { x: s.x + 0.5 + dx * 0.86, y: s.y + 0.5 + dy * 0.86, facing };
        return { stand, id: s.id };
      }
    }
    throw new Error(`nobody can stand at the ${type}`);
  }

  const TOUCHED = [
    "trash",
    "stove",
    "serving-window",
    "sink",
    "counter",
    "board",
    "full counter",
    "chef",
  ];
  const CASES = TOUCHED.flatMap((what) =>
    [0, 1, 2].flatMap((phase) => ([0, 1] as const).map((mine) => ({ what, phase, mine }))),
  );
  it.each(CASES)(
    "thrown right up against a $what, $phase ticks after a snapshot, seen by slot $mine: it leaves the hands and arrives",
    ({ what, phase, mine }) => {
      const { game: g, kitchen: k, level: l } = open(undefined, mine);
      const id = g.takeFromCrate(0);
      if (what === "chef") {
        g.stand(0, { x: 4.5, y: 2.5, facing: 0 });
        g.stand(1, { x: 5.2, y: 2.5, facing: 128 });
      } else {
        const { stand, id: at } = against(g, what === "full counter" ? "counter" : what);
        g.stand(0, stand);
        g.stand(1, { x: 10.5, y: 6.5, facing: 0 });
        // On fire it takes nothing, as a full one.
        const s = g.state.level.stations[at - 1]!;
        if (what === "full counter") s.fire = { spreadTicks: 0, sprayTicks: 0 };
      }
      for (let i = 0; i < 12 || g.state.tick % 3 !== phase; i++) k.frame(g.tick(), 1 / 60);
      const seen = throwAndWatch(g, k, id);
      const air = seen.flatMap((s, i) => (s.inHandsOf === null && s.at !== null ? [i] : []));
      const loc = g.runtime.view.items.get(id)?.loc;
      expect(loc?.t).toBe(what === "chef" ? "held" : "station");
      if (loc?.t === "station") {
        const end = l.itemAnchor(loc.id, new Vector3());
        const first = seen.findIndex((s) => s.at !== null && s.at.distanceTo(end) < 1e-6);
        const way = air.filter((i) => i < first);
        expect(way.length).toBeGreaterThanOrEqual(5);
        expect(seen.at(-1)!.at!.distanceTo(end)).toBeLessThan(1e-6);
      } else {
        expect(air.length).toBeGreaterThanOrEqual(5);
        expect(seen.at(-1)!.inHandsOf).toBe(1);
      }
      expect(seen.every((s) => s.at !== null)).toBe(true);
      for (let i = 1; i < seen.length; i++) {
        expect(flat(seen[i]!.at!, seen[i - 1]!.at!), `frame ${i}`).toBeLessThan(0.5);
      }
    },
  );

  /** Every item of the view stands in the scene, visible (contents of a dish may be hidden). */
  function expectAllDrawn(g: ThrowScene, k: Kitchen): void {
    for (const item of g.runtime.view.items.values()) {
      const holder = k.items.objectFor(item.id);
      let top: Object3D | null = holder;
      while (top !== null && top.parent !== null) top = top.parent;
      const what = `tick ${g.state.tick}: item ${item.id} (${item.loc.t})`;
      expect(top instanceof Scene, `${what} is in the scene`).toBe(true);
      if (item.loc.t !== "in") expect(holder?.visible, `${what} is visible`).toBe(true);
    }
  }

  it("is still drawn when the chef takes another item before it has left the hands", () => {
    const { game: g, kitchen: k } = open();
    const id = g.takeFromCrate(0);
    k.frame(g.tick(), 1 / 60);
    const before = k.items.objectFor(id)!.getWorldPosition(new Vector3());
    // Throws along the crates, then takes a new item from one at once.
    g.body(0).facing = 0;
    let last = before;
    let taken = -1;
    for (let i = 0; i < 40; i++) {
      if (i === 1) g.body(0).facing = 192;
      k.frame(
        g.tick(i === 0 ? { 0: { throw: true } } : i === 1 ? { 0: { interact: true } } : {}),
        1 / 60,
      );
      expectAllDrawn(g, k);
      const at = k.items.objectFor(id)!.getWorldPosition(new Vector3());
      expect(flat(at, last), `frame ${i}`).toBeLessThan(0.75);
      last = at;
      const held = g.runtime.view.heldBy(0)?.id ?? -1;
      if (taken < 0 && held !== id && held >= 0) {
        taken = held;
        expect(g.runtime.inFlight(id)).toBe(true); // the case this test is about
      }
    }
    expect(taken).toBeGreaterThan(0);
    // The new item is in the hands, and the thrown one is out of them.
    const rig = k.chefs.rig(0);
    let inHands = false;
    k.items.objectFor(taken)!.traverseAncestors((o) => (inHands ||= o === rig?.root));
    expect(inHands).toBe(true);
  });

  it("is drawn from the first snapshot on when it was taken and thrown between two", () => {
    const { game: g, kitchen: k } = open();
    const crate = g.state.level.stations.find((x) => x.type === "crate" && x.y === 1)!;
    g.stand(0, { x: crate.x + 0.5, y: crate.y + 1.4, facing: 192 });
    k.frame(g.tick(), 1 / 60);
    while (g.state.tick % 3 !== 0) k.frame(g.tick(), 1 / 60);
    const known = new Set(g.runtime.view.items.keys());
    k.frame(g.tick({ 0: { interact: true } }), 1 / 60);
    g.body(0).facing = 64;
    k.frame(g.tick({ 0: { throw: true } }), 1 / 60);
    let isNew = -1;
    for (let i = 0; i < 40; i++) {
      k.frame(g.tick(), 1 / 60);
      if (isNew < 0) {
        isNew = [...g.runtime.view.items.keys()].find((x) => !known.has(x)) ?? -1;
        if (isNew >= 0) expect(g.runtime.view.items.get(isNew)?.loc.t).toBe("fly");
      }
      expectAllDrawn(g, k);
    }
    expect(isNew).toBeGreaterThan(0);
  });
});
