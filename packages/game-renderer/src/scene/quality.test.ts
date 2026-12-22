import { NeutralToneMapping, PCFShadowMap, SRGBColorSpace } from "three";
import { describe, expect, it } from "vitest";
import { QUALITY_PRESETS, RENDER_SETTINGS } from "./quality";

describe("QUALITY_PRESETS", () => {
  it("holds exactly the low numbers", () => {
    expect(QUALITY_PRESETS.low).toEqual({
      shadows: false,
      shadowMapSize: 0,
      shadowRadius: 0,
      ao: null,
      glow: false,
      bloom: null,
      particleScale: 0.4,
      maxPixelRatio: 1,
      waterWaves: false,
      waterSegments: 1,
    });
  });

  it("holds exactly the medium numbers", () => {
    expect(QUALITY_PRESETS.medium).toEqual({
      shadows: true,
      shadowMapSize: 1024,
      shadowRadius: 3,
      ao: null,
      glow: true,
      bloom: null,
      particleScale: 0.75,
      maxPixelRatio: 1.5,
      waterWaves: true,
      waterSegments: 80,
    });
  });

  it("holds exactly the high numbers", () => {
    expect(QUALITY_PRESETS.high).toEqual({
      shadows: true,
      shadowMapSize: 2048,
      shadowRadius: 4,
      ao: { aoRadius: 0.8, distanceFalloff: 0.3, intensity: 2.5, quality: "medium", halfRes: true },
      glow: true,
      bloom: { threshold: 0.85, intensity: 0.5, radius: 0.6 },
      particleScale: 1,
      maxPixelRatio: 2,
      waterWaves: true,
      waterSegments: 160,
    });
    expect(QUALITY_PRESETS.high.ao?.quality).toBe("medium");
    expect(QUALITY_PRESETS.low.ao).toBeNull();
  });

  it("is frozen all the way down", () => {
    expect(Object.isFrozen(QUALITY_PRESETS)).toBe(true);
    for (const level of ["low", "medium", "high"] as const) {
      expect(Object.isFrozen(QUALITY_PRESETS[level])).toBe(true);
    }
    expect(Object.isFrozen(QUALITY_PRESETS.high.ao)).toBe(true);
    expect(Object.isFrozen(QUALITY_PRESETS.high.bloom)).toBe(true);
    expect(() => {
      (QUALITY_PRESETS.low as { shadows: boolean }).shadows = true;
    }).toThrow(TypeError);
  });
});

describe("RENDER_SETTINGS", () => {
  it("uses neutral tone mapping, sRGB output and plain PCF shadows", () => {
    expect(RENDER_SETTINGS).toEqual({
      toneMapping: NeutralToneMapping,
      toneMappingExposure: 1,
      outputColorSpace: SRGBColorSpace,
      shadowMapType: PCFShadowMap,
    });
    expect(Object.isFrozen(RENDER_SETTINGS)).toBe(true);
  });
});
