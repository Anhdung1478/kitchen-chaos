import { listLevels } from "@kc/game-content";
import { Box3, InstancedMesh, Matrix4, Mesh, Raycaster, Vector3, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { triangleCount } from "../../geometry";
import type { IngredientId } from "../../keys";
import { createRendererKit, type RendererKit } from "../../kit";
import { getModelMeta } from "../../meta";
import { BUDGETS } from "../../style/proportions";
import {
  expectDeterministic,
  expectModelMeta,
  expectNoNewResources,
  expectWithinBudget,
} from "../../testing/model-assertions";
import type { LevelLayout, PlankPose } from "../../types";
import { layoutFromAscii } from "../ascii-layout";
import { fixtureLayoutOf } from "../fixtures";
import { buildLevel, type LevelView } from "../level-builder";
import { TURN } from "./movers";

const kits: RendererKit[] = [];
function level(layout: LevelLayout = fixtureLayoutOf("sky-balloons")): {
  kit: RendererKit;
  view: LevelView;
} {
  const kit = createRendererKit();
  kits.push(kit);
  return { kit, view: buildLevel(kit, layout) };
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

/** The box of each lamp drawn lit now, or of each lamp's post, in the order of the planks. */
const signals = (view: LevelView, name: "lamp" | "post"): Box3[] => boxes(view, `signal|${name}`);
/** The box of the bars of each closed plank of `length` tiles, in the order of the planks. */
const bars = (view: LevelView, length: 2 | 3): Box3[] => boxes(view, `bars:${length}|stop`);
const boxes = (view: LevelView, name: string): Box3[] => {
  const mesh = view.root.getObjectByName(name);
  if (!(mesh instanceof InstancedMesh)) throw new Error(`no ${name}`);
  if (!mesh.visible) return [];
  mesh.geometry.computeBoundingBox();
  return Array.from({ length: mesh.count }, (_, i) => {
    const at = new Matrix4();
    mesh.getMatrixAt(i, at);
    return (mesh.geometry.boundingBox as Box3).clone().applyMatrix4(at);
  });
};

const planks = (view: LevelView): Object3D[] =>
  (view.root.getObjectByName("movers")?.children ?? []).filter(
    (o) => getModelMeta(o)?.key === "prop:turning-plank",
  );
const part = (plank: Object3D | undefined, name: string): Mesh => {
  const found = plank?.getObjectByName(name);
  if (!(found instanceof Mesh)) throw new Error(`no ${name}`);
  return found as Mesh;
};
const WAY = { E: [1, 0], S: [0, 1], W: [-1, 0], N: [0, -1] } as const;
const STAGES = listLevels()
  .filter((l) => l.theme === "sky-balloons")
  .map((l) => {
    const planks = l.environment.flatMap((e) => (e.id === "turning-planks" ? e.planks : []));
    const crates = l.crates as Record<string, IngredientId>;
    return [
      l.id,
      { planks, layout: layoutFromAscii(l.theme, l.grid, crates, { planks }) },
    ] as const;
  });

const rest: PlankPose = { angle: 0, joined: true, warning: false };

/** One plank of `length` tiles in open sky, its pivot at (4, 4). */
const open = (length: 2 | 3): LevelLayout =>
  layoutFromAscii(
    "sky-balloons",
    Array.from({ length: 9 }, () => "~~~~~~~~~"),
    {},
    { planks: [{ pivot: { x: 4, y: 4 }, length }] },
  );

describe("prop:turning-plank", () => {
  it("is a prop within its budget at both lengths", () => {
    const { kit } = level();
    const model = kit.registry.createSync("prop:turning-plank", { theme: "sky-balloons" });
    expectModelMeta(model, { key: "prop:turning-plank", family: "prop" });
    expectWithinBudget(model, "prop");
    expectNoNewResources(kit, "prop:turning-plank", 5, { theme: "sky-balloons" });
    for (const length of [2, 3] as const) {
      const [plank] = planks(level(open(length)).view);
      if (plank === undefined) throw new Error("no plank");
      plank.visible = true;
      expect(triangleCount(plank)).toBeLessThanOrEqual(BUDGETS.prop.triangles ?? 0);
    }
  });

  it("is deterministic", () => {
    expectDeterministic("prop:turning-plank", { theme: "sky-balloons" });
  });
});

describe("the turning planks", () => {
  it("were tried in the five stages of the chapter", () => {
    expect(STAGES).toHaveLength(5);
  });

  it("lays one at each pivot, hidden until it gets a pose", () => {
    const { view } = level();
    const all = planks(view);
    expect(all.map((p) => [p.position.x, p.position.z])).toEqual([
      [6.5, 4.5],
      [10.5, 4.5],
      [7.5, 8.5],
    ]);
    expect(all.map((p) => p.visible)).toEqual([false, false, false]);
    view.setPlanks([rest, rest]);
    expect(all.map((p) => p.visible)).toEqual([true, true, false]);
    view.setPlanks([]);
    expect(all.map((p) => p.visible)).toEqual([false, false, false]);
  });

  describe.each([2, 3] as const)("%i tiles long", (length) => {
    // East, south, west and north, and round again.
    it.each([0, 1, 2, 3, -1, 4])("covers exactly its tiles at quarter %i", (quarter) => {
      const { view } = level(open(length));
      view.setPlanks([{ ...rest, angle: (quarter * Math.PI) / 2, joined: false }]);
      view.root.updateMatrixWorld(true);
      const step = [
        [1, 0],
        [0, 1],
        [-1, 0],
        [0, -1],
      ][((quarter % 4) + 4) % 4] as [number, number];
      const tiles = Array.from({ length }, (_, i) => [4 + i * step[0], 4 + i * step[1]] as const);
      const [plank] = planks(view);
      const box = new Box3().setFromObject(part(plank, "deck"));
      expect(box.min.x).toBeCloseTo(Math.min(...tiles.map(([x]) => x)), 5);
      expect(box.max.x).toBeCloseTo(Math.max(...tiles.map(([x]) => x)) + 1, 5);
      expect(box.min.z).toBeCloseTo(Math.min(...tiles.map(([, y]) => y)), 5);
      expect(box.max.z).toBeCloseTo(Math.max(...tiles.map(([, y]) => y)) + 1, 5);
      // The bars that close it stay on it too.
      const [stop, ...more] = bars(view, length);
      if (stop === undefined) throw new Error("no bars");
      expect(more).toEqual([]);
      expect(box.clone().expandByScalar(1e-5).containsPoint(stop.min)).toBe(true);
      expect(stop.max.x).toBeLessThanOrEqual(box.max.x + 1e-5);
      expect(stop.max.z).toBeLessThanOrEqual(box.max.z + 1e-5);
      // Board at the height of the floor under every place of its tiles, and nothing on the tiles around them.
      const ray = new Raycaster();
      const down = new Vector3(0, -1, 0);
      const own = new Set(tiles.map(([x, y]) => `${x},${y}`));
      for (let y = 0; y < 9; y += 1) {
        for (let x = 0; x < 9; x += 1) {
          for (const [dx, dz] of [
            [0.03, 0.2],
            [0.97, 0.8],
            [0.4, 0.03],
            [0.6, 0.97],
          ] as const) {
            // From just over the floor: under the rails.
            ray.set(new Vector3(x + dx, 0.01, y + dz), down);
            const hit = ray.intersectObject(part(plank, "deck"), false)[0];
            if (!own.has(`${x},${y}`)) expect(hit, `${x},${y}`).toBeUndefined();
            else expect(hit?.point.y ?? -1, `${x},${y}`).toBeGreaterThan(-0.02);
          }
        }
      }
    });
  });

  it("shows and hides the lamp with its plank, and keeps it in place while the plank turns", () => {
    const { view } = level();
    const closed = { ...rest, joined: false };
    const counts = (): number[] => [signals(view, "post").length, signals(view, "lamp").length];
    expect(counts()).toEqual([0, 0]);
    view.setPlanks([rest, rest]);
    expect(counts()).toEqual([2, 0]);
    view.setPlanks([closed, closed]);
    expect(counts()).toEqual([2, 2]);
    const before = [...signals(view, "post"), ...signals(view, "lamp")];
    view.setPlanks([
      { ...closed, angle: 1 },
      { ...closed, angle: 2 },
    ]);
    expect([...signals(view, "post"), ...signals(view, "lamp")]).toEqual(before);
    // The lamp that is lit is the one of the plank that is closed.
    view.setPlanks([rest, closed]);
    expect(signals(view, "lamp")).toEqual([before[3]]);
    view.setPlanks([]);
    expect(counts()).toEqual([0, 0]);
  });

  it.each(STAGES)(
    "%s: draws all posts in one call, all lit lamps in another, and the bars of a length in one",
    (_id, stage) => {
      const { view } = level(stage.layout);
      const drawn = (joined: boolean): number => {
        view.setPlanks(stage.planks.map(() => ({ ...rest, joined })));
        let calls = 0;
        view.root.getObjectByName("movers")?.traverseVisible((o) => {
          if (o instanceof Mesh) calls += 1;
        });
        return calls;
      };
      // The boards, the bars of the closed ones, and the lamps.
      expect(drawn(true)).toBe(stage.planks.length + 1);
      const lengths = new Set(stage.planks.map((plank) => plank.length));
      expect(drawn(false)).toBe(stage.planks.length + lengths.size + 2);
    },
  );

  it.each(STAGES)(
    "%s: no lamp stands where a chef can walk, a plank can lie or a board turns",
    (_id, stage) => {
      const { view } = level(stage.layout);
      view.setPlanks(stage.planks.map(() => ({ ...rest, joined: false })));
      view.root.updateMatrixWorld(true);
      // Every tile a plank covers at one of its rests, joined or not.
      const taken = new Set(
        stage.planks.flatMap(({ pivot, length, directions }) =>
          directions.flatMap((way) =>
            Array.from(
              { length },
              (_, i) => `${pivot.x + i * WAY[way][0]},${pivot.y + i * WAY[way][1]}`,
            ),
          ),
        ),
      );
      const posts = signals(view, "post");
      expect(posts).toHaveLength(stage.planks.length);
      expect(signals(view, "lamp")).toHaveLength(stage.planks.length);
      signals(view, "lamp").forEach((lamp, i) => {
        // The lamp, lit, and what of its post stands higher than the floor.
        expect(lamp.max.y).toBeGreaterThan(0.3);
        expect(posts[i]?.max.y).toBeLessThan(lamp.max.y);
        for (let y = Math.floor(lamp.min.z); y < lamp.max.z; y += 1) {
          for (let x = Math.floor(lamp.min.x); x < lamp.max.x; x += 1) {
            const tile = stage.layout.tiles[y * stage.layout.width + x];
            expect(tile, `lamp ${i} on ${x},${y}`).toBe("water");
            expect(taken.has(`${x},${y}`), `lamp ${i} on ${x},${y}`).toBe(false);
          }
        }
        // The corners of the pivot tile, as they turn, pass by the post.
        const pivot = planks(view)[i]?.position ?? new Vector3();
        const at = lamp.getCenter(new Vector3());
        expect(Math.hypot(at.x - pivot.x, at.z - pivot.z)).toBeGreaterThan(Math.SQRT1_2 + 0.045);
      });
    },
  );

  it("rises over the floor's edge in the middle of a turn and lies level at rest", () => {
    const { view } = level();
    const [plank] = planks(view);
    const heights = [0, 0.25, 0.5, 0.75, 1].map((turned) => {
      view.setPlanks([{ ...rest, angle: (turned * Math.PI) / 2, joined: false }]);
      return plank?.position.y ?? -1;
    });
    expect(heights[0]).toBeCloseTo(0, 6);
    expect(heights[2]).toBeCloseTo(TURN.lift, 6);
    expect(heights[4]).toBeCloseTo(0, 6);
  });

  it("opens its bars only while it joins two baskets", () => {
    const { view } = level();
    const [a, b] = planks(view);
    view.setPlanks([rest, { ...rest, joined: false }]);
    /** Which of the two has bars round its pivot tile. */
    const closed = (): boolean[] =>
      [a, b].map((plank) =>
        bars(view, 3).some((box) =>
          box.containsPoint(plank?.position.clone().setY(0.2) ?? box.max),
        ),
      );
    expect(closed()).toEqual([false, true]);
    view.setPlanks([{ ...rest, joined: false }, rest]);
    expect(closed()).toEqual([true, false]);
    view.setPlanks([rest, rest]);
    expect(bars(view, 3)).toEqual([]);
  });

  it("blinks its lamp and rocks while it warns; dark while it can be walked, steady while it is closed", () => {
    const { kit, view } = level();
    const [plank] = planks(view);
    const over = (pose: PlankPose): { lit: number; changes: number; rocked: boolean } => {
      let lit = 0;
      let changes = 0;
      let rocked = false;
      let before: boolean | null = null;
      for (let i = 0; i < 60; i += 1) {
        view.setPlanks([pose]);
        const now = signals(view, "lamp").length > 0;
        lit += now ? 1 : 0;
        changes += before !== null && before !== now ? 1 : 0;
        before = now;
        rocked ||= plank?.rotation.x !== 0;
        kit.update(1 / 60, null);
      }
      return { lit, changes, rocked };
    };
    expect(over(rest)).toEqual({ lit: 0, changes: 0, rocked: false });
    expect(over({ ...rest, joined: false })).toEqual({ lit: 60, changes: 0, rocked: false });
    const warning = over({ ...rest, warning: true });
    expect(warning.changes).toBeGreaterThanOrEqual(3);
    expect(warning.lit).toBeGreaterThan(20);
    expect(warning.lit).toBeLessThan(40);
    expect(warning.rocked).toBe(true);
    // The blinking is a signal and goes on under reduced motion; the rocking stops.
    kit.setReducedMotion(true);
    const still = over({ ...rest, warning: true });
    expect(still.changes).toBeGreaterThanOrEqual(3);
    expect(still.rocked).toBe(false);
  });
});
