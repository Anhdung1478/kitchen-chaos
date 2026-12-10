import { hostConsole } from "../host-console";
import { BoxGeometry, Group, Mesh, type Object3D } from "three";
import { describe, expect, it } from "vitest";
import { createRendererKit } from "../kit";
import { setModelMeta, markDynamic } from "../meta";
import {
  captureConsole,
  expectDistinctLooks,
  expectFitsFootprint,
  expectIngredientFamily,
  expectNoNewResources,
  expectOnGround,
  expectWithinBudget,
  measure,
} from "./model-assertions";

function box(kit: ReturnType<typeof createRendererKit>, w: number, y = 0): Mesh {
  const geometry = kit.geometries.get(`test:box:${w}`, () => new BoxGeometry(w, 0.2, w));
  const mesh = new Mesh(geometry, kit.materials.matte);
  mesh.position.y = y + 0.1;
  return mesh;
}

describe("measure", () => {
  const kit = createRendererKit();
  it("reports size, triangles and draw calls, skipping invisible and dynamic parts in the signature", () => {
    const root = new Group();
    const a = box(kit, 0.4);
    const hidden = box(kit, 0.5);
    hidden.visible = false;
    const dyn = box(kit, 0.6);
    markDynamic(dyn);
    root.add(a, hidden, dyn);
    const m = measure(root);
    expect(m.drawCalls).toBe(2);
    expect(m.triangles).toBe(24);
    expect(m.signature).toBe(`${a.geometry.uuid}/${kit.materials.matte.uuid}`);
    expect(m.size.x).toBeCloseTo(0.6, 5);
    expect(m.materials.has(kit.materials.matte)).toBe(true);
  });

  it("ignores the smoke wisp in the box", () => {
    const burnt = kit.registry.createSync("ingredient:bread:burnt");
    expect(measure(burnt).box.max.y).toBeLessThan(0.4);
  });
});

describe("assertions", () => {
  const kit = createRendererKit();
  it("expectFitsFootprint fails for a box that is too wide, with the box in the message", () => {
    const wide = box(kit, 1.2);
    expect(() => expectFitsFootprint(wide, 0.5, 0.5, 1)).toThrow(/box/i);
    expect(() => expectFitsFootprint(box(kit, 0.9), 0.5, 0.5, 1)).not.toThrow();
  });

  it("expectOnGround checks the lowest point", () => {
    expect(() => expectOnGround(box(kit, 0.4))).not.toThrow();
    expect(() => expectOnGround(box(kit, 0.4, 0.1))).toThrow();
  });

  it("expectWithinBudget handles a null triangle budget", () => {
    const g = new Group();
    g.add(box(kit, 0.4));
    expect(() => expectWithinBudget(g, "effects")).not.toThrow();
    expect(() => expectWithinBudget(g, "ingredient")).not.toThrow();
    const many = new Group();
    for (let i = 0; i < 3; i += 1) many.add(box(kit, 0.4));
    expect(() => expectWithinBudget(many, "ingredient")).toThrow();
  });

  it("expectNoNewResources passes for a template and fails for a factory that allocates", () => {
    const k = createRendererKit();
    expect(() => expectNoNewResources(k, "station:sink")).not.toThrow();
    let n = 0;
    k.registry.register(
      "station:trash",
      (ctx) => {
        n += 1;
        return new Mesh(
          ctx.kit.geometries.get(`leak:${n}`, () => new BoxGeometry(1, 1, 1)),
          ctx.kit.materials.matte,
        );
      },
      { replace: true, mode: "fresh" },
    );
    expect(() => expectNoNewResources(k, "station:trash")).toThrow();
    k.dispose();
  });

  it("expectDistinctLooks fails for two clones of one template and honours exempt pairs", () => {
    const template = box(kit, 0.4);
    const looks: Record<string, Object3D> = { a: template.clone(), b: template.clone() };
    expect(() => expectDistinctLooks(looks)).toThrow();
    expect(() => expectDistinctLooks(looks, [["b", "a"]])).not.toThrow();
    expect(() => expectDistinctLooks({ a: box(kit, 0.4), b: box(kit, 0.3) })).not.toThrow();
  });

  it("expectIngredientFamily fails on blockouts that cannot pass (not distinct or no wisp)", () => {
    const k = createRendererKit();
    expect(() => expectIngredientFamily(k, "cucumber")).toThrow();
    k.dispose();
  });

  it("captureConsole collects and restores", () => {
    const original = hostConsole.warn;
    const spy = captureConsole();
    hostConsole.warn("x");
    hostConsole.log("y");
    spy.restore();
    expect(spy.warnings).toContain("x");
    expect(hostConsole.warn).toBe(original);
  });

  it("setModelMeta stores plain JSON", () => {
    const g = new Group();
    setModelMeta(g, {
      key: "station:sink",
      family: "station",
      blockout: false,
      anchors: {},
      footprint: [0.5, 0.5],
    });
    expect(JSON.parse(JSON.stringify(g.userData))).toEqual(g.userData);
  });
});
