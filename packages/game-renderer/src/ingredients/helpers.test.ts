import { Box3, Mesh, type BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { bakeParts, linearRgb, type PartSpec } from "../geometry";
import { createRendererKit } from "../kit";
import { parseModelKey } from "../keys";
import { getModelMeta } from "../meta";
import type { ModelContext } from "../registry";
import { ingredientModel, type LookBuild } from "./common";
import { centred, placeGroup, recolorBody, shadedModel } from "./helpers";

const RED = 0xff0000;
const BLUE = 0x0000ff;

const box = (x: number, y: number, z: number, color = RED): PartSpec => ({
  shape: { kind: "roundedBox", size: [0.1, 0.1, 0.1], radius: 0.01 },
  color,
  position: [x, y, z],
});

const boundsOf = (parts: readonly PartSpec[]): Box3 => {
  const g = bakeParts(parts);
  g.computeBoundingBox();
  return g.boundingBox ?? new Box3();
};

describe("centred", () => {
  it("puts the bounding-box centre at x and z 0 and leaves y alone", () => {
    const parts = [box(0.3, 0.2, -0.1), box(0.5, 0.2, 0.2)];
    const before = boundsOf(parts);
    const after = boundsOf(centred(parts));
    expect((after.min.x + after.max.x) / 2).toBeCloseTo(0, 5);
    expect((after.min.z + after.max.z) / 2).toBeCloseTo(0, 5);
    expect(after.min.y).toBeCloseTo(before.min.y, 5);
    expect(after.max.y).toBeCloseTo(before.max.y, 5);
  });
});

describe("placeGroup", () => {
  it("keeps the distances between the parts of the group", () => {
    const group = [box(0, 0, 0), box(0.2, 0, 0, BLUE)];
    const moved = placeGroup(group, [0.3, 1.1, -0.4], [1, 2, 3]);
    const distance = (a: PartSpec, b: PartSpec): number =>
      Math.hypot(
        (a.position?.[0] ?? 0) - (b.position?.[0] ?? 0),
        (a.position?.[1] ?? 0) - (b.position?.[1] ?? 0),
        (a.position?.[2] ?? 0) - (b.position?.[2] ?? 0),
      );
    expect(distance(moved[0] as PartSpec, moved[1] as PartSpec)).toBeCloseTo(0.2, 5);
    expect(moved[0]?.position).toEqual([1, 2, 3]);
  });
});

describe("recolorBody", () => {
  it("changes only the vertices of the base colour", () => {
    const baked = bakeParts([box(0, 0, 0), box(0.3, 0, 0, BLUE)]);
    const out = recolorBody(baked, RED, () => [0, 1, 0]);
    const color = out.getAttribute("color");
    const pos = out.getAttribute("position");
    const blue = linearRgb(BLUE);
    let greens = 0;
    let blues = 0;
    for (let i = 0; i < color.count; i += 1) {
      const rgb = [color.getX(i), color.getY(i), color.getZ(i)];
      if (pos.getX(i) < 0.15) {
        expect(rgb).toEqual([0, 1, 0]);
        greens += 1;
      } else {
        expect(rgb[2]).toBeCloseTo(blue[2], 5);
        blues += 1;
      }
    }
    expect(greens).toBeGreaterThan(0);
    expect(blues).toBeGreaterThan(0);
  });
});

describe("shadedModel", () => {
  it("gives the same key and meta as ingredientModel", () => {
    const kit = createRendererKit();
    const key = "ingredient:potato:raw";
    const parsed = parseModelKey(key);
    if (!parsed) throw new Error("bad key");
    const ctx: ModelContext = {
      key,
      parsed,
      variant: { theme: "starter-kitchen", ingredient: null, layout: null },
      kit,
    };
    const build = (): LookBuild => ({
      parts: [box(0, 0.05, 0)],
      material: "matte",
      layer: "topping",
      pieces: 1,
    });
    const plain = ingredientModel(ctx, "potato", "raw", build);
    const kit2 = createRendererKit();
    const shaded = shadedModel(
      { ...ctx, kit: kit2 },
      "potato",
      "raw",
      build,
      (g: BufferGeometry) => g,
    );
    expect(getModelMeta(shaded)).toEqual(getModelMeta(plain));
    expect(shaded).toBeInstanceOf(Mesh);
    kit.dispose();
    kit2.dispose();
  });
});
