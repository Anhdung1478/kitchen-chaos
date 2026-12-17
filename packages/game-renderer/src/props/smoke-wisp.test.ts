import { ShaderMaterial } from "three";
import { describe, expect, it } from "vitest";
import { createGeometryCache, triangleCount } from "../geometry.js";
import { createMaterialLibrary } from "../materials.js";
import { createSmokeWisp } from "./smoke-wisp.js";

describe("createSmokeWisp", () => {
  it("shares geometry and material between wisps", () => {
    const materials = createMaterialLibrary();
    const geometries = createGeometryCache();
    const a = createSmokeWisp(materials, geometries);
    const b = createSmokeWisp(materials, geometries);
    expect(a).not.toBe(b);
    expect(a.geometry).toBe(b.geometry);
    expect(a.material).toBe(b.material);
    expect(a.name).toBe("smoke-wisp");
    expect(a.castShadow).toBe(false);
    expect(geometries.stats().entries).toBe(1);
    expect(materials.stats().created).toBe(8);
  });

  it("has three rounded puffs (240 triangles) and reads the shared time uniform", () => {
    const materials = createMaterialLibrary();
    const wisp = createSmokeWisp(materials, createGeometryCache());
    expect(triangleCount(wisp.geometry)).toBe(240);
    expect(wisp.material).toBeInstanceOf(ShaderMaterial);
    const uniforms = (wisp.material as ShaderMaterial).uniforms;
    expect(uniforms["uTime"]).toBe(materials.time);
    expect(Object.keys(wisp.geometry.attributes).sort()).toEqual([
      "color",
      "normal",
      "position",
      "uv",
    ]);
  });
});
