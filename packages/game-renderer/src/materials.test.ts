import { MeshBasicMaterial, MeshStandardMaterial } from "three";
import { describe, expect, it } from "vitest";
import { createMaterialLibrary, instancedMaterial } from "./materials.js";

describe("createMaterialLibrary", () => {
  it("returns the same shared instance every time", () => {
    const m = createMaterialLibrary();
    expect(m.matte).toBe(m.matte);
    expect(m.matte).not.toBe(m.glossy);
  });

  it("applies the settings from MATERIAL_SETTINGS and names materials", () => {
    const m = createMaterialLibrary();
    expect(m.matte).toBeInstanceOf(MeshStandardMaterial);
    expect(m.matte.roughness).toBe(0.82);
    expect(m.satin.metalness).toBe(0.2);
    expect(m.translucent.opacity).toBe(0.55);
    expect(m.translucent.transparent).toBe(true);
    expect(m.translucent.depthWrite).toBe(false);
    expect(m.matte.vertexColors).toBe(true);
    expect(m.matte.name).toBe("matte");
    expect(m.unlit).toBeInstanceOf(MeshBasicMaterial);
    expect(m.unlit.toneMapped).toBe(false);
    expect(m.unlit.vertexColors).toBe(true);
    expect(m.shadowBlob.vertexColors).toBe(false);
    expect(m.shadowBlob.color.getHex()).toBe(0);
    expect(m.shadowBlob.opacity).toBe(0.28);
    expect(m.shadowBlob.transparent).toBe(true);
    expect(m.shadowBlob.depthWrite).toBe(false);
    expect(m.time).toEqual({ value: 0 });
  });

  it("makes a custom material once per name", () => {
    const m = createMaterialLibrary();
    let calls = 0;
    const make = (): MeshBasicMaterial => {
      calls += 1;
      return new MeshBasicMaterial();
    };
    const first = m.custom("x", make);
    expect(m.custom("x", make)).toBe(first);
    expect(calls).toBe(1);
    expect(first.name).toBe("x");
  });

  it("disposes every material exactly once", () => {
    const m = createMaterialLibrary();
    const custom = m.custom("x", () => new MeshBasicMaterial());
    const all = [
      m.matte,
      m.glossy,
      m.satin,
      m.liquid,
      m.translucent,
      m.unlit,
      m.shadowBlob,
      custom,
    ];
    const fired = new Map(all.map((mat) => [mat, 0]));
    for (const mat of all) {
      mat.addEventListener("dispose", () => fired.set(mat, (fired.get(mat) ?? 0) + 1));
    }
    expect(m.stats()).toEqual({ created: 8, disposed: 0 });
    m.dispose();
    m.dispose();
    for (const mat of all) expect(fired.get(mat)).toBe(1);
    expect(m.stats().disposed).toBe(m.stats().created);
  });

  it("refuses new custom materials after dispose", () => {
    const m = createMaterialLibrary();
    m.dispose();
    expect(() => m.custom("late", () => new MeshBasicMaterial())).toThrow(/dispose/);
  });

  it("gives instanced meshes their own clone of a library material, one per colour mode", () => {
    const m = createMaterialLibrary();
    const plain = instancedMaterial(m, m.matte);
    const colored = instancedMaterial(m, m.matte, true);
    expect(plain).not.toBe(m.matte);
    expect(colored).not.toBe(plain);
    expect(instancedMaterial(m, m.matte)).toBe(plain);
    expect(instancedMaterial(m, m.matte, true)).toBe(colored);
    expect(plain.roughness).toBe(m.matte.roughness);
    expect(plain.vertexColors).toBe(true);
    expect(instancedMaterial(m, m.unlit).toneMapped).toBe(false);
    m.dispose();
    expect(m.stats().disposed).toBe(m.stats().created);
  });
});
