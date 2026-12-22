import type { BufferGeometry } from "three";
import { createPrng, deform, type PartSpec } from "../geometry";
import type { RendererKit } from "../kit";
import { FOOD } from "../style/palette";
import type { Has } from "./build";
import { composer, ingredientGeometry, rad, tint, withoutColor } from "./compose";
import { cucumberSlice, porkSlice, type SlicePlace } from "./parts";
import { PLATE_FLOOR } from "./shared";

/** Radius and height of the cooked rice mound at scale 1. */
const RICE = { radius: 0.145, height: 0.0725 } as const;
const FRIED = { x: 1.45, y: 1.25 } as const;
/** Fried rice is this far (0 to 1) from white towards the yolk colour. */
const GOLD = 0.65;
const FRIED_EGG = { scale: 0.68, x: 0, z: -0.08, tilt: 10 } as const;

/** Height of a rice mound (a squashed hemisphere) at a distance from its middle. */
function crest(r: number, scale: { readonly x: number; readonly y: number }): number {
  return RICE.height * scale.y * Math.sqrt(Math.max(0, 1 - (r / (RICE.radius * scale.x)) ** 2));
}

interface Spot {
  readonly x: number;
  readonly z: number;
  /** Degrees about the vertical. */
  readonly turn: number;
}

/**
 * Where the chopped vegetables lie on the fried rice: a crescent of two rows over its front half, in front of the egg,
 * from the left to the right end.
 */
function crescent(): Spot[] {
  const next = createPrng(61);
  const row = (count: number, r: number, from: number, to: number): Spot[] =>
    Array.from({ length: count }, (_, i) => {
      const angle = rad(from + ((to - from) * i) / (count - 1));
      return { x: r * Math.cos(angle), z: r * Math.sin(angle), turn: next() * 60 };
    });
  return [...row(8, 0.172, 188, -8), ...row(4, 0.106, 148, 32)];
}

function carrotCube({ x, z, turn }: Spot): PartSpec {
  const size = 0.054;
  return {
    shape: { kind: "roundedBox", size: [size, size, size], radius: 0.006 },
    color: FOOD.carrot.raw,
    position: [x, PLATE_FLOOR + crest(Math.hypot(x, z), FRIED) + 0.01, z],
    rotation: [rad(10), rad(turn), rad(8)],
  };
}

/** Half rings of red onion one inside the other: purple outside, pale inside, open towards the egg. */
function onionRing({ x, z, turn }: Spot): PartSpec[] {
  const y = PLATE_FLOOR + crest(Math.hypot(x, z), FRIED) + 0.014;
  return (
    [
      [0.046, 0.014, FOOD.onion.raw],
      [0.024, 0.0115, FOOD.onion.flesh],
    ] as const
  ).map(([radius, tube, color]) => ({
    shape: {
      kind: "torus",
      radius,
      tube,
      radialSegments: 5,
      tubularSegments: 9,
      arc: Math.PI * 1.1,
    },
    color,
    position: [x, y, z],
    rotation: [Math.PI / 2 - 0.25, 0, rad(turn - 30)],
  }));
}

/**
 * Fried rice: a golden mound, a fried egg at the back and a crescent of chopped vegetables at the front. One vegetable
 * takes the whole crescent; two take half each, onion on the left and carrot on the right, so a glance tells which.
 */
function friedRice(kit: RendererKit, has: Has): BufferGeometry {
  const gold = kit.geometries.get("dish-part:fried-rice", () => {
    const smooth = withoutColor(ingredientGeometry(kit, "rice", "cooked"), FOOD.rice.cookedGrain);
    // Without the clumps on the crest of the mound: they would come up through the egg.
    return deform(tint(smooth, FOOD.rice.cooked, FOOD.egg.yolk, GOLD), ([x, y, z]) => [
      x,
      Math.min(y, crest(Math.hypot(x, z), { x: 1, y: 1 }) + 0.004),
      z,
    ]);
  });
  const dish = composer();
  dish.use(gold, {
    position: [0, PLATE_FLOOR - 0.002, 0],
    scale: [FRIED.x, FRIED.y, FRIED.x],
  });
  dish.use(ingredientGeometry(kit, "egg", "cooked:fry"), {
    position: [
      FRIED_EGG.x,
      PLATE_FLOOR + crest(Math.hypot(FRIED_EGG.x, FRIED_EGG.z), FRIED) - 0.004,
      FRIED_EGG.z,
    ],
    rotation: [rad(-FRIED_EGG.tilt), rad(25), 0],
    scale: FRIED_EGG.scale,
  });
  dish.bake(
    crescent().flatMap((spot) => {
      const carrot = has("carrot") && (!has("onion") || spot.x > 0);
      return carrot ? [carrotCube(spot)] : onionRing(spot);
    }),
  );
  return dish.build();
}

/** Directions round the rice, in degrees from +x (right) over +z (front). */
function ring(from: number, step: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => from + i * step);
}

/**
 * Steamed rice: a white dome alone under a fried egg, or at the back with slabs of pork leaning on its right and
 * cucumber on its left. With an egg as well, the egg slides down the front between the two.
 */
function steamedRice(kit: RendererKit, has: Has): BufferGeometry {
  const dish = composer();
  const pork = has("pork");
  const egg = has("fried-egg");
  const scale = pork ? { x: 1.12, y: 1.35 } : { x: 1.4, y: 1.35 };
  const [ax, az] = pork ? [egg ? 0 : -0.05, -0.055] : [0, 0];
  const at = (degrees: number, r: number, y: number): SlicePlace["position"] => [
    ax + r * Math.cos(rad(degrees)),
    PLATE_FLOOR + y,
    az + r * Math.sin(rad(degrees)),
  ];
  dish.use(ingredientGeometry(kit, "rice", "cooked"), {
    position: [ax, PLATE_FLOOR - 0.002, az],
    scale: [scale.x, scale.y, scale.x],
  });
  if (pork) {
    const places = egg ? ring(-20, 33, 3) : has("cucumber") ? ring(-6, 34, 3) : ring(8, 40, 3);
    dish.bake(
      places.flatMap((degrees, i) =>
        porkSlice(
          { width: 0.12, depth: 0.15 },
          {
            position: at(degrees, 0.17, 0.044 + i * 0.004),
            rotation: [rad(24), rad(90 - degrees), 0],
          },
        ),
      ),
    );
  }
  if (has("cucumber")) {
    dish.bake(
      (egg ? ring(124, 26, 4) : ring(100, 26, 4)).flatMap((degrees, i) =>
        cucumberSlice(0.055, {
          position: at(degrees, 0.175, 0.034 + i * 0.002),
          rotation: [rad(28), rad(90 - degrees), 0],
        }),
      ),
    );
  }
  if (egg) {
    dish.use(
      ingredientGeometry(kit, "egg", "cooked:fry"),
      pork
        ? {
            position: [ax, PLATE_FLOOR + 0.062, 0.07],
            rotation: [rad(22), rad(35), 0],
            scale: 0.64,
          }
        : {
            position: [0, PLATE_FLOOR + crest(0.03, scale) + 0.002, 0.01],
            rotation: [rad(8), rad(35), 0],
            scale: 0.76,
          },
    );
  }
  return dish.build();
}

/** Fried with chopped vegetables, steamed without. */
export function riceFood(kit: RendererKit, has: Has): BufferGeometry {
  return has("carrot") || has("onion") ? friedRice(kit, has) : steamedRice(kit, has);
}
