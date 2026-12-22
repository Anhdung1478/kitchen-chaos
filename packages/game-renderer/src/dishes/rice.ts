import type { BufferGeometry } from "three";
import type { PartSpec } from "../geometry";
import { heapPart, riceGrains, type Heap } from "../ingredients/pantry/rice";
import type { RendererKit } from "../kit";
import { FOOD } from "../style/palette";
import type { Has } from "./build";
import { composer, ingredientGeometry, rad } from "./compose";
import { placeGroup, lyingOn } from "../ingredients/helpers";
import type { Vec3 } from "../types";
import { cucumberSlice, porkSlice, type SlicePlace } from "./parts";
import { PLATE_FLOOR } from "./shared";

/**
 * A dome of rice on a plate, white grains on a shade darker, or golden ones when it is fried. Its foot is dark and it
 * throws a shadow to the front right: from above, that is what makes it a heap and not a white soup.
 */
export function riceDome(
  kit: RendererKit,
  size: { readonly radius: number; readonly height: number },
  { fried = false, count = 90 } = {},
): PartSpec[] {
  const heap: Heap = { ...size, y: 0 };
  const [color, shade, foot] = fried
    ? [FOOD.rice.fried, FOOD.rice.friedShade, FOOD.rice.friedFoot]
    : [FOOD.rice.cooked, FOOD.rice.cookedShade, FOOD.rice.cookedFoot];
  return [
    {
      shape: {
        kind: "cylinder",
        radiusTop: size.radius,
        radiusBottom: size.radius,
        height: 0.006,
        radialSegments: 24,
      },
      color: FOOD.rice.shadow,
      position: [0.026, 0.003, 0.026],
    },
    heapPart(heap, shade, foot),
    ...riceGrains(kit.geometries, heap, { count, seed: 61, size: 0.06, color }),
  ];
}

/** Height of a dome at a distance from its middle. */
function crest(
  r: number,
  { radius, height }: { readonly radius: number; readonly height: number },
) {
  return height * Math.sqrt(Math.max(0, 1 - (r / radius) ** 2));
}

const FRIED = { radius: 0.223, height: 0.15 } as const;
const FRIED_EGG = { scale: 0.74, x: -0.075, z: -0.055 } as const;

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

/** Where the small bits of vegetable lie, all over the side of the heap one sees; every other one is of the second kind. */
const BITS = spots([
  [-58, 0.17],
  [-40, 0.125],
  [-30, 0.2],
  [-12, 0.155],
  [-4, 0.085],
  [6, 0.21],
  [22, 0.15],
  [36, 0.205],
  [48, 0.09],
  [56, 0.165],
  [70, 0.2],
  [84, 0.13],
  [98, 0.195],
  [116, 0.115],
  [122, 0.205],
  [142, 0.16],
  [156, 0.2],
  [172, 0.155],
  [-18, 0.205],
  [186, 0.21],
  [30, 0.1],
  [76, 0.165],
  [12, 0.115],
  [106, 0.155],
  [-48, 0.21],
  [134, 0.115],
]);

/** One kind of vegetable alone uses only this many of the spots. */
const ALONE = 20;

/** How a bit lies on the heap: its height, and the slope there. */
function onHeap({ x, z }: Spot): { readonly y: number; readonly up: Vec3 } {
  const { radius, height } = FRIED;
  const y = crest(Math.hypot(x, z), FRIED);
  return {
    y: PLATE_FLOOR + y,
    up: [x / radius ** 2, Math.max(0.02, y) / height ** 2, z / radius ** 2],
  };
}

/** A small die of carrot, half sunk in the rice. */
function carrotDie(spot: Spot): PartSpec[] {
  const size = 0.036;
  const { y, up } = onHeap(spot);
  return [
    {
      shape: { kind: "roundedBox", size: [size, size, size], radius: 0.005 },
      color: FOOD.carrot.raw,
      position: [spot.x, y + 0.006, spot.z],
      rotation: lyingOn(up, rad(spot.turn)),
    },
  ];
}

/** A small die of onion, almost white, with a thin pale purple edge on one side. */
function onionDie(spot: Spot): PartSpec[] {
  const size = 0.039;
  const { y, up } = onHeap(spot);
  const [half, tall] = [size / 2, size * 0.4];
  /** A sharp block between two places along x: twelve triangles, a rounded one has a hundred. */
  const block = (from: number, to: number, color: number): PartSpec => ({
    shape: {
      kind: "extrude",
      outline: [
        [from, -tall],
        [to, -tall],
        [to, tall],
        [from, tall],
      ],
      depth: size,
    },
    color,
    position: [0, 0, -half],
  });
  return placeGroup(
    [block(-half, half, FOOD.onion.served), block(half, half + 0.007, FOOD.onion.servedEdge)],
    lyingOn(up, rad(spot.turn)),
    [spot.x, y + 0.006, spot.z],
  );
}

/**
 * Fried rice: a high golden heap with pale grains, the plate free round it, a small fried egg on its back and small bits
 * of vegetable all over. With two kinds they take turns.
 */
function friedRice(kit: RendererKit, has: Has): BufferGeometry {
  const dish = composer();
  dish.bake(riceDome(kit, FRIED, { fried: true, count: 130 }), {
    position: [0, PLATE_FLOOR - 0.002, 0],
  });
  const { x, z, scale } = FRIED_EGG;
  dish.use(ingredientGeometry(kit, "egg", "cooked:fry"), {
    position: [x, PLATE_FLOOR + crest(Math.hypot(x, z), FRIED) - 0.002, z],
    rotation: [rad(-14), rad(25), rad(18)],
    scale,
  });
  const carrot = has("carrot");
  const onion = has("onion");
  // Alone, one kind leaves half the places to the rice.
  const bits = (own: number): Spot[] =>
    BITS.filter((_, i) => (carrot && onion ? i % 2 === own : i < ALONE && i % 3 !== 2));
  dish.bake([
    ...(carrot ? bits(0) : []).flatMap(carrotDie),
    ...(onion ? bits(1) : []).flatMap(onionDie),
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
  const dome = { radius: 0.165, height: 0.17 } as const;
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
