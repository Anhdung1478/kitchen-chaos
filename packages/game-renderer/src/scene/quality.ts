import { NeutralToneMapping, PCFShadowMap, SRGBColorSpace } from "three";
import type { QualityLevel } from "../types";

export interface AoSettings {
  readonly aoRadius: number;
  readonly distanceFalloff: number;
  readonly intensity: number;
  readonly quality: "performance" | "low" | "medium" | "high" | "ultra";
  readonly halfRes: boolean;
}

export interface BloomSettings {
  readonly threshold: number;
  readonly intensity: number;
  readonly radius: number;
}

export interface QualitySettings {
  readonly shadows: boolean;
  readonly shadowMapSize: number;
  readonly shadowRadius: number;
  readonly ao: AoSettings | null;
  /** Halos round the lamps (overlays/glow.ts). */
  readonly glow: boolean;
  readonly bloom: BloomSettings | null;
  readonly particleScale: number;
  readonly maxPixelRatio: number;
  readonly waterWaves: boolean;
  /** Grid segments per side of the water plane: 1 is a flat quad. */
  readonly waterSegments: number;
}

export const QUALITY_PRESETS: Readonly<Record<QualityLevel, QualitySettings>> = Object.freeze({
  low: Object.freeze({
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
  }),
  medium: Object.freeze({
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
  }),
  high: Object.freeze({
    shadows: true,
    shadowMapSize: 2048,
    shadowRadius: 4,
    ao: Object.freeze({
      aoRadius: 0.8,
      distanceFalloff: 0.3,
      intensity: 2.5,
      quality: "medium",
      halfRes: true,
    } as const),
    glow: true,
    bloom: Object.freeze({ threshold: 0.85, intensity: 0.5, radius: 0.6 }),
    particleScale: 1,
    maxPixelRatio: 2,
    waterWaves: true,
    waterSegments: 160,
  }),
});

/** three r187 has no PCFSoftShadowMap: soft edges come from shadow.radius. */
export const RENDER_SETTINGS = Object.freeze({
  toneMapping: NeutralToneMapping,
  toneMappingExposure: 1,
  outputColorSpace: SRGBColorSpace,
  shadowMapType: PCFShadowMap,
});
