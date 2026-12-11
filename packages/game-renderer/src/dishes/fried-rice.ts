import type { BufferGeometry } from "three";
import { bakeParts, createPrng, type PartSpec } from "../geometry";
import type { RendererKit } from "../kit";
import { FOOD } from "../style/palette";
import { assemble, ingredientGeometry, rad, tint } from "./compose";
import { PLATE_FLOOR } from "./shared";

/** The mound: cooked rice grown to this size on the plate. */
const MOUND = { x: 1.45, y: 1.25 } as const;
const MOUND_RADIUS = 0.145 * MOUND.x;
const MOUND_HEIGHT = 0.0725 * MOUND.y;
/** The cooked rice is this far (0 to 1) from white towards the yolk colour. */
const GOLD = 0.65;
const EGG = { scale: 0.72, x: 0.05, z: -0.045, tilt: 8 } as const;
const DICE = 16;

/** Height of the (squashed hemisphere) mound at a point. */
function crest(x: number, z: number): number {
  const r = Math.hypot(x, z);
  return MOUND_HEIGHT * Math.sqrt(Math.max(0, 1 - (r / MOUND_RADIUS) ** 2));
}

/** Carrot dice, onion bits and herb flecks scattered over the part of the mound the egg leaves free. */
function flecks(): PartSpec[] {
  const next = createPrng(61);
  const colors = [FOOD.carrot.raw, FOOD.onion.raw, FOOD.carrot.raw, FOOD.herbs.fleck];
  const parts: PartSpec[] = [];
  for (let i = 0; i < DICE; i += 1) {
    const angle = rad(-20 + (i / DICE) * 400 + next() * 18);
    const r = MOUND_RADIUS * (0.3 + 0.62 * Math.sqrt(next()));
    const x = r * Math.cos(angle);
    const z = r * Math.sin(angle);
    if (Math.hypot(x - EGG.x, z - EGG.z) < 0.1) continue;
    const size = 0.03 + 0.008 * next();
    parts.push({
      shape: {
        kind: "cylinder",
        radiusTop: size * 0.7,
        radiusBottom: size * 0.7,
        height: size * 0.7,
        radialSegments: 4,
      },
      color: colors[i % colors.length] ?? FOOD.carrot.raw,
      position: [x, PLATE_FLOOR + crest(x, z) + 0.003, z],
      rotation: [rad(next() * 30), rad(45 + next() * 40), rad(next() * 30)],
    });
  }
  return parts;
}

/** Fried rice: a golden mound speckled with carrot, onion and herb, a fried egg tilted on top. */
export function friedRiceFood(kit: RendererKit): BufferGeometry {
  const gold = tint(
    ingredientGeometry(kit, "rice", "cooked"),
    FOOD.rice.cooked,
    FOOD.egg.yolk,
    GOLD,
  );
  const dice = bakeParts(flecks());
  return assemble(
    [
      {
        geometry: gold,
        place: { position: [0, PLATE_FLOOR - 0.002, 0], scale: [MOUND.x, MOUND.y, MOUND.x] },
      },
      {
        geometry: ingredientGeometry(kit, "egg", "cooked:fry"),
        place: {
          position: [EGG.x, PLATE_FLOOR + crest(EGG.x, EGG.z) - 0.008, EGG.z],
          rotation: [0, rad(25), rad(EGG.tilt)],
          scale: EGG.scale,
        },
      },
      { geometry: dice },
    ],
    [gold, dice],
  );
}
