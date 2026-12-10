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
}

const STRANDS = 6;

/**
 * Six wavy strands, each one turn of a spiral from the outer radius in to a third of it, with a sine wobble (amplitude
 * 1.25 tubes) in the radius and a smaller one in height, stacked into a low mound (each strand sits 0.85 tubes above the
 * last and starts a little narrower). A strand has `max(24, 3 * waves)` segments of 4 sides: the brief's 40 x 5 would
 * put six strands over the ingredient triangle budget. The seed only sets where each strand starts and wobbles.
 */
export function noodleNest(options: NoodleNestOptions): PartSpec[] {
  const next = createPrng(options.seed);
  const segments = Math.max(24, 3 * options.waves);
  const amplitude = options.tube * 1.25;
  const inner = options.radius / 3;
  return Array.from({ length: STRANDS }, (_, k) => {
    const start = next() * Math.PI * 2;
    const wobblePhase = next() * Math.PI * 2;
    const outer = options.radius * (1 - 0.07 * k);
    const baseY = options.tube + k * options.tube * 0.85;
    const points: Vec3[] = Array.from({ length: segments + 1 }, (_, j) => {
      const t = j / segments;
      const angle = start + t * Math.PI * 2;
      const wobble = Math.sin(options.waves * t * Math.PI * 2 + wobblePhase);
      const r = outer + (inner - outer) * t + amplitude * wobble;
      const lift = 0.5 * options.tube * (1 - r / options.radius);
      return [
        r * Math.cos(angle),
        baseY + lift + 0.4 * amplitude * Math.cos(options.waves * t * Math.PI * 2 + wobblePhase),
        r * Math.sin(angle),
      ];
    });
    return {
      shape: {
        kind: "tube",
        points,
        radius: options.tube,
        tubularSegments: segments,
        radialSegments: 4,
      },
      color: options.color,
    } satisfies PartSpec;
  });
}
