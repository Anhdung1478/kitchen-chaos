import { QUALITY_PRESETS } from "@kc/game-renderer";
import { BoxGeometry, Mesh, MeshStandardMaterial, Scene } from "three";
import { describe, expect, it, vi } from "vitest";
import { applyQuality } from "./quality";

function fakes(shadowsOn: boolean) {
  const material = new MeshStandardMaterial();
  const scene = new Scene();
  scene.add(new Mesh(new BoxGeometry(), material));
  const setPixelRatio = vi.fn<(r: number) => void>();
  const setQuality = vi.fn<(q: "low" | "medium" | "high") => void>();
  const renderer = { shadowMap: { enabled: shadowsOn }, setPixelRatio };
  return { material, scene, setPixelRatio, setQuality, renderer, kit: { setQuality } };
}

describe("applyQuality", () => {
  it("applies low: kit, shadow pass off, pixel ratio capped, materials recompiled on the toggle", () => {
    const f = fakes(true);
    const version = f.material.version;
    applyQuality({ ...f, devicePixelRatio: 2 }, "low");
    expect(f.setQuality).toHaveBeenCalledWith("low");
    expect(f.renderer.shadowMap.enabled).toBe(QUALITY_PRESETS.low.shadows);
    expect(f.setPixelRatio).toHaveBeenCalledWith(Math.min(2, QUALITY_PRESETS.low.maxPixelRatio));
    expect(f.material.version).toBeGreaterThan(version);
  });

  it("applies high with a pixel ratio of 3 and flags the materials when shadows come back on", () => {
    const f = fakes(false);
    const version = f.material.version;
    applyQuality({ ...f, devicePixelRatio: 3 }, "high");
    expect(f.setQuality).toHaveBeenCalledWith("high");
    expect(f.renderer.shadowMap.enabled).toBe(true);
    expect(f.setPixelRatio).toHaveBeenCalledWith(QUALITY_PRESETS.high.maxPixelRatio);
    expect(f.material.version).toBeGreaterThan(version);
  });

  it("leaves the materials alone when the shadow setting does not change", () => {
    const f = fakes(true);
    const version = f.material.version;
    applyQuality({ ...f, devicePixelRatio: 1 }, "medium");
    expect(f.material.version).toBe(version);
    expect(f.setPixelRatio).toHaveBeenCalledWith(1);
  });
});
