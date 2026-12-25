import { Mesh, Vector3, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { triangleCount } from "../geometry";
import { createRendererKit, type RendererKit } from "../kit";
import { isDynamic } from "../meta";
import { measure } from "../testing/model-assertions";
import { buildSmoothHull } from "../overlays/smooth-hull";
import { bowlGeometry, bowlRimGeometry, plateGeometry, plateRimGeometry } from "./containers";
import {
  createPile,
  darkenStackedBowls,
  getStackCounts,
  setArrivingDish,
  setStackCounts,
  stackPoint,
  STACK_STEPS,
  type PileOptions,
} from "./stacks";

const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit();
  kits.push(k);
  return k;
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const PLATES: PileOptions = { dirty: false, plates: 10, bowls: 0 };
const BOWLS: PileOptions = { dirty: false, plates: 0, bowls: 8 };
const DIRTY: PileOptions = { dirty: true, plates: 10, bowls: 8 };

/** The heights of the lip of a plate (0.055) and of a bowl (0.18) above their foot. */
const LIP = { plate: 0.055, bowl: 0.18 } as const;

const pileOf = (model: Object3D): Mesh => {
  const pile = model.getObjectByName("stack");
  if (!(pile instanceof Mesh)) throw new Error("no pile");
  return pile;
};

function filled(k: RendererKit, options: PileOptions, plates: number, bowls: number): Mesh {
  const pile = createPile(k, options);
  setStackCounts(pile, { plates, bowls });
  return pile;
}

describe("setStackCounts", () => {
  it("starts the carried pile at 3 plates and 1 bowl", () => {
    expect(getStackCounts(kit().registry.createSync("item:dirty-stack"))).toEqual({
      plates: 3,
      bowls: 1,
    });
  });

  it("caps at what the pile holds, and shows nothing for nothing", () => {
    const pile = createPile(kit(), DIRTY);
    expect(pile.visible).toBe(false);
    setStackCounts(pile, { plates: 12, bowls: 2 });
    expect(getStackCounts(pile)).toEqual({ plates: 10, bowls: 2 });
    expect(pile.visible).toBe(true);
    setStackCounts(pile, { plates: -3, bowls: 99 });
    expect(getStackCounts(pile)).toEqual({ plates: 0, bowls: 8 });
    setStackCounts(pile, { plates: Number.NaN, bowls: 0 });
    expect(getStackCounts(pile)).toEqual({ plates: 0, bowls: 0 });
    expect(pile.visible).toBe(false);
  });

  it("shows no bowls in a pile of plates", () => {
    const pile = filled(kit(), PLATES, 2, 5);
    expect(getStackCounts(pile)).toEqual({ plates: 2, bowls: 0 });
  });

  it("is a no-op on models without a pile", () => {
    const pot = kit().registry.createSync("cookware:pot");
    expect(() => setStackCounts(pot, { plates: 3, bowls: 1 })).not.toThrow();
    expect(getStackCounts(pot)).toBeNull();
    expect(stackPoint(pot, "plate")).toBeNull();
  });

  it("changes one clone only", () => {
    const k = kit();
    const [a, b] = [0, 1].map(() => k.registry.createSync("item:dirty-stack"));
    if (a === undefined || b === undefined) throw new Error("no models");
    setStackCounts(a, { plates: 9, bowls: 6 });
    expect(getStackCounts(b)).toEqual({ plates: 3, bowls: 1 });
    expect(pileOf(a).geometry).not.toBe(pileOf(b).geometry);
  });

  it("shares the geometry of piles of one make and size, and makes it once", () => {
    const k = kit();
    const a = filled(k, DIRTY, 4, 2);
    const { entries } = k.geometries.stats();
    const b = filled(k, { ...DIRTY, plates: 6, bowls: 4 }, 4, 2);
    expect(b.geometry).toBe(a.geometry);
    setStackCounts(a, { plates: 1, bowls: 0 });
    setStackCounts(a, { plates: 4, bowls: 2 });
    expect(a.geometry).toBe(b.geometry);
    expect(k.geometries.stats().entries).toBe(entries);
  });
});

describe("a pile", () => {
  it("is one live mesh with a material that single dishes have: no draw call and no program of its own", () => {
    const k = kit();
    for (const [options, material] of [
      [PLATES, k.materials.glossy],
      [DIRTY, k.materials.matte],
    ] as const) {
      const pile = filled(k, options, 5, 3);
      expect(measure(pile).drawCalls).toBe(1);
      expect(pile.material).toBe(material);
      expect(isDynamic(pile)).toBe(true);
      expect(Object.keys(pile.geometry.attributes).sort()).toEqual(
        Object.keys(plateGeometry(k, options.dirty).attributes).sort(),
      );
    }
  });

  it("stays under 1800 triangles for 10 clean plates and for 8 clean bowls, and 3500 for all the dirty ones", () => {
    const k = kit();
    expect(triangleCount(filled(k, PLATES, 10, 0))).toBeLessThanOrEqual(1800);
    expect(triangleCount(filled(k, BOWLS, 0, 8))).toBeLessThanOrEqual(1800);
    expect(triangleCount(filled(k, DIRTY, 10, 8))).toBeLessThanOrEqual(3500);
  });

  it("packs closer above 7 clean or 9 dirty dishes, all of it alike, but not too close", () => {
    const k = kit();
    const top = (options: PileOptions, plates: number, bowls: number) =>
      measure(filled(k, options, plates, bowls)).box.max.y;
    const { clean, dirty } = STACK_STEPS;
    for (const n of [7, 8, 9])
      expect(top(PLATES, n, 0)).toBeCloseTo(6 * clean.plate + LIP.plate, 3);
    expect(top(PLATES, 10, 0)).toBeCloseTo(9 * 0.72 * clean.plate + LIP.plate, 3);
    // The next plate lies where it will once the pile has packed closer for it.
    expect(stackPoint(filled(k, PLATES, 7, 0), "plate")?.y).toBeCloseTo(6 * clean.plate, 6);
    expect(top(DIRTY, 5, 4)).toBeCloseTo(5 * dirty.plate + 3 * dirty.bowl + LIP.bowl, 3);
    expect(top(DIRTY, 10, 8)).toBeCloseTo(0.72 * (10 * dirty.plate + 7 * dirty.bowl) + LIP.bowl, 3);
  });

  it("is as high as its dishes, whatever is drawn of those below", () => {
    const k = kit();
    const top = (pile: Mesh): number => measure(pile).box.max.y;
    for (const n of [1, 2, 3, 4]) {
      const { clean, dirty } = STACK_STEPS;
      expect(top(filled(k, PLATES, n, 0))).toBeCloseTo((n - 1) * clean.plate + LIP.plate, 3);
      expect(top(filled(k, BOWLS, 0, n))).toBeCloseTo((n - 1) * clean.bowl + LIP.bowl, 3);
      expect(top(filled(k, DIRTY, n, n))).toBeCloseTo(
        n * dirty.plate + (n - 1) * dirty.bowl + LIP.bowl,
        3,
      );
    }
  });

  it("winds up a little askew, each dish as far from the one under it, and no further than a dish may", () => {
    const k = kit();
    for (const [options, most, radius] of [
      [PLATES, 0.005, 0.335],
      [{ ...DIRTY, bowls: 0 }, 0.006, 0.335],
    ] as const) {
      const pile = createPile(k, options);
      const feet = Array.from({ length: 10 }, (_, plates) => {
        setStackCounts(pile, { plates, bowls: 0 });
        return stackPoint(pile, "plate") ?? new Vector3();
      });
      feet.forEach((foot, i) => {
        expect(Math.hypot(foot.x, foot.z)).toBeCloseTo(most, 6);
        const next = feet[i + 1];
        if (next !== undefined)
          expect(Math.hypot(foot.x - next.x, foot.z - next.z)).toBeCloseTo(most, 6);
      });
      setStackCounts(pile, { plates: 10, bowls: 0 });
      expect(measure(pile).box.max.x).toBeLessThanOrEqual(radius + most + 1e-6);
    }
  });

  it("shows a bright rim over a dark gap for each dish below the top one", () => {
    const k = kit();
    for (const [options, plates, bowls] of [
      [PLATES, 2, 0],
      [BOWLS, 0, 2],
      [DIRTY, 2, 0],
      [{ ...DIRTY, plates: 0 }, 0, 2],
    ] as const) {
      const pile = filled(k, options, plates, bowls);
      const { position, normal, color } = pile.geometry.attributes;
      const lights: number[] = [];
      // The lower dish comes first: what of it faces up is its lip and its gap.
      for (let i = 0; i < 20 * 3 * 2 * 3; i += 1) {
        if ((normal?.getY(i) ?? 0) > 0.2) lights.push(color?.getX(i) ?? 0);
      }
      expect(position?.count).toBeGreaterThan(360);
      // Grime takes some of the contrast.
      expect(Math.max(...lights)).toBeGreaterThan((options.dirty ? 4 : 8) * Math.min(...lights));
    }
  });

  it("never tints the top dish and makes every other one below it darker, at every count", () => {
    const k = kit();
    for (const [kind, most] of [
      ["plate", 10],
      ["bowl", 8],
    ] as const) {
      for (const dirty of [false, true]) {
        const [rim, whole] =
          kind === "plate"
            ? [plateRimGeometry(k, dirty), plateGeometry(k, dirty)]
            : [bowlRimGeometry(k, dirty), bowlGeometry(k, dirty)];
        const first = (g: typeof rim): number => g.getAttribute("color").getX(0);
        const size = rim.getAttribute("position").count;
        const pile = createPile(k, { dirty, plates: 10, bowls: 8 });
        for (let n = 1; n <= most; n += 1) {
          setStackCounts(
            pile,
            kind === "plate" ? { plates: n, bowls: 0 } : { plates: 0, bowls: n },
          );
          const colors = pile.geometry.getAttribute("color");
          for (let i = 0; i < n; i += 1) {
            const own = first(i === n - 1 ? whole : rim);
            const shade = (n - 1 - i) % 2 === 1 ? 0.88 : 1;
            expect(colors.getX(i * size), `${kind} ${i + 1} of ${n}`).toBeCloseTo(own * shade, 5);
          }
        }
      }
    }
  });

  it("turns a dirty dish by at most 0.3 rad, each its own way, and a clean one not at all", () => {
    const k = kit();
    for (const dirty of [false, true]) {
      const rim = plateRimGeometry(k, dirty).getAttribute("normal");
      const pile = filled(k, { dirty, plates: 10, bowls: 0 }, 10, 0);
      const normals = pile.geometry.getAttribute("normal");
      const turns = Array.from({ length: 9 }, (_, i) => {
        const at = i * rim.count;
        const turn =
          Math.atan2(normals.getX(at), normals.getZ(at)) - Math.atan2(rim.getX(0), rim.getZ(0));
        return Math.atan2(Math.sin(turn), Math.cos(turn));
      });
      for (const turn of turns) expect(Math.abs(turn)).toBeLessThanOrEqual(dirty ? 0.3 : 1e-5);
      if (dirty) expect(new Set(turns.map((t) => t.toFixed(3))).size).toBe(turns.length);
    }
  });

  it("draws its top dish whole", () => {
    const k = kit();
    const whole = (options: PileOptions, of: "plate" | "bowl"): void => {
      const [plates, bowls] = of === "plate" ? [3, 0] : [0, 3];
      const pile = filled(k, options, plates, bowls);
      const single =
        of === "plate" ? plateGeometry(k, options.dirty) : bowlGeometry(k, options.dirty);
      const colors = single.getAttribute("color").array;
      const tail = pile.geometry.getAttribute("color").array.slice(-colors.length);
      expect(Array.from(tail)).toEqual(Array.from(colors));
    };
    whole(PLATES, "plate");
    whole(BOWLS, "bowl");
    whole(DIRTY, "plate");
    whole(DIRTY, "bowl");
  });

  it("is outlined as if it were welded whole, from the outlines of its dishes", () => {
    const k = kit();
    for (const [options, plates, bowls] of [
      [DIRTY, 5, 3],
      [{ ...BOWLS, plates: 10, apart: { plates: [-0.3, 0.2], bowls: [0.3, -0.2] } }, 4, 4],
    ] as const) {
      const { geometry } = filled(k, options, plates, bowls);
      const quick = buildSmoothHull(geometry).getAttribute("aSmooth").array;
      const welded = buildSmoothHull(geometry.clone()).getAttribute("aSmooth").array;
      expect(quick).toHaveLength(welded.length);
      let far = 0;
      for (let i = 0; i < welded.length; i += 1)
        far = Math.max(far, Math.abs((quick[i] ?? 9) - (welded[i] ?? 0)));
      expect(far).toBeLessThan(1e-3);
    }
  });

  it("is the same every time", () => {
    const [a, b] = [0, 1].map(() => measure(filled(kit(), DIRTY, 7, 5)).signature);
    expect(a).toBe(b);
  });
});

describe("stackPoint", () => {
  it("is where the next dish of the kind rests, in the world", () => {
    const pile = filled(kit(), DIRTY, 4, 2);
    pile.position.set(3, 0.62, 5);
    pile.scale.setScalar(0.5);
    const { plate, bowl } = STACK_STEPS.dirty;
    const next = stackPoint(pile, "plate");
    expect(next?.y).toBeCloseTo(0.62 + 0.5 * 4 * plate, 6);
    expect(Math.abs((next?.x ?? 0) - 3)).toBeLessThanOrEqual(0.012);
    expect(stackPoint(pile, "bowl")?.y).toBeCloseTo(0.62 + 0.5 * (4 * plate + 2 * bowl), 6);
  });

  it("stands each kind on its own foot where the piles are apart", () => {
    const pile = filled(
      kit(),
      { ...BOWLS, plates: 10, apart: { plates: [-0.3, 0.2], bowls: [0.3, -0.2] } },
      6,
      0,
    );
    const bowl = stackPoint(pile, "bowl");
    expect(bowl?.y).toBeCloseTo(0, 9);
    expect(bowl?.x).toBeCloseTo(0.3, 1);
    expect(stackPoint(pile, "plate")?.x).toBeCloseTo(-0.3, 1);
  });
});

describe("setArrivingDish", () => {
  const RACK: PileOptions = {
    ...BOWLS,
    plates: 10,
    apart: { plates: [-0.3, 0.2], bowls: [0.3, -0.2] },
  };
  /** The lowest and highest point of the last `count` corners of the pile, in the world. */
  const ends = (pile: Mesh, count: number) => {
    const p = pile.geometry.getAttribute("position");
    const box = { min: new Vector3(9, 9, 9), max: new Vector3(-9, -9, -9) };
    pile.updateWorldMatrix(true, false);
    for (let i = p.count - count; i < p.count; i += 1) {
      const v = new Vector3().fromBufferAttribute(p, i).applyMatrix4(pile.matrixWorld);
      box.min.min(v);
      box.max.max(v);
    }
    return box;
  };

  it("draws the dish at its point in the pile's one call, whatever stands there", () => {
    const k = kit();
    for (const [plates, bowls] of [
      [0, 0],
      [3, 0],
      [2, 3],
    ] as const) {
      const pile = filled(k, RACK, plates, bowls);
      pile.position.set(3, 0.62, 5);
      pile.scale.setScalar(0.8);
      const material = pile.material;
      setArrivingDish(pile, { kind: "plate", at: new Vector3(2, 1.5, 4) });
      expect(pile.visible).toBe(true);
      expect(measure(pile).drawCalls).toBe(1);
      expect(pile.material).toBe(material);
      const corners = plateGeometry(k, false).getAttribute("position").count;
      const { min, max } = ends(pile, corners);
      expect((min.x + max.x) / 2).toBeCloseTo(2, 5);
      expect((min.z + max.z) / 2).toBeCloseTo(4, 5);
      expect(min.y).toBeCloseTo(1.5, 5);
      expect(max.x - min.x).toBeCloseTo(0.8 * 2 * 0.335, 2);
      // It does not count until it has landed.
      expect(getStackCounts(pile)).toEqual({ plates, bowls });
    }
  });

  it("moves without another geometry, and is gone when its place is counted or it is taken away", () => {
    const k = kit();
    const pile = filled(k, RACK, 2, 0);
    const standing = pile.geometry;
    setArrivingDish(pile, { kind: "plate", at: new Vector3(1, 1, 0) });
    const { geometry } = pile;
    let freed = 0;
    geometry.addEventListener("dispose", () => (freed += 1));
    setArrivingDish(pile, { kind: "plate", at: new Vector3(0, 1, 0) });
    expect(pile.geometry).toBe(geometry);
    expect(ends(pile, 3).max.x).toBeLessThan(0.5);
    setArrivingDish(pile, null);
    expect(pile.geometry).toBe(standing);
    expect(freed).toBe(1);

    setArrivingDish(pile, { kind: "bowl", at: new Vector3(0, 1, 0) });
    const again = pile.geometry;
    again.addEventListener("dispose", () => (freed += 1));
    setStackCounts(pile, { plates: 2, bowls: 1 });
    expect(freed).toBe(2);
    expect(pile.geometry).toBe(filled(k, RACK, 2, 1).geometry);
  });

  it("leaves an empty pile hidden once more when the dish is taken away", () => {
    const pile = createPile(kit(), RACK);
    setArrivingDish(pile, { kind: "bowl", at: new Vector3() });
    setArrivingDish(pile, null);
    expect(pile.visible).toBe(false);
    setStackCounts(pile, { plates: 1, bowls: 0 });
    expect(getStackCounts(pile)).toEqual({ plates: 1, bowls: 0 });
  });

  it("keeps the dark bowls of ramen", () => {
    const k = kit();
    const pile = filled(k, RACK, 0, 1);
    darkenStackedBowls(pile, k);
    const colour = () => pile.geometry.getAttribute("color");
    const dark = colour().getX(0);
    setArrivingDish(pile, { kind: "bowl", at: new Vector3() });
    const aloft = colour();
    let light = 0;
    for (let i = aloft.count / 2; i < aloft.count; i += 1) light = Math.max(light, aloft.getZ(i));
    expect(dark).toBeLessThan(0.2);
    expect(light).toBeLessThan(0.3);
  });

  it("is a no-op on models without a pile", () => {
    const pot = kit().registry.createSync("cookware:pot");
    expect(() => setArrivingDish(pot, { kind: "plate", at: new Vector3() })).not.toThrow();
  });
});
