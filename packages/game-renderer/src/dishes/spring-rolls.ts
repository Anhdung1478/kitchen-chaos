import type { BufferGeometry } from "three";
import { bakeParts, createPrng, linearRgb, recolor, type PartSpec } from "../geometry";
import { leafOutline } from "../ingredients/helpers";
import type { RendererKit } from "../kit";
import { FOOD } from "../style/palette";
import { assemble, clipHalf, ingredientGeometry, rad } from "./compose";
import { PLATE_FLOOR } from "./shared";

const ROLL = { radius: 0.05, straight: 0.18 } as const;
const ROLL_LENGTH = ROLL.straight + 2 * ROLL.radius;
const ROLL_COUNT = 3;
/** Distance between roll axes, a hair more than the diameter. */
const PITCH = 0.112;
const FAN = 12;
/** The see-through strip along the top of a roll: how far it is tinted towards the lettuce inside. */
const SEE_THROUGH = 0.45;

/** One roll lying along x with its axis at height `radius`: wrapper, with a paler strip along the top where the filling shows. */
function wrapper(): BufferGeometry {
  const capsule = bakeParts([
    {
      shape: {
        kind: "capsule",
        radius: ROLL.radius,
        length: ROLL.straight,
        capSegments: 5,
        radialSegments: 14,
      },
      color: FOOD["rice-paper"].raw,
      position: [0, ROLL.radius, 0],
      rotation: [0, 0, Math.PI / 2],
    },
  ]);
  const base = linearRgb(FOOD["rice-paper"].raw);
  const green = linearRgb(FOOD.lettuce.inner);
  const tinted = recolor(capsule, (rgb, [x, y]) => {
    const onTop = y > ROLL.radius * 1.35 && Math.abs(x) < ROLL.straight * 0.5;
    return onTop
      ? [
          base[0] + (green[0] - base[0]) * SEE_THROUGH,
          base[1] + (green[1] - base[1]) * SEE_THROUGH,
          base[2] + (green[2] - base[2]) * SEE_THROUGH,
        ]
      : rgb;
  });
  capsule.dispose();
  return tinted;
}

/** Lettuce leaves fanning out of both ends of a roll. */
function shreds(seed: number): PartSpec[] {
  const next = createPrng(seed);
  const parts: PartSpec[] = [];
  for (const end of [-1, 1]) {
    for (let i = 0; i < 3; i += 1) {
      const spread = (i - 1) * 0.55 + (next() - 0.5) * 0.2;
      parts.push({
        shape: { kind: "extrude", outline: leafOutline(0.075, 0.034, 4), depth: 0.005 },
        color: i === 1 ? FOOD.lettuce.raw : FOOD.lettuce.inner,
        position: [end * (ROLL_LENGTH / 2 + 0.012), ROLL.radius + (i - 1) * 0.004, (i - 1) * 0.02],
        rotation: [
          -Math.PI / 2 + (next() - 0.5) * 0.4,
          end > 0 ? -spread : Math.PI + spread,
          0.15 * (i - 1),
        ],
      });
    }
  }
  return parts;
}

/** Fresh spring rolls: three translucent-looking rolls side by side, two shrimp halves on each, lettuce out of the ends. */
export function springRollsFood(kit: RendererKit): BufferGeometry {
  const roll = wrapper();
  const head = clipHalf(ingredientGeometry(kit, "shrimp", "cooked"), "x", "low");
  const tail = clipHalf(ingredientGeometry(kit, "shrimp", "cooked"), "x", "high");
  const greens = [0, 1, 2].map((i) => bakeParts(shreds(81 + i)));
  const one = (i: number): BufferGeometry => {
    const lift = ROLL.radius * 2 - 0.016;
    return assemble([
      { geometry: roll },
      {
        geometry: head,
        place: { position: [-0.055, lift, 0], rotation: [0, rad(90), 0], scale: 0.5 },
      },
      {
        geometry: tail,
        place: { position: [0.055, lift, 0], rotation: [0, rad(-90), 0], scale: 0.5 },
      },
      { geometry: greens[i] ?? roll },
    ]);
  };
  const rolls = [0, 1, 2].map(one);
  const food = assemble(
    rolls.map((geometry, i) => ({
      geometry,
      place: {
        position: [
          (i - 1) * 0.015 * (i === 1 ? 0 : 1),
          PLATE_FLOOR - 0.002,
          (i - (ROLL_COUNT - 1) / 2) * PITCH,
        ],
        rotation: [0, rad((i - 1) * FAN), 0],
      },
    })),
    [roll, head, tail, ...greens, ...rolls],
  );
  return food;
}
