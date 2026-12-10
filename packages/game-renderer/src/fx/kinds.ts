import { linearRgb } from "../geometry.js";
import { CHEF_STYLES, FOOD, PALETTE, SLOT_COLOR_HEX } from "../style/palette.js";
import type { ColorValue } from "../types.js";

/** The six particle looks: one InstancedMesh, so one draw call, each. */
export type ParticleLook = "puff" | "spark" | "fleck" | "confetti" | "flame" | "drop";
export const PARTICLE_LOOKS: readonly ParticleLook[] = [
  "puff",
  "spark",
  "fleck",
  "confetti",
  "flame",
  "drop",
];
/** Particles per look at every quality: a quality change scales emission, never the pools. */
export const LOOK_CAPACITY: Readonly<Record<ParticleLook, number>> = {
  puff: 384,
  spark: 256,
  fleck: 128,
  confetti: 256,
  flame: 128,
  drop: 96,
};

export const FX_BURST_KINDS = [
  "chopFlecks",
  "confetti",
  "dashPuff",
  "splash",
  "steamPuff",
  "extinguish",
  "sparkle",
] as const;
export type FxBurstKind = (typeof FX_BURST_KINDS)[number];
export const FX_LOOP_KINDS = [
  "steam",
  "frySpatter",
  "grillSmoke",
  "smoke",
  "flames",
  "extinguisherSpray",
] as const;
export type FxLoopKind = (typeof FX_LOOP_KINDS)[number];

type Range = readonly [min: number, max: number];

/**
 * One stream of particles of one look. A burst spawns `count` at once; a loop spawns `count` per second. Every
 * distance, speed and acceleration is multiplied by the effect's `scale` option.
 */
export interface EmitterSpec {
  readonly look: ParticleLook;
  /** Burst: particles. Loop: particles per second at intensity 1. Both × the quality's particleScale. */
  readonly count: number;
  /** Linear rgb triples, one picked at random per particle; null takes the effect's `color` option. */
  readonly rgb: Float32Array | null;
  /** Upward speed. */
  readonly vy: Range;
  /** Horizontal speed away from the centre, at a random azimuth (evenly spaced ones when `ring`). */
  readonly outward: Range;
  readonly ring: boolean;
  /** Extra horizontal velocity, uniform in ±spread on x and z. */
  readonly spread: number;
  /** Spawn offset, uniform in ±jitter on x and z. */
  readonly jitter: number;
  /** Spawn height above the emission point. */
  readonly lift: number;
  /** Replaces the outward and upward velocity: `speed` along the effect's direction within a cone. */
  readonly cone: { readonly speed: number; readonly halfAngle: number } | null;
  readonly size: Range;
  readonly grow: number;
  readonly life: Range;
  readonly gravity: number;
  readonly drag: number;
  readonly spin: number;
}

/** Linear rgb triples; `gain` above 1 lets a lit white stay white under a dim light (night themes). */
function rgbOf(colors: readonly ColorValue[], gain = 1): Float32Array {
  return new Float32Array(colors.flatMap((hex) => linearRgb(hex).map((c) => c * gain)));
}

/**
 * White puffs are lit (materials.matte), so under the night market's dim warm light an albedo of 1 turns them tan
 * and steam stops reading as steam. Instance colours are floats, so a gain above 1 brightens them without a shader;
 * in daylight the extra simply saturates to white.
 */
const WHITE_GAIN = 2.6;

/** The hex colour moved `amount` of the way to white, channel by channel in sRGB. */
function lighten(hex: ColorValue, amount: number): ColorValue {
  const channel = (shift: number): number => {
    const c = (hex >> shift) & 255;
    return Math.round(c + (255 - c) * amount) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}

/** White in linear space: the instance colour that leaves the vertex colours (the flame gradient) as they are. */
const UNTINTED = new Float32Array([1, 1, 1]);
const DEG = Math.PI / 180;

const BASE: Omit<EmitterSpec, "look" | "count" | "rgb" | "size" | "life"> = {
  vy: [0, 0],
  outward: [0, 0],
  ring: false,
  spread: 0,
  jitter: 0,
  lift: 0,
  cone: null,
  grow: 1,
  gravity: 0,
  drag: 0,
  spin: 0,
};
type EmitterInput = Partial<EmitterSpec> &
  Pick<EmitterSpec, "look" | "count" | "rgb" | "size" | "life">;
const emitter = (spec: EmitterInput): EmitterSpec => Object.freeze({ ...BASE, ...spec });

const WHITE = rgbOf([PALETTE.white], WHITE_GAIN);
const SMOKE = rgbOf([PALETTE.smoke]);
const SMALL_PUFF = { size: [0.05, 0.05], grow: 2, spin: 1.5 } as const;

export const BURSTS: Readonly<Record<FxBurstKind, readonly EmitterSpec[]>> = {
  chopFlecks: [
    emitter({
      look: "fleck",
      count: 6,
      rgb: null,
      vy: [1.4, 2.2],
      outward: [0.6, 1.2],
      jitter: 0.04,
      gravity: -9,
      size: [0.035, 0.06],
      life: [0.45, 0.45],
      spin: 8,
    }),
  ],
  confetti: [
    emitter({
      look: "confetti",
      count: 40,
      rgb: rgbOf([...Object.values(SLOT_COLOR_HEX), CHEF_STYLES.taro.uniform]),
      vy: [3, 4.5],
      spread: 1.5,
      gravity: -5,
      drag: 1.5,
      spin: 10,
      size: [0.05, 0.07],
      life: [1.4, 1.8],
    }),
  ],
  dashPuff: [
    emitter({
      look: "puff",
      count: 6,
      rgb: rgbOf([PALETTE.cream]),
      ring: true,
      outward: [1.2, 1.2],
      vy: [0.15, 0.3],
      lift: 0.06,
      drag: 4,
      size: [0.08, 0.08],
      grow: 1.8,
      life: [0.35, 0.35],
      spin: 2,
    }),
  ],
  splash: [
    emitter({
      look: "drop",
      count: 10,
      rgb: rgbOf([PALETTE.water]),
      vy: [1.8, 1.8],
      outward: [0.8, 0.8],
      gravity: -9,
      size: [0.03, 0.05],
      life: [0.5, 0.5],
    }),
    emitter({
      look: "puff",
      count: 3,
      rgb: WHITE,
      vy: [0.3, 0.6],
      outward: [0.2, 0.4],
      drag: 2,
      size: [0.07, 0.07],
      grow: 1.8,
      life: [0.5, 0.5],
      spin: 1.5,
    }),
  ],
  steamPuff: [
    emitter({
      look: "puff",
      count: 8,
      rgb: WHITE,
      vy: [0.8, 0.8],
      spread: 0.3,
      jitter: 0.08,
      drag: 1,
      size: [0.1, 0.1],
      grow: 2.2,
      life: [0.9, 0.9],
      spin: 1.5,
    }),
  ],
  extinguish: [
    emitter({
      look: "puff",
      count: 14,
      rgb: WHITE,
      vy: [0.5, 1],
      outward: [0.5, 1],
      jitter: 0.1,
      drag: 2.5,
      size: [0.14, 0.14],
      grow: 2.5,
      life: [1.2, 1.2],
      spin: 1,
    }),
    emitter({
      look: "puff",
      count: 6,
      rgb: SMOKE,
      vy: [0.6, 0.9],
      spread: 0.2,
      lift: 0.1,
      drag: 0.5,
      size: [0.1, 0.1],
      grow: 3,
      life: [1.6, 2],
      spin: 1,
    }),
  ],
  sparkle: [
    emitter({
      look: "spark",
      count: 12,
      rgb: rgbOf([PALETTE.gold]),
      vy: [1.5, 2.5],
      outward: [0.3, 0.9],
      gravity: -3,
      drag: 1,
      size: [0.035, 0.055],
      grow: 1.3,
      life: [0.6, 0.6],
      spin: 9,
    }),
  ],
};

export const LOOPS: Readonly<Record<FxLoopKind, readonly EmitterSpec[]>> = {
  steam: [
    emitter({
      look: "puff",
      count: 6,
      rgb: rgbOf([PALETTE.steam], WHITE_GAIN),
      vy: [0.9, 0.9],
      spread: 0.1,
      jitter: 0.06,
      size: [0.08, 0.08],
      grow: 2.75,
      life: [0.9, 1.3],
      spin: 1.2,
    }),
  ],
  frySpatter: [
    emitter({
      look: "spark",
      count: 10,
      rgb: rgbOf([PALETTE.glow, FOOD.egg.yolk]),
      vy: [1.2, 2],
      outward: [0.3, 0.9],
      jitter: 0.08,
      gravity: -6,
      size: [0.025, 0.04],
      life: [0.35, 0.55],
      spin: 10,
    }),
    emitter({
      look: "puff",
      count: 2,
      rgb: WHITE,
      vy: [0.5, 0.5],
      spread: 0.1,
      jitter: 0.08,
      life: [0.6, 0.6],
      ...SMALL_PUFF,
    }),
  ],
  grillSmoke: [
    emitter({
      look: "puff",
      count: 3,
      rgb: rgbOf([lighten(PALETTE.ash, 0.3)]),
      vy: [0.6, 0.6],
      spread: 0.1,
      jitter: 0.12,
      size: [0.1, 0.1],
      grow: 2.5,
      life: [1.4, 1.4],
      spin: 1,
    }),
  ],
  smoke: [
    emitter({
      look: "puff",
      count: 5,
      rgb: SMOKE,
      vy: [0.6, 0.6],
      spread: 0.08,
      jitter: 0.05,
      size: [0.1, 0.1],
      grow: 3.5,
      life: [1.6, 2.2],
      spin: 1,
    }),
  ],
  flames: [
    emitter({
      look: "flame",
      count: 14,
      rgb: UNTINTED,
      vy: [0.8, 0.8],
      jitter: 0.06,
      size: [0.12, 0.12],
      // Flaring to 1.8× mid-life, so a burning station reads as fire from the elevated camera.
      grow: 1.8,
      life: [0.5, 0.7],
    }),
    emitter({
      look: "spark",
      count: 2,
      rgb: rgbOf([PALETTE.glow]),
      vy: [1.5, 2.2],
      outward: [0.1, 0.3],
      jitter: 0.08,
      gravity: -2,
      size: [0.025, 0.035],
      life: [0.5, 0.7],
      spin: 8,
    }),
    emitter({
      look: "puff",
      count: 4,
      rgb: SMOKE,
      vy: [0.7, 0.7],
      spread: 0.08,
      jitter: 0.08,
      // Above the flames, so from the elevated camera the smoke does not hide the fire.
      lift: 0.6,
      size: [0.08, 0.08],
      grow: 2.5,
      life: [1.4, 1.8],
      spin: 1,
    }),
  ],
  extinguisherSpray: [
    emitter({
      look: "puff",
      count: 40,
      rgb: WHITE,
      cone: { speed: 3.5, halfAngle: 18 * DEG },
      drag: 3,
      size: [0.06, 0.06],
      grow: 5,
      life: [0.5, 0.7],
      spin: 2,
    }),
  ],
};

/** The colour of chop flecks with no `color` option. */
export const DEFAULT_FLECK_COLOR: ColorValue = PALETTE.cream;
