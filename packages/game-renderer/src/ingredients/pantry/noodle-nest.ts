import { createPrng, type PartSpec } from "../../geometry";
import type { ColorValue, Vec3 } from "../../types";

export interface NoodleNestOptions {
  color: ColorValue;
  /** Outer radius of the lowest strand. */
  radius: number;
  /** Radius of one strand. */
  tube: number;
  /** Wobbles per turn of the spiral: more means a kinkier nest. */
  waves: number;
  seed: number;
  /** Number of strands (default 6). */
  strands?: number;
  /** Radius the spiral ends at, as a fraction of `radius` (default 1/3): near 1 leaves a wide hole in the middle. */
  inner?: number;
  /** How far each strand sits above the last, in tubes (default 0.85): more makes a taller, looser nest. */
  rise?: number;
}

/**
 * The control points of every strand: each is one turn of a spiral from the outer radius in to `inner`, with a sine
 * wobble (amplitude 1.25 tubes) in the radius and a smaller one in height, stacked into a mound (each strand sits `rise`
 * tubes above the last and starts a little narrower). A strand has `max(24, 3 * waves)` segments: the brief's 40 x 5 would
 * put six strands over the ingredient triangle budget. The seed only sets where each strand starts and wobbles.
 */
export function noodleNestPoints(options: NoodleNestOptions): Vec3[][] {
  const next = createPrng(options.seed);
  const count = options.strands ?? 6;
  const segments = Math.max(24, 3 * options.waves);
  const amplitude = options.tube * 1.25;
  const inner = options.radius * (options.inner ?? 1 / 3);
  const rise = options.rise ?? 0.85;
  return Array.from({ length: count }, (_, k) => {
    const start = next() * Math.PI * 2;
    const wobblePhase = next() * Math.PI * 2;
    const outer = options.radius * (1 - 0.07 * k);
    const baseY = options.tube + k * options.tube * rise;
    return Array.from({ length: segments + 1 }, (_, j): Vec3 => {
      const t = j / segments;
      const angle = start + t * Math.PI * 2;
      const wobble = Math.sin(options.waves * t * Math.PI * 2 + wobblePhase);
      const r = outer + (inner * (1 - 0.07 * k) - outer) * t + amplitude * wobble;
      const lift = 0.5 * options.tube * (1 - r / options.radius);
      return [
        r * Math.cos(angle),
        baseY + lift + 0.4 * amplitude * Math.cos(options.waves * t * Math.PI * 2 + wobblePhase),
        r * Math.sin(angle),
      ];
    });
  });
}

/** The nest as parts: one 4 sided tube per strand. */
export function noodleNest(options: NoodleNestOptions): PartSpec[] {
  return noodleNestPoints(options).map(
    (points) =>
      ({
        shape: {
          kind: "tube",
          points,
          radius: options.tube,
          tubularSegments: points.length - 1,
          radialSegments: 4,
        },
        color: options.color,
      }) satisfies PartSpec,
  );
}
