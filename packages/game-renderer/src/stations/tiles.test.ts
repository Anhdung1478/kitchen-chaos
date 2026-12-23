import { Box3, Mesh, type Object3D } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { triangleCount } from "../geometry";
import { LEVEL_THEMES, TILE_TYPES } from "../keys";
import { createRendererKit, type RendererKit } from "../kit";
import {
  expectDeterministic,
  expectFitsFootprint,
  expectModelMeta,
  expectNoNewResources,
  expectWithinBudget,
  measure,
} from "../testing/model-assertions";
import { floorGeometry, setGangplankState, THEME_SHAPES, wallGeometry } from "./tiles";

/**
 * Per-cell triangle ceilings: the old slabs, pavers and wall blocks stay near 100. The floating plank deck and railing
 * are heavier, and the new themes have the same room (the level's static budget still holds).
 */
const tileTriangles = (theme: string): { floor: number; wall: number } =>
  ["starter-kitchen", "night-market", "test-kitchen"].includes(theme)
    ? { floor: 110, wall: 120 }
    : { floor: 340, wall: 240 };

const kits: RendererKit[] = [];
function kit(): RendererKit {
  const k = createRendererKit();
  kits.push(k);
  return k;
}
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const child = (root: Object3D, name: string): Object3D => {
  const found = root.getObjectByName(name);
  if (found === undefined) throw new Error(`no child "${name}"`);
  return found;
};

const isDynamic = (object: Object3D): boolean => {
  const kc: unknown = object.userData["kc"];
  return typeof kc === "object" && kc !== null && "dynamic" in kc && kc.dynamic === true;
};

describe.each(LEVEL_THEMES)("tiles, %s", (theme) => {
  describe.each(TILE_TYPES)("tile:%s", (type) => {
    it("is a real model in one tile, within its budget, with no new resources on repeat", () => {
      const k = kit();
      const model = k.registry.createSync(`tile:${type}`, { theme });
      // A theme with a drop under its planks draws nothing in a plank cell.
      expectModelMeta(model, {
        key: `tile:${type}`,
        family: "tile",
        allowEmpty: type === "plank",
      });
      // The wall's trim cap overhangs by 0.01 so neighbouring walls close up under it.
      if (!measure(model).box.isEmpty()) expectFitsFootprint(model, 0.51, 0.51, 1.31);
      expectWithinBudget(model, type === "gangplank" ? "gangplank" : "tile");
      expectNoNewResources(k, `tile:${type}`, 5, { theme });
    });

    it("is deterministic", () => {
      expectDeterministic(`tile:${type}`, { theme });
    });
  });

  it("lays the floor with its top at y 0, no deeper than the deck", () => {
    const { box } = measure(kit().registry.createSync("tile:floor", { theme }));
    expect(box.max.y).toBeLessThanOrEqual(0.001);
    expect(box.max.y).toBeGreaterThanOrEqual(-0.001);
    expect(box.min.y).toBeGreaterThanOrEqual(-0.36);
  });

  it("builds walls as tall as the theme's back row", () => {
    const { box } = measure(kit().registry.createSync("tile:wall", { theme }));
    const expected = THEME_SHAPES[theme].walls.back;
    expect(Math.abs(box.max.y - expected)).toBeLessThanOrEqual(0.07);
    expect(box.min.y).toBeCloseTo(0, 3);
  });

  it("keeps floor and wall cells light: a level repeats them over a hundred times", () => {
    const k = kit();
    for (const alternate of [false, true]) {
      expect(triangleCount(floorGeometry(k, theme, alternate))).toBeLessThanOrEqual(
        tileTriangles(theme).floor,
      );
    }
    for (const height of [1.3, 0.9, 0.55, 0.28]) {
      expect(triangleCount(wallGeometry(k, theme, height))).toBeLessThanOrEqual(
        tileTriangles(theme).wall,
      );
    }
  });

  it("caches floor and wall geometry per theme, checker side and height", () => {
    const k = kit();
    const a = floorGeometry(k, theme, false);
    expect(floorGeometry(k, theme, false)).toBe(a);
    expect(floorGeometry(k, theme, true)).not.toBe(a);
    const back = wallGeometry(k, theme, 1.3);
    expect(wallGeometry(k, theme, 1.3)).toBe(back);
    const front = wallGeometry(k, theme, 0.28);
    expect(front).not.toBe(back);
    front.computeBoundingBox();
    expect(front.boundingBox?.max.y).toBeCloseTo(0.28, 3);
  });
});

describe("the shapes of the themes", () => {
  it("keeps the three kitchens as they were", () => {
    const kitchen = {
      surroundings: "ground",
      floorKind: "solid",
      walls: { back: 1.3, side: 0.9, front: 0.28 },
    };
    expect(THEME_SHAPES["starter-kitchen"]).toEqual(kitchen);
    expect(THEME_SHAPES["night-market"]).toEqual(kitchen);
    expect(THEME_SHAPES["floating-restaurant"]).toEqual({
      surroundings: "water",
      floorKind: "deck",
      walls: { back: 0.55, side: 0.55, front: 0.28 },
    });
  });

  it("names the surroundings of the new themes", () => {
    expect(THEME_SHAPES["busy-street"].surroundings).toBe("ground");
    expect(THEME_SHAPES["sky-balloons"].surroundings).toBe("sky");
    expect(THEME_SHAPES["volcano-rim"].surroundings).toBe("lava");
  });
});

describe("tile:water", () => {
  it("lies flat at y -0.2 and casts no shadow", () => {
    const water = kit().registry.createSync("tile:water");
    const { box } = measure(water);
    expect(box.min.y).toBeCloseTo(-0.2, 4);
    expect(box.max.y).toBeCloseTo(-0.2, 4);
    water.traverse((o) => {
      if (o instanceof Mesh) expect(o.castShadow).toBe(false);
    });
  });
});

describe("tile:gangplank", () => {
  it("marks its planks and lamps dynamic, with the lamps off", () => {
    const g = kit().registry.createSync("tile:gangplank");
    expect(isDynamic(child(g, "plank"))).toBe(true);
    expect(isDynamic(child(g, "warning"))).toBe(true);
    expect(child(g, "warning").visible).toBe(false);
    expect(child(g, "warning").userData["noOutline"]).toBe(true);
  });

  it("slides the planks 0.98 out and back", () => {
    const g = kit().registry.createSync("tile:gangplank");
    const plank = child(g, "plank");
    setGangplankState(g, 0, false, 0);
    expect(plank.position.x).toBeCloseTo(0.98, 6);
    expect(plank.position.y).toBeCloseTo(-0.06, 6);
    setGangplankState(g, 0.5, false, 0);
    expect(plank.position.x).toBeCloseTo(0.49, 6);
    setGangplankState(g, 1, false, 0);
    expect(plank.position.x).toBeCloseTo(0, 6);
    expect(plank.position.y).toBeCloseTo(0, 6);
  });

  it("rocks the planks and blinks the lamps at 2 Hz while warning", () => {
    const g = kit().registry.createSync("tile:gangplank");
    const plank = child(g, "plank");
    const lamps = child(g, "warning");
    setGangplankState(g, 1, true, 0.05);
    expect(lamps.visible).toBe(true);
    expect(plank.rotation.z).toBeCloseTo(0.04 * Math.sin(1.5), 6);
    setGangplankState(g, 1, true, 0.3);
    expect(lamps.visible).toBe(false);
    setGangplankState(g, 1, true, 0.5);
    expect(lamps.visible).toBe(true);
    setGangplankState(g, 1, false, 0.5);
    expect(lamps.visible).toBe(false);
    expect(plank.rotation.z).toBe(0);
  });

  it("shows a red and cream chain across both deck edges while the planks are pulled back, and hides it when they are laid", () => {
    const g = kit().registry.createSync("tile:gangplank");
    const barrier = child(g, "barrier");
    expect(isDynamic(barrier)).toBe(true);
    expect(barrier.userData["noOutline"]).toBe(true);
    expect(barrier.visible).toBe(false);
    setGangplankState(g, 0, false, 0);
    expect(barrier.visible).toBe(true);
    expect(child(g, "warning").visible).toBe(true);
    setGangplankState(g, 0, false, 0.3);
    expect(child(g, "warning").visible).toBe(true);
    setGangplankState(g, 1, false, 0);
    expect(barrier.visible).toBe(false);
    expect(child(g, "warning").visible).toBe(false);
    setGangplankState(g, 1, true, 0.05);
    expect(barrier.visible).toBe(false);
    setGangplankState(g, 0, false, 0);
    // The chain lies at both deck edges (x = ±0.46), across the tile, above the water and the planks' path.
    const box = new Box3().setFromObject(barrier);
    expect(box.min.x).toBeLessThan(-0.4);
    expect(box.max.x).toBeGreaterThan(0.4);
    expect(box.min.z).toBeLessThan(-0.4);
    expect(box.max.z).toBeGreaterThan(0.4);
    expect(box.min.y).toBeGreaterThan(0.1);
    const colors = (barrier as Mesh).geometry.getAttribute("color");
    const seen = new Set<string>();
    for (let i = 0; i < colors.count; i += 1)
      seen.add([colors.getX(i), colors.getY(i), colors.getZ(i)].map((c) => c.toFixed(3)).join(","));
    expect(seen.size).toBe(2);
  });

  it("drives one clone only", () => {
    const k = kit();
    const a = k.registry.createSync("tile:gangplank");
    const b = k.registry.createSync("tile:gangplank");
    setGangplankState(a, 0, true, 0);
    expect(child(a, "plank").position.x).toBeCloseTo(0.98, 6);
    expect(child(b, "plank").position.x).toBe(0);
    expect(child(b, "warning").visible).toBe(false);
  });
});
