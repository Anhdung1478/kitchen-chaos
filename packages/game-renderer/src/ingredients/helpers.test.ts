import { Box3, Mesh, type BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { bakeParts, linearRgb, type PartSpec } from "../geometry";
import { createRendererKit } from "../kit";
import { parseModelKey } from "../keys";
import { getModelMeta } from "../meta";
import type { ModelContext } from "../registry";
import type { Vec3 } from "../types";
import { ingredientModel, type LookBuild } from "./common";
import { Euler, Vector3 } from "three";
import {
  centred,
  leafOutline,
  placeGroup,
  recolorBody,
  rotationFromAxes,
  rotationTo,
  shadedModel,
  sheet,
  spread,
} from "./helpers";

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

describe("sheet", () => {
  it("faces the side from which its rows run to the right and each row upwards", () => {
    const flat = sheet(spread(2, -1, 1).map((x) => spread(3, 0, 1).map((y): Vec3 => [x, y, 0])));
    const normals = flat.getAttribute("normal");
    expect(normals.count).toBe(2 * 3 * 2 * 3);
    for (let i = 0; i < normals.count; i += 1) expect(normals.getZ(i)).toBeCloseTo(1, 5);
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
      variant: { theme: "starter-kitchen", ingredient: null, layout: null, joined: null },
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

const apply = (rotation: readonly [number, number, number], v: Vector3): Vector3 =>
  v.clone().applyEuler(new Euler(rotation[0], rotation[1], rotation[2], "XYZ"));

describe("rotationTo", () => {
  it("turns +y towards the direction", () => {
    for (const d of [new Vector3(1, 0, 0), new Vector3(-1, 1, 0.5), new Vector3(0, 0, -1)]) {
      const out = apply(rotationTo([d.x, d.y, d.z]), new Vector3(0, 1, 0));
      expect(out.distanceTo(d.clone().normalize())).toBeLessThan(1e-6);
    }
  });
});

describe("rotationFromAxes", () => {
  it("maps own x to the first axis and own y towards the second, made orthogonal", () => {
    const rotation = rotationFromAxes([0, 0, 1], [0, 1, 0.5]);
    expect(apply(rotation, new Vector3(1, 0, 0)).distanceTo(new Vector3(0, 0, 1))).toBeLessThan(
      1e-6,
    );
    expect(apply(rotation, new Vector3(0, 1, 0)).distanceTo(new Vector3(0, 1, 0))).toBeLessThan(
      1e-6,
    );
  });
});

describe("leafOutline", () => {
  it("is a closed pointed shape of the given length and width with 2 * half points", () => {
    const outline = leafOutline(0.08, 0.045, 6);
    expect(outline).toHaveLength(12);
    const xs = outline.map(([x]) => x);
    const ys = outline.map(([, y]) => y);
    expect(Math.min(...xs)).toBeCloseTo(-0.04, 6);
    expect(Math.max(...xs)).toBeCloseTo(0.04, 6);
    expect(Math.max(...ys)).toBeCloseTo(0.0225, 6);
    expect(Math.min(...ys)).toBeCloseTo(-0.0225, 6);
    // The two tips are on the axis.
    expect(outline.filter(([, y]) => Math.abs(y) < 1e-9)).toHaveLength(2);
  });
});
