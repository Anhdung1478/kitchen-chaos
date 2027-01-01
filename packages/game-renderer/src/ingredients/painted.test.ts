import { Mesh, type BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { createRendererKit, type RendererKit } from "../kit";
import { getModelMeta } from "../meta";
import { merge, paint, revolve, span, tones } from "../paint";
import { expectSameModel, measure } from "../testing/model-assertions";
import { registerIngredient } from "./common";
import { burntPainted, paintedGeometry, paintedModel, type PaintedLook } from "./painted";

const TONES = tones({ light: "#e8b060", dark: "#9a5a20" });

/** A lofted blob in two tones, away from the origin and above the ground. */
function blob(): BufferGeometry {
  const { geometry } = revolve(
    (u) => [0.1 * Math.sin(u * Math.PI), 0.3 - 0.06 * Math.cos(u * Math.PI)],
    span(8),
    12,
  );
  paint(geometry, (p) => (p[0] > 0 ? TONES.light : TONES.dark));
  return merge([geometry]).translate(0.4, 0, -0.2);
}

const LOOK: PaintedLook = { build: blob, material: "glossy", layer: "topping", pieces: 2 };

function kitWithBlob(): RendererKit {
  const kit = createRendererKit();
  registerIngredient(kit.registry, "bread", {
    cooked: (ctx) => paintedModel(ctx, "bread", "cooked", LOOK),
    burnt: (ctx) => burntPainted(ctx, "bread", "cooked", LOOK),
  });
  return kit;
}

const meshOf = (object: unknown): Mesh => {
  if (object instanceof Mesh) return object;
  throw new Error("not a mesh");
};

describe("paintedModel", () => {
  it("is grounded, centred, has the meta and shares its geometry", () => {
    const kit = kitWithBlob();
    const a = meshOf(kit.registry.createSync("ingredient:bread:cooked"));
    const b = meshOf(kit.registry.createSync("ingredient:bread:cooked"));
    const { box } = measure(a);
    expect(box.min.y).toBeCloseTo(0, 5);
    expect(box.min.x + box.max.x).toBeCloseTo(0, 5);
    expect(box.min.z + box.max.z).toBeCloseTo(0, 5);
    expect(a.castShadow).toBe(true);
    expect(a.material).toBe(kit.materials.glossy);
    expect(getModelMeta(a)).toMatchObject({
      key: "ingredient:bread:cooked",
      family: "ingredient",
      blockout: false,
      footprint: [0.25, 0.25],
      layer: "topping",
      pieces: 2,
    });
    expect(b.geometry).toBe(a.geometry);
    expect(a.geometry.boundingBox).not.toBeNull();
    kit.dispose();
  });

  it("is the same in two fresh kits and releases with the kit", () => {
    const one = kitWithBlob();
    const two = kitWithBlob();
    expectSameModel(
      one.registry.createSync("ingredient:bread:cooked"),
      two.registry.createSync("ingredient:bread:cooked"),
    );
    one.dispose();
    two.dispose();
    const stats = one.geometries.stats();
    expect(stats.entries).toBe(0);
    expect(stats.disposed).toBe(stats.created);
  });

  it("keeps the colours of the build when the light is off", () => {
    const kit = createRendererKit();
    const unlit = paintedGeometry(kit, "test:unlit", { ...LOOK, light: false });
    const lit = paintedGeometry(kit, "test:lit", LOOK);
    const source = Array.from(blob().getAttribute("color").array);
    expect(Array.from(unlit.getAttribute("color").array)).toEqual(source);
    expect(Array.from(lit.getAttribute("color").array)).not.toEqual(source);
    kit.dispose();
  });
});

describe("burntPainted", () => {
  it("is a black copy of its source with a smoke wisp, built before or after it", () => {
    const kit = kitWithBlob();
    const burnt = kit.registry.createSync("ingredient:bread:burnt");
    const source = meshOf(kit.registry.createSync("ingredient:bread:cooked"));
    expect(measure(burnt).meanLuminance).toBeLessThan(0.05);
    const wisp = burnt.getObjectByName("smoke-wisp");
    expect(wisp).toBeDefined();
    expect(getModelMeta(burnt)).toMatchObject({ layer: "topping", pieces: 2 });
    const char = meshOf(burnt.children[0]);
    expect(char.material).toBe(kit.materials.matte);
    expect(char.geometry).toBe(kit.geometries.peek("ingredient:bread:burnt"));
    expect(source.geometry).toBe(kit.geometries.peek("ingredient:bread:cooked"));
    expect(char.geometry.getAttribute("position").count).toBe(
      source.geometry.getAttribute("position").count,
    );
    kit.dispose();
  });
});
