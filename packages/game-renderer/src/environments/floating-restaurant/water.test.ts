import { Box3, Color, DataTexture, ShaderMaterial, Texture, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { triangleCount } from "../../geometry";
import { createRendererKit, type RendererKit } from "../../kit";
import { QUALITY_PRESETS } from "../../scene/quality";
import { isDynamic } from "../../meta";
import { PALETTE, THEMES } from "../../style/palette";
import { layoutFromAscii } from "../ascii-layout";
import { LEVEL_FIXTURES } from "../fixtures";
import { isWaterPlane } from "../water-plane";
import { createWater, WATER } from "./water";

const kits: RendererKit[] = [];
const kit = (quality: "low" | "medium" | "high" = "high"): RendererKit => {
  const k = createRendererKit({ quality });
  kits.push(k);
  return k;
};
afterEach(() => {
  for (const k of kits.splice(0)) k.dispose();
});

/** The full water shader of the kit (the one with the waves), whichever the water draws at the moment. */
const full = (k: RendererKit): ShaderMaterial =>
  k.materials.custom("water:floating-restaurant", () => new ShaderMaterial());

const fixture = LEVEL_FIXTURES["floating-restaurant"];
const layout = layoutFromAscii("floating-restaurant", fixture.rows, fixture.crates);
const theme = THEMES["floating-restaurant"];

const UNIFORMS = [
  "uTime",
  "uDeep",
  "uShallow",
  "uFoam",
  "uShore",
  "uShoreRect",
  "uWaveAmp",
  "uMotion",
  "uStillTime",
  "uFogColor",
  "uCenter",
  "uFadeNear",
  "uFadeFar",
] as const;

describe("createWater", () => {
  it("is a shader material from the library with the water's uniforms and the kit's shared time", () => {
    const k = kit();
    const water = createWater(k, layout);
    expect(water.material).toBeInstanceOf(ShaderMaterial);
    expect(water.material).toBe(
      k.materials.custom("water:floating-restaurant", () => new ShaderMaterial()),
    );
    expect(water.mesh.material).toBe(water.material);
    for (const name of UNIFORMS) expect(water.material.uniforms, name).toHaveProperty(name);
    expect(water.material.uniforms["uTime"]).toBe(k.time);
    expect(water.material.lights).toBe(false);
    expect(water.material.fog).toBe(false);
    expect(water.mesh.receiveShadow).toBe(false);
    expect(water.mesh.castShadow).toBe(false);
  });

  it("takes its colours from the theme, in linear", () => {
    const water = createWater(kit(), layout);
    const u = water.material.uniforms;
    const same = (name: string, hex: number): void => {
      const value = u[name]?.value as Color;
      expect(value.equals(new Color(hex)), name).toBe(true);
    };
    same("uDeep", theme.ground);
    same("uShallow", theme.accentB);
    same("uFoam", PALETTE.white);
    same("uFogColor", theme.background);
    expect(u["uFadeNear"]?.value).toBe(22);
    expect(u["uFadeFar"]?.value).toBe(40);
    expect((u["uCenter"]?.value as { x: number; y: number }).x).toBe(8.5);
    expect((u["uCenter"]?.value as { x: number; y: number }).y).toBe(5);
  });

  it("samples a byte shore texture that covers the grid plus 2 tiles", () => {
    const water = createWater(kit(), layout);
    const texture = water.material.uniforms["uShore"]?.value as DataTexture;
    expect(texture).toBeInstanceOf(DataTexture);
    expect(texture.image.width).toBe((17 + 4) * 8);
    expect(texture.image.height).toBe((10 + 4) * 8);
    const rect = water.material.uniforms["uShoreRect"]?.value as {
      x: number;
      y: number;
      z: number;
      w: number;
    };
    expect(rect.x).toBeCloseTo(-2 - 1 / 16, 6);
    expect(rect.y).toBeCloseTo(-2 - 1 / 16, 6);
    expect(rect.z).toBe(21);
    expect(rect.w).toBe(14);
  });

  it("lies flat at y -0.25, 80 × 80, centred on the grid, a dynamic mesh marked as the water plane", () => {
    const water = createWater(kit(), layout);
    const box = new Box3().setFromObject(water.mesh);
    expect(box.getSize(new Vector3()).toArray()).toEqual([80, 0, 80]);
    expect(box.getCenter(new Vector3()).toArray()).toEqual([8.5, WATER.y, 5]);
    expect(WATER.y).toBe(-0.25);
    expect(isWaterPlane(water.mesh)).toBe(true);
    expect(water.mesh.children).toHaveLength(0);
    expect(isDynamic(water.mesh)).toBe(true);
  });

  it("scales with quality: a flat quad at low, a reduced 80 × 80 grid at medium, the full 160 × 160 at high", () => {
    const k = kit();
    const water = createWater(k, layout);
    expect(full(k).uniforms["uWaveAmp"]?.value).toBe(0.03);
    expect(triangleCount(water.mesh)).toBe(51_200);
    k.setQuality("low");
    expect(full(k).uniforms["uWaveAmp"]?.value).toBe(0);
    expect(triangleCount(water.mesh)).toBe(2);
    k.setQuality("medium");
    expect(full(k).uniforms["uWaveAmp"]?.value).toBe(0.03);
    expect(triangleCount(water.mesh)).toBe(2 * QUALITY_PRESETS.medium.waterSegments ** 2);
    k.setQuality("high");
    expect(full(k).uniforms["uWaveAmp"]?.value).toBe(0.03);
    expect(triangleCount(water.mesh)).toBe(51_200);
  });

  it("picks the cheap shader at low (no caustics, no sines) and the full one at medium and high", () => {
    const k = kit("low");
    const water = createWater(k, layout);
    const low = water.material;
    expect(low).toBe(
      k.materials.custom("water-flat:floating-restaurant", () => new ShaderMaterial()),
    );
    expect(low.fragmentShader).not.toMatch(/sin\(/);
    expect(low.fragmentShader).toContain("smoothstep(uFadeNear, uFadeFar");
    expect(low.fragmentShader).toContain("#include <colorspace_fragment>");
    expect(low.vertexShader).not.toContain("uWaveAmp");
    for (const name of ["uDeep", "uShallow", "uShore", "uShoreRect", "uCenter"])
      expect(low.uniforms, name).toHaveProperty(name);
    for (const quality of ["medium", "high"] as const) {
      k.setQuality(quality);
      expect(water.mesh.material, quality).toBe(
        k.materials.custom("water:floating-restaurant", () => new ShaderMaterial()),
      );
      expect(water.material.fragmentShader, quality).toMatch(/sin\(/);
    }
    k.setQuality("low");
    expect(water.mesh.material).toBe(low);
  });

  it("holds still under reduced motion: no waves, one quad, caustics and foam fixed in time; back on when it ends", () => {
    const k = kit("high");
    const water = createWater(k, layout);
    const u = water.material.uniforms;
    expect(u["uMotion"]?.value).toBe(1);
    k.setReducedMotion(true);
    expect(u["uMotion"]?.value).toBe(0);
    expect(u["uWaveAmp"]?.value).toBe(0);
    expect(triangleCount(water.mesh)).toBe(2);
    expect(water.material.fragmentShader).toContain("mix(uStillTime, uTime, uMotion)");
    k.setReducedMotion(false);
    expect(u["uMotion"]?.value).toBe(1);
    expect(u["uWaveAmp"]?.value).toBe(0.03);
    expect(triangleCount(water.mesh)).toBe(51_200);
  });

  it("starts still on a kit that already has reduced motion on, and follows quality while it does", () => {
    const k = createRendererKit({ quality: "medium", reducedMotion: true });
    kits.push(k);
    const water = createWater(k, layout);
    expect(full(k).uniforms["uMotion"]?.value).toBe(0);
    expect(triangleCount(water.mesh)).toBe(2);
    k.setQuality("high");
    expect(triangleCount(water.mesh)).toBe(2);
    expect(water.material.uniforms["uWaveAmp"]?.value).toBe(0);
  });

  it("starts flat on a low-quality kit, and both planes live in the kit's geometry cache", () => {
    const k = kit("low");
    const water = createWater(k, layout);
    expect(full(k).uniforms["uWaveAmp"]?.value).toBe(0);
    expect(triangleCount(water.mesh)).toBe(2);
    const flat = water.mesh.geometry;
    k.setQuality("high");
    const waves = water.mesh.geometry;
    k.setQuality("low");
    expect(water.mesh.geometry).toBe(flat);
    k.setQuality("high");
    expect(water.mesh.geometry).toBe(waves);
    expect(k.geometries.stats().entries).toBeGreaterThanOrEqual(2);
  });

  it("disposes its shore texture once and stops following quality changes", () => {
    const k = kit();
    const water = createWater(k, layout);
    const texture = water.material.uniforms["uShore"]?.value as Texture;
    const spy = vi.fn();
    texture.addEventListener("dispose", spy);
    water.dispose();
    water.dispose();
    expect(spy).toHaveBeenCalledTimes(1);
    const geometry = water.mesh.geometry;
    k.setQuality("low");
    expect(water.mesh.geometry).toBe(geometry);
    k.setReducedMotion(true);
    expect(water.mesh.geometry).toBe(geometry);
  });

  it("writes deterministic shaders: no randomness, colour space conversion at the end", () => {
    const water = createWater(kit(), layout);
    const { vertexShader, fragmentShader } = water.material;
    expect(vertexShader).toContain("uWaveAmp");
    expect(fragmentShader).toContain("#include <colorspace_fragment>");
    expect(fragmentShader).toContain("smoothstep(uFadeNear, uFadeFar");
    expect(`${vertexShader}${fragmentShader}`).not.toMatch(/random|rand\(/i);
  });
});
