import type { BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { charredCopy, linearRgb, triangleCount } from "./geometry";
import {
  LIFT,
  bothSides,
  dabs,
  hash,
  hex,
  lit,
  loft,
  merge,
  noise,
  paint,
  relight,
  revolve,
  ribbon,
  span,
  surface,
  tones,
  trace,
  tube,
  type Rgb,
  type V3,
} from "./paint";

const plane = (u: number, v: number): V3 => [v, 0, u];
const flat = (): BufferGeometry => surface(plane, span(2), span(2));
const GREY: Rgb = [0.5, 0.4, 0.3];

const values = (g: BufferGeometry, name: string): number[] =>
  Array.from(g.getAttribute(name).array);

function expectSound(g: BufferGeometry): void {
  const count = g.getAttribute("position").count;
  expect(count).toBeGreaterThan(0);
  expect(g.getAttribute("normal").count).toBe(count);
  expect(g.getAttribute("color").count).toBe(count);
  for (const name of ["position", "normal", "color"]) {
    expect(values(g, name).every(Number.isFinite), name).toBe(true);
  }
  const n = g.getAttribute("normal");
  for (let i = 0; i < count; i += 1) {
    expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 4);
  }
}

describe("hash and noise", () => {
  it("are deterministic and in range", () => {
    for (const i of span(50, -3, 3)) {
      const h = hash(i, i * 2, i * 3, 4);
      const n = noise([i, i * 2, i * 3], 5, 4);
      expect(h).toBe(hash(i, i * 2, i * 3, 4));
      expect(n).toBe(noise([i, i * 2, i * 3], 5, 4));
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(1);
    }
  });
});

describe("forms", () => {
  const ball = (u: number): [number, number] => [0.1 * Math.sin(u * Math.PI), 0.2 * u];
  const forms: Record<string, () => BufferGeometry> = {
    loft: () =>
      loft([
        [
          [0, 0, 0],
          [1, 0, 0],
        ],
        [
          [0, 0, 1],
          [1, 0, 1],
        ],
      ]),
    surface: flat,
    tube: () =>
      tube(
        (u) => [u * 0.3, 0, 0],
        (u) => 0.05 * Math.sin(u * Math.PI),
        span(4),
        8,
      ).geometry,
    revolve: () => revolve(ball, span(6), 8).geometry,
  };

  it.each(Object.entries(forms))("%s gives a painted form with unit normals", (_name, make) => {
    expectSound(paint(make(), () => GREY));
  });

  it("paint changes colours only", () => {
    const g = flat();
    const position = values(g, "position");
    const normal = values(g, "normal");
    paint(g, () => GREY);
    expect(values(g, "position")).toEqual(position);
    expect(values(g, "normal")).toEqual(normal);
    expect(g.getAttribute("color").getX(0)).toBeCloseTo(GREY[0], 6);
  });

  it("relight keeps positions and changes colours, as lit does", () => {
    const g = paint(flat(), () => GREY);
    const position = values(g, "position");
    const colour = values(g, "color");
    relight(g);
    expect(values(g, "position")).toEqual(position);
    expect(values(g, "color")).not.toEqual(colour);
    const expected = lit(GREY, [0, 0, 0], [0, 1, 0], { floor: 0 });
    expect(g.getAttribute("color").getX(0)).toBeCloseTo(expected[0], 5);
  });

  it("bothSides doubles the triangles and merge adds the counts up", () => {
    const one = triangleCount(flat());
    expect(triangleCount(bothSides(paint(flat(), () => GREY)))).toBe(one * 2);
    const merged = merge([paint(flat(), () => GREY), bothSides(paint(flat(), () => GREY))]);
    expect(triangleCount(merged)).toBe(one * 3);
    expectSound(merged);
  });

  it("ribbons and dabs lie LIFT above their surface", () => {
    const strip = ribbon(
      trace(plane, [0, 0.5], [1, 0.5], 4),
      () => 0.1,
      () => GREY,
    );
    const marks = dabs([
      { p: [0.5, 0, 0.5], n: [0, 1, 0], size: 0.1, colour: GREY },
      { p: [0.2, 0, 0.2], n: [0, 1, 0], size: 0.1, colour: GREY, rim: GREY },
    ]);
    for (const g of [strip, marks]) {
      expectSound(g);
      const p = g.getAttribute("position");
      for (let i = 0; i < p.count; i += 1) expect(p.getY(i)).toBeCloseTo(LIFT, 6);
    }
  });

  it("a painted form can be charred", () => {
    const g = paint(revolve(ball, span(6), 8).geometry, () => GREY);
    const black = charredCopy(g, 1);
    expect(black.getAttribute("position").count).toBe(g.getAttribute("position").count);
  });
});

describe("tones", () => {
  it("keeps the shape of a palette and converts every colour", () => {
    const out = tones({ skin: "#804020", ring: ["#ffffff", "#000000"], deep: { core: "#336699" } });
    expect(Object.keys(out)).toEqual(["skin", "ring", "deep"]);
    expect(out.skin).toEqual(linearRgb(0x804020));
    expect(out.skin).toEqual(hex("#804020"));
    expect(out.ring).toHaveLength(2);
    expect(out.ring[0]).toEqual([1, 1, 1]);
    expect(out.ring[1]).toEqual([0, 0, 0]);
    expect(out.deep.core).toEqual(linearRgb(0x336699));
  });
});
