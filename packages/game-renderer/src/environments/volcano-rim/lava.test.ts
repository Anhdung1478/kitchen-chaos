import { Box3, ShaderMaterial, Vector3 } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { triangleCount } from "../../geometry";
import { createRendererKit, type RendererKit } from "../../kit";
import { isDynamic } from "../../meta";
import { fixtureLayoutOf } from "../fixtures";
import { isWaterPlane } from "../water-plane";
import { createLava, LAVA } from "./lava";

const kits: RendererKit[] = [];
const kit = (quality: "low" | "medium" | "high" = "high", reducedMotion = false): RendererKit => {
  const k = createRendererKit({ quality, reducedMotion });
  kits.push(k);
  return k;
};
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

const layout = fixtureLayoutOf("volcano-rim");
const shader = (mesh: { material: unknown }): ShaderMaterial => mesh.material as ShaderMaterial;

describe("the lava", () => {
  it("lies flat at y -0.3 round the grid, a dynamic mesh marked like a water plane, two triangles", () => {
    const { mesh } = createLava(kit(), layout);
    const box = new Box3().setFromObject(mesh);
    expect(box.getSize(new Vector3()).toArray()).toEqual([LAVA.size, 0, LAVA.size]);
    const middle = box.getCenter(new Vector3());
    expect([middle.x, middle.z]).toEqual([8.5, 5.5]);
    expect(middle.y).toBeCloseTo(LAVA.y, 6);
    expect(isWaterPlane(mesh)).toBe(true);
    expect(isDynamic(mesh)).toBe(true);
    expect(triangleCount(mesh)).toBe(2);
    expect(mesh.castShadow || mesh.receiveShadow).toBe(false);
  });

  it("drifts at medium and high quality, and is a flat colour that never moves at low", () => {
    const k = kit("low");
    const { mesh } = createLava(k, layout);
    const flat = shader(mesh);
    expect(triangleCount(mesh)).toBe(2);
    expect(flat.uniforms).not.toHaveProperty("uTime");
    expect(flat.fragmentShader).not.toMatch(/sin\(|for \(/);
    for (const quality of ["medium", "high"] as const) {
      k.setQuality(quality);
      expect(shader(mesh)).not.toBe(flat);
      expect(shader(mesh).uniforms["uTime"]).toBe(k.time);
      expect(shader(mesh).uniforms["uMotion"]?.value).toBe(1);
    }
    k.setQuality("low");
    expect(shader(mesh)).toBe(flat);
  });

  it("holds its plates still under reduced motion, and moves again afterwards", () => {
    const k = kit("high", true);
    const { mesh } = createLava(k, layout);
    const { uniforms, fragmentShader } = shader(mesh);
    expect(uniforms["uMotion"]?.value).toBe(0);
    expect(fragmentShader).toContain("mix(uStillTime, uTime, uMotion)");
    k.setReducedMotion(false);
    expect(uniforms["uMotion"]?.value).toBe(1);
  });

  it("stops following the kit once it is disposed", () => {
    const k = kit("high");
    const { mesh, dispose } = createLava(k, layout);
    const before = mesh.material;
    dispose();
    dispose();
    k.setQuality("low");
    expect(mesh.material).toBe(before);
  });
});
