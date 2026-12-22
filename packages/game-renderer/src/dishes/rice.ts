import type { BufferGeometry } from "three";
import type { PartSpec } from "../geometry";
import { heapPart, riceGrains, type Heap } from "../ingredients/pantry/rice";
import type { RendererKit } from "../kit";
import { FOOD } from "../style/palette";
import type { Has } from "./build";
import { composer, ingredientGeometry, rad } from "./compose";
import { cucumberSlice, porkSlice, type SlicePlace } from "./parts";
import { PLATE_FLOOR } from "./shared";

/** A dome of rice on a plate, white grains on a shade darker, or golden ones when it is fried. */
export function riceDome(
  kit: RendererKit,
  size: { readonly radius: number; readonly height: number },
  { fried = false, count = 90 } = {},
): PartSpec[] {
  const heap: Heap = { ...size, y: 0 };
  const [color, shade] = fried
    ? [FOOD.rice.fried, FOOD.rice.friedShade]
    : [FOOD.rice.cooked, FOOD.rice.cookedShade];
  return [
    heapPart(heap, shade),
    ...riceGrains(kit.geometries, heap, { count, seed: 61, size: 0.046, color }),
  ];
}

/** Height of a dome at a distance from its middle. */
function crest(
  r: number,
  { radius, height }: { readonly radius: number; readonly height: number },
) {
  return height * Math.sqrt(Math.max(0, 1 - (r / radius) ** 2));
}

const FRIED = { radius: 0.245, height: 0.105 } as const;
const FRIED_EGG = { scale: 0.72, x: -0.075, z: -0.055 } as const;

interface Spot {
  readonly x: number;
  readonly z: number;
  /** Degrees about the vertical. */
  readonly turn: number;
}

/** Spots on the fried rice from polar places: degrees from +x (right) over +z (front), and the distance. */
const spots = (places: readonly (readonly [number, number])[]): Spot[] =>
  places.map(([degrees, r], i) => ({
    x: r * Math.cos(rad(degrees)),
    z: r * Math.sin(rad(degrees)),
    turn: (i * 47) % 90,
  }));

/** Where the chopped vegetables lie: a wedge on the right and one at the front, the rest of the rice left bare. */
const RIGHT = spots([
  [-48, 0.17],
  [-22, 0.19],
  [6, 0.2],
  [-30, 0.105],
  [8, 0.12],
]);
const FRONT = spots([
  [36, 0.2],
  [62, 0.195],
  [88, 0.2],
  [114, 0.195],
  [55, 0.115],
  [95, 0.12],
]);

function carrotCube({ x, z, turn }: Spot): PartSpec {
  const size = 0.062;
  return {
    shape: { kind: "roundedBox", size: [size, size, size], radius: 0.006 },
    color: FOOD.carrot.raw,
    position: [x, PLATE_FLOOR + crest(Math.hypot(x, z), FRIED) + 0.014, z],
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
 * Fried rice: a wide golden dome with a fried egg at its back left and chopped vegetables on the right and at the front.
 * With two kinds the carrot keeps the right and the onion the front, so a glance tells which.
 */
function friedRice(kit: RendererKit, has: Has): BufferGeometry {
  const dish = composer();
  dish.bake(riceDome(kit, FRIED, { fried: true, count: 110 }), {
    position: [0, PLATE_FLOOR - 0.002, 0],
  });
  const { x, z, scale } = FRIED_EGG;
  dish.use(ingredientGeometry(kit, "egg", "cooked:fry"), {
    position: [x, PLATE_FLOOR + crest(Math.hypot(x, z), FRIED) - 0.002, z],
    rotation: [rad(-12), rad(25), rad(10)],
    scale,
  });
  const carrot = has("carrot");
  const onion = has("onion");
  dish.bake([
    ...(carrot ? RIGHT.concat(onion ? [] : FRONT.filter((_, i) => i % 2 === 0)) : []).map(
      carrotCube,
    ),
    ...(onion ? FRONT.concat(carrot ? [] : RIGHT.slice(1, 3)) : []).flatMap(onionRing),
  ]);
  return dish.build();
}

/** Places round the rice at one distance: degrees from +x (right) over +z (front). */
function ring(from: number, step: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => from + i * step);
}

/**
 * Steamed rice: a white dome on the left and what goes with it in wedges round its right side: slabs of pork leaning on
 * the rice, slices of cucumber at the front, a fried egg on the right, or at the front when there is pork.
 */
function steamedRice(kit: RendererKit, has: Has): BufferGeometry {
  const dish = composer();
  const pork = has("pork");
  const egg = has("fried-egg");
  const cucumber = has("cucumber");
  const dome = { radius: 0.17, height: 0.13 } as const;
  const [ax, az] = pork && egg ? [-0.05, -0.07] : [-0.08, pork ? -0.045 : -0.02];
  const at = (degrees: number, r: number, y: number): SlicePlace["position"] => [
    ax + r * Math.cos(rad(degrees)),
    PLATE_FLOOR + y,
    az + r * Math.sin(rad(degrees)),
  ];
  dish.bake(riceDome(kit, dome), { position: [ax, PLATE_FLOOR - 0.002, az] });
  if (pork) {
    const places = egg ? ring(-8, 27, 3) : cucumber ? ring(-24, 30, 3) : ring(-14, 32, 4);
    dish.bake(
      places.flatMap((degrees, i) =>
        porkSlice(
          { width: 0.125, depth: 0.185 },
          {
            position: at(degrees, 0.215, 0.05 + i * 0.004),
            rotation: [rad(26), rad(90 - degrees), 0],
          },
        ),
      ),
    );
  }
  if (cucumber) {
    dish.bake(
      (egg ? ring(98, 27, 4) : ring(50, 24, 5)).flatMap((degrees, i) =>
        cucumberSlice(0.064, {
          position: at(degrees, 0.178, 0.04 + i * 0.002),
          rotation: [rad(30), rad(90 - degrees), 0],
        }),
      ),
    );
  }
  if (egg) {
    dish.use(
      ingredientGeometry(kit, "egg", "cooked:fry"),
      pork
        ? {
            position: [0.035, PLATE_FLOOR + 0.062, 0.115],
            rotation: [rad(18), rad(35), 0],
            scale: 0.72,
          }
        : {
            position: [0.105, PLATE_FLOOR + 0.035, 0.04],
            rotation: [rad(8), rad(35), rad(-14)],
            scale: 0.92,
          },
    );
  }
  return dish.build();
}

/** Fried with chopped vegetables, steamed without. */
export function riceFood(kit: RendererKit, has: Has): BufferGeometry {
  return has("carrot") || has("onion") ? friedRice(kit, has) : steamedRice(kit, has);
}
