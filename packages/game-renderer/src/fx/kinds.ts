import { linearRgb } from "../geometry.js";
import { CHEF_STYLES, FOOD, PALETTE, SLOT_COLOR_HEX } from "../style/palette.js";
import type { ColorValue } from "../types.js";

/**
 * The six particle looks: one InstancedMesh, so one draw call, each. A `puff` is solid and shrinks away; a `haze` is
 * see-through and fades: steam and smoke, which must never hide the food under them.
 */
export type ParticleLook = "puff" | "haze" | "spark" | "fleck" | "confetti" | "drop";
export const PARTICLE_LOOKS: readonly ParticleLook[] = [
  "puff",
  "haze",
  "spark",
  "fleck",
  "confetti",
  "drop",
];
/** Particles per look at every quality: a quality change scales emission, never the pools. */
export const LOOK_CAPACITY: Readonly<Record<ParticleLook, number>> = {
  puff: 384,
  haze: 384,
  spark: 256,
  fleck: 128,
  confetti: 256,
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
  "grillSteam",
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
  /** Moves the spawn point this far towards the back of the kitchen (world -z), whichever way the object faces. */
  readonly back: number;
  /** Extra spawn offset, uniform in ±wide on x. */
  readonly wide: number;
  /**
   * Spawn on the back half of a circle of this radius round the point (at world -z). What rises climbs away from the
   * camera, so from there nothing passes in front of the middle.
   */
  readonly rim: number;
  /** The part of that half circle used, on both sides alike: degrees from the point's own side towards the back. */
  readonly arc: Range;
  /** Drifts this fast towards the front of the kitchen (world +z), so that it rises clear of what hangs over the back. */
  readonly forward: number;
  /** Replaces the outward and upward velocity: `speed` along the effect's direction within a cone. */
  readonly cone: { readonly speed: number; readonly halfAngle: number } | null;
  readonly size: Range;
  readonly grow: number;
  readonly life: Range;
  readonly gravity: number;
  readonly drag: number;
  readonly spin: number;
  /** Opacity at birth, falling evenly to 0 over the life. The haze only: the other looks are solid. */
  readonly alpha: number;
  /** Not emitted under reduced motion. */
  readonly lively: boolean;
}

/** Linear rgb triples. */
function rgbOf(colors: readonly ColorValue[]): Float32Array {
  return new Float32Array(colors.flatMap((hex) => linearRgb(hex)));
}

const DEG = Math.PI / 180;

const BASE: Omit<EmitterSpec, "look" | "count" | "rgb" | "size" | "life"> = {
  vy: [0, 0],
  outward: [0, 0],
  ring: false,
  spread: 0,
  jitter: 0,
  lift: 0,
  back: 0,
  wide: 0,
  rim: 0,
  arc: [25, 90],
  forward: 0,
  cone: null,
  grow: 1,
  gravity: 0,
  drag: 0,
  spin: 0,
  alpha: 1,
  lively: false,
};
type EmitterInput = Partial<EmitterSpec> &
  Pick<EmitterSpec, "look" | "count" | "rgb" | "size" | "life">;
const emitter = (spec: EmitterInput): EmitterSpec => Object.freeze({ ...BASE, ...spec });

const WHITE = rgbOf([PALETTE.white]);
const BURN_SMOKE = rgbOf([PALETTE.burnSmoke]);
/** Steam off food that lies open on the heat never covers more than this of what is behind it. */
const STEAM_ALPHA = 0.35;
/** Steam out of a pot or a steamer, beside the food: white enough on a dark kitchen not to look like smoke. */
const FULL_STEAM_ALPHA = 0.7;
const SMOKE_ALPHA = 0.6;
/** The puffs that warn, denser: they have to show on a white awning as on a dark wall. */
const WARNING_ALPHA = 0.8;

/** Wisps of steam off the edge of what is on the heat. */
const steamFrom = (rim: number, count: number, size: number): EmitterSpec =>
  emitter({
    look: "haze",
    count,
    rgb: rgbOf([PALETTE.steam]),
    vy: [0.7, 0.9],
    spread: 0.05,
    rim,
    size: [size, size],
    grow: 2,
    life: [0.8, 1.1],
    alpha: STEAM_ALPHA,
  });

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
      look: "haze",
      count: 6,
      rgb: BURN_SMOKE,
      vy: [0.6, 0.9],
      spread: 0.2,
      lift: 0.1,
      drag: 0.5,
      size: [0.1, 0.1],
      grow: 2.5,
      life: [1.6, 2],
      alpha: SMOKE_ALPHA,
    }),
  ],
  sparkle: [
    emitter({
      look: "spark",
      count: 12,
      rgb: rgbOf([PALETTE.gold, PALETTE.glow, PALETTE.white]),
      vy: [1.5, 2.5],
      outward: [0.3, 0.9],
      gravity: -3,
      drag: 1,
      size: [0.045, 0.07],
      grow: 1.3,
      life: [0.6, 0.6],
      spin: 9,
    }),
  ],
};

export const LOOPS: Readonly<Record<FxLoopKind, readonly EmitterSpec[]>> = {
  // A pot or a steamer at work: two plumes, one on either side of it and of the progress ring over it. They are white
  // where they come out and gone a little above the ring, so that neither the food in the pot nor what lies or is held
  // behind the stove is hidden (in the picture that is right above it). They drift forward as they rise: straight up
  // they would be lost under the awning of the back row.
  steam: [
    emitter({
      look: "haze",
      count: 8,
      rgb: rgbOf([PALETTE.steam]),
      vy: [1.6, 1.8],
      spread: 0.06,
      rim: 0.36,
      arc: [5, 35],
      forward: 0.4,
      size: [0.08, 0.1],
      grow: 2,
      life: [0.8, 1],
      alpha: FULL_STEAM_ALPHA,
    }),
  ],
  frySpatter: [
    emitter({
      look: "spark",
      count: 14,
      rgb: rgbOf([PALETTE.glow, FOOD.egg.yolk]),
      vy: [1.2, 2],
      outward: [0.5, 1.1],
      jitter: 0.08,
      gravity: -6,
      // Small enough to dance over the food without covering it.
      size: [0.03, 0.045],
      life: [0.35, 0.55],
      spin: 10,
    }),
    steamFrom(0.28, 3, 0.06),
  ],
  grillSteam: [steamFrom(0.4, 4, 0.07)],
  // Food that is about to burn, or burnt: small puffs from behind it, which come forward over an awning as steam does.
  smoke: [
    emitter({
      look: "haze",
      count: 3,
      rgb: BURN_SMOKE,
      vy: [1.7, 1.7],
      spread: 0.04,
      back: 0.42,
      wide: 0.3,
      forward: 0.8,
      size: [0.09, 0.1],
      grow: 1.6,
      life: [0.9, 0.9],
      alpha: WARNING_ALPHA,
    }),
  ],
  // The flames themselves stand as long as the loop runs: flames.ts.
  flames: [
    emitter({
      look: "spark",
      count: 4,
      rgb: rgbOf([PALETTE.fireSpark]),
      vy: [1.67, 1.67],
      outward: [0, 0.35],
      jitter: 0.14,
      lift: 0.2,
      size: [0.02, 0.02],
      life: [0.6, 0.6],
      spin: 8,
      lively: true,
    }),
    emitter({
      look: "haze",
      count: 3,
      rgb: rgbOf([PALETTE.fireSmoke]),
      vy: [0.5, 0.6],
      spread: 0.08,
      jitter: 0.08,
      // Off the tips, so the smoke does not hide the fire.
      lift: 0.8,
      back: 0.1,
      size: [0.1, 0.12],
      grow: 2,
      life: [1.1, 1.3],
      alpha: SMOKE_ALPHA,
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

/**
 * The lowest particle scale a kind runs at, whatever the quality: fire, smoke, the extinguishing cloud and the steam of
 * a pot at work tell the players what is happening, so low quality thins them less.
 */
export const QUALITY_FLOOR: Readonly<Partial<Record<FxBurstKind | FxLoopKind, number>>> = {
  flames: 0.75,
  smoke: 0.75,
  steam: 0.75,
  extinguish: 0.75,
};
