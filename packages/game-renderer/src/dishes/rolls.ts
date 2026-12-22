import type { BufferGeometry } from "three";
import { bakeParts, createPrng, linearRgb, recolor, type PartSpec } from "../geometry";
import { placeGroup } from "../ingredients/helpers";
import type { RendererKit } from "../kit";
import { FOOD } from "../style/palette";
import type { Has } from "./build";
import { assemble, clipHalf, composer, rad, type Composer } from "./compose";
import { cucumberSlice, lettuceLeaf, porkSlice, servedShrimp } from "./parts";
import { PLATE_FLOOR } from "./shared";

const ROLL = { radius: 0.053, straight: 0.19 } as const;
const HALF_LENGTH = ROLL.straight / 2 + ROLL.radius;
/** Distance between roll axes, a hair more than the diameter. */
const PITCH = 0.118;
const FAN = 12;
/** The finished rolls are this much larger than the measures above. */
const SIZE = 1.05;
/** The see-through strip along the top of a roll: how far it is tinted towards what is inside. */
const SEE_THROUGH = 0.45;

/** One roll lying along x with its axis at height `radius`: wrapper, the filling showing through along the top. */
function wrapper(inside: number): BufferGeometry {
  const capsule = bakeParts([
    {
      shape: {
        kind: "capsule",
        radius: ROLL.radius,
        length: ROLL.straight,
        capSegments: 4,
        radialSegments: 14,
      },
      color: FOOD["rice-paper"].raw,
      position: [0, ROLL.radius, 0],
      rotation: [0, 0, Math.PI / 2],
    },
  ]);
  const filling = linearRgb(inside);
  const tinted = recolor(capsule, (rgb, [x, y]) => {
    if (!(y > ROLL.radius * 1.35 && Math.abs(x) < ROLL.straight * 0.55)) return rgb;
    const mix = (k: 0 | 1 | 2): number => rgb[k] + (filling[k] - rgb[k]) * SEE_THROUGH;
    return [mix(0), mix(1), mix(2)];
  });
  capsule.dispose();
  return tinted;
}

/** Lettuce leaves fanning out of both ends of a roll. */
function leaves(seed: number): PartSpec[] {
  const next = createPrng(seed);
  return [-1, 1].flatMap((end) =>
    [-1, 0, 1].flatMap((i) =>
      placeGroup(
        [lettuceLeaf(0.074, 0.046, i !== 0)],
        [0, (end > 0 ? 0 : Math.PI) - end * i * (0.5 + next() * 0.15), 0.12 * i],
        [end * (HALF_LENGTH - 0.022), ROLL.radius + i * 0.006, i * 0.016],
      ),
    ),
  );
}

/** Cucumber batons sticking out of both ends of a roll. */
function batons(): PartSpec[] {
  return [-1, 1].map((end) => ({
    shape: {
      kind: "cylinder",
      radiusTop: 0.019,
      radiusBottom: 0.019,
      height: 0.05,
      radialSegments: 8,
    },
    color: FOOD.cucumber.raw,
    capColor: FOOD.cucumber.flesh,
    position: [end * (HALF_LENGTH + 0.008), ROLL.radius + 0.012, 0],
    rotation: [0, 0, Math.PI / 2],
  }));
}

/** Two halves of a shrimp, a head and a tail, pressed on top of a roll. */
function shrimpOn(dish: Composer, kit: RendererKit, turn: Turn): void {
  const shrimp = servedShrimp(kit);
  const half = (side: "low" | "high"): BufferGeometry =>
    kit.geometries.get(`dish-part:shrimp-${side}`, () => clipHalf(shrimp, "x", side));
  const lift = ROLL.radius * 2 - 0.016;
  dish.use(half("low"), turn([-0.055, lift, 0], 90, 0.5));
  dish.use(half("high"), turn([0.055, lift, 0], -90, 0.5));
}

type Turn = (
  position: readonly [number, number, number],
  yaw: number,
  scale: number,
) => {
  readonly position: readonly [number, number, number];
  readonly rotation: readonly [number, number, number];
  readonly scale: number;
};

/** Where roll `i` of the row lies: rolls fan out a little from the middle one. */
function rollPlace(row: number): { x: number; z: number; yaw: number } {
  return { x: row * 0.015, z: row * PITCH, yaw: row * FAN };
}

/** A whole roll with what is in it: on top, through the paper, and out of the ends. */
function wholeRoll(dish: Composer, kit: RendererKit, has: Has, row: number): void {
  const { x, z, yaw } = rollPlace(row);
  const cos = Math.cos(rad(yaw));
  const sin = Math.sin(rad(yaw));
  const turn: Turn = ([px, py, pz], own, scale) => ({
    position: [x + px * cos + pz * sin, PLATE_FLOOR - 0.002 + py, z - px * sin + pz * cos],
    rotation: [0, rad(yaw + own), 0],
    scale,
  });
  const whole = turn([0, 0, 0], 0, 1);
  const inside = has("lettuce")
    ? FOOD.lettuce.raw
    : has("shrimp")
      ? FOOD.shrimp.cooked
      : FOOD["rice-paper"].raw;
  dish.use(
    kit.geometries.get(`dish-part:roll-${has("lettuce") ? "green" : "pink"}`, () =>
      wrapper(inside),
    ),
    whole,
  );
  if (has("lettuce")) dish.bake(leaves(81 + row), whole);
  if (has("shrimp")) shrimpOn(dish, kit, turn);
  if (has("pork")) {
    dish.bake(
      [-0.056, 0.056].flatMap((px) =>
        porkSlice(
          { width: 0.098, depth: 0.066 },
          { position: [px, ROLL.radius * 2 - 0.002, 0.004], rotation: [rad(10), 0, 0] },
        ),
      ),
      whole,
    );
  }
  if (has("cucumber")) {
    dish.bake(
      [
        ...batons(),
        ...[-0.078, 0, 0.078].flatMap((px) =>
          cucumberSlice(0.036, {
            position: [px, ROLL.radius * 2 - 0.004, 0.006],
            rotation: [rad(12), 0, 0],
          }),
        ),
      ],
      whole,
    );
  }
}

const CUT = { radius: 0.066, height: 0.105 } as const;

/** Half a roll standing on its end, the cut face up: paper round lettuce round white noodles, the shrimp or pork inside. */
function cutHalf(has: Has): PartSpec[] {
  const disc = (radius: number, color: number, over: number): PartSpec => ({
    shape: {
      kind: "cylinder",
      radiusTop: radius,
      radiusBottom: radius,
      height: CUT.height + over,
      radialSegments: 14,
    },
    color,
    position: [0, (CUT.height + over) / 2, 0],
  });
  const parts = [
    disc(CUT.radius, FOOD["rice-paper"].raw, 0),
    disc(CUT.radius * 0.88, FOOD.lettuce.raw, 0.004),
    disc(CUT.radius * 0.66, FOOD["rice-noodles"].cooked, 0.008),
  ];
  // The ends of the noodle strands, standing up a little.
  for (let i = 0; i < 7; i += 1) {
    const angle = (i / 7) * Math.PI * 2;
    parts.push({
      shape: { kind: "sphere", radius: 0.0135, widthSegments: 6, heightSegments: 4 },
      color: FOOD["rice-noodles"].cooked,
      position: [0.032 * Math.cos(angle), CUT.height + 0.009, 0.032 * Math.sin(angle)],
    });
  }
  if (has("shrimp")) {
    parts.push({
      shape: {
        kind: "torus",
        radius: 0.014,
        tube: 0.011,
        radialSegments: 6,
        tubularSegments: 8,
        arc: Math.PI * 1.3,
      },
      color: FOOD.shrimp.cooked,
      position: [0, CUT.height + 0.014, 0],
      rotation: [Math.PI / 2, 0, 0.4],
    });
  }
  if (has("pork")) {
    parts.push({
      shape: { kind: "roundedBox", size: [0.05, 0.02, 0.026], radius: 0.006 },
      color: FOOD.pork.cooked,
      position: [0, CUT.height + 0.012, 0],
    });
  }
  return parts;
}

/**
 * Fresh rolls side by side, their filling on top and out of the ends. With noodles inside, the front roll is cut in two
 * and its halves stand with the cut faces up, because noodles in white paper cannot be seen any other way.
 */
export function rollsFood(kit: RendererKit, has: Has): BufferGeometry {
  const dish = composer();
  const cut = has("rice-noodles");
  for (const row of cut ? [-1.05, 0] : [-1, 0, 1]) wholeRoll(dish, kit, has, row);
  if (cut) {
    for (const side of [-1, 1]) {
      dish.bake(cutHalf(has), {
        position: [side * 0.085, PLATE_FLOOR + 0.016, 0.125],
        rotation: [rad(16), rad(side * 25), 0],
      });
    }
  }
  const rolls = dish.build();
  return assemble(
    [
      {
        geometry: rolls,
        place: { position: [0, PLATE_FLOOR * (1 - SIZE), 0], scale: SIZE },
      },
    ],
    [rolls],
  );
}
