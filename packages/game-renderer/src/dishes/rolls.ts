import type { BufferGeometry } from "three";
import { bakeParts, createPrng, type PartSpec } from "../geometry";
import { placeGroup } from "../ingredients/helpers";
import type { RendererKit } from "../kit";
import { FOOD } from "../style/palette";
import type { Has } from "./build";
import { composer, rad, type Composer } from "./compose";
import { cucumberSlice, lettuceLeaf, porkSlice, servedShrimp } from "./parts";
import { PLATE_FLOOR } from "./shared";

const ROLL = { radius: 0.067, straight: 0.27 } as const;
const HALF_LENGTH = ROLL.straight / 2 + ROLL.radius;
/** Distance between roll axes, a hair more than the diameter. */
const PITCH = 0.138;
/** Degrees between one roll and the next: they fan out a little. */
const FAN = 3;

/** One roll of rice paper lying along x on the ground, its ends folded shut. */
function wrapper(): BufferGeometry {
  return bakeParts([
    {
      shape: {
        kind: "capsule",
        radius: ROLL.radius,
        length: ROLL.straight,
        capSegments: 3,
        radialSegments: 16,
      },
      color: FOOD["rice-paper"].raw,
      position: [0, ROLL.radius, 0],
      rotation: [0, 0, Math.PI / 2],
    },
  ]);
}

/**
 * A filling pressed against the paper from inside: a strip along the roll, from one angle to another (degrees round the
 * axis, 0 up, 90 towards the camera), `over` above the paper so that it shows as if the paper were clear.
 */
function strip(color: number, from: number, to: number, over: number, length: number): PartSpec {
  const radius = ROLL.radius + over;
  return {
    shape: {
      kind: "cylinder",
      radiusTop: radius,
      radiusBottom: radius,
      height: length,
      radialSegments: Math.ceil((to - from) / 24),
      openEnded: true,
      thetaStart: rad(from + 90),
      thetaLength: rad(to - from),
    },
    color,
    position: [0, ROLL.radius, 0],
    rotation: [0, 0, Math.PI / 2],
  };
}

/** Lettuce leaves fanning out of both ends of a roll. */
function leaves(seed: number): PartSpec[] {
  const next = createPrng(seed);
  return [-1, 1].flatMap((end) =>
    [-1, 0, 1].flatMap((i) =>
      placeGroup(
        [lettuceLeaf(0.062, 0.052, i !== 0)],
        [0, (end > 0 ? 0 : Math.PI) - end * i * (0.5 + next() * 0.15), 0.12 * i],
        [end * (HALF_LENGTH - 0.03), ROLL.radius + i * 0.006, i * 0.02],
      ),
    ),
  );
}

/** Cucumber batons sticking out of both ends of a roll. */
function batons(): PartSpec[] {
  return [-1, 1].map((end) => ({
    shape: {
      kind: "cylinder",
      radiusTop: 0.026,
      radiusBottom: 0.026,
      height: 0.06,
      radialSegments: 9,
    },
    color: FOOD.cucumber.raw,
    capColor: FOOD.cucumber.flesh,
    position: [end * (HALF_LENGTH + 0.002), ROLL.radius + 0.012, 0],
    rotation: [0, 0, Math.PI / 2],
  }));
}

/** White noodles along the front of a roll, their ends hanging out of it. */
function strands(): PartSpec[] {
  return [40, 62, 84].map((angle, i): PartSpec => {
    const r = ROLL.radius + 0.002;
    const [y, z] = [ROLL.radius + r * Math.cos(rad(angle)), r * Math.sin(rad(angle))];
    const reach = HALF_LENGTH + 0.024 - i * 0.012;
    return {
      shape: {
        kind: "tube",
        points: [
          [-reach, y * 0.55, z * 0.6],
          [-ROLL.straight / 2, y, z],
          [0, y + 0.002, z],
          [ROLL.straight / 2, y, z],
          [reach, y * 0.55, z * 0.6],
        ],
        radius: 0.0115,
        tubularSegments: 8,
        radialSegments: 4,
      },
      color: FOOD["rice-noodles"].cooked,
    };
  });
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

/** A whole roll, what is in it showing through the paper: lettuce at the back, noodles at the front, the rest on top. */
function wholeRoll(dish: Composer, kit: RendererKit, has: Has, row: number): void {
  const yaw = row * FAN;
  const cos = Math.cos(rad(yaw));
  const sin = Math.sin(rad(yaw));
  const turn: Turn = ([px, py, pz], own, scale) => ({
    position: [
      row * 0.004 + px * cos + pz * sin,
      PLATE_FLOOR - 0.002 + py,
      row * PITCH - px * sin + pz * cos,
    ],
    rotation: [0, rad(yaw + own), 0],
    scale,
  });
  const whole = turn([0, 0, 0], 0, 1);
  dish.use(kit.geometries.get("dish-part:roll", wrapper), whole);
  const noodles = has("rice-noodles");
  if (has("lettuce")) {
    dish.bake(
      [
        strip(FOOD.lettuce.raw, -80, noodles ? 24 : 0, 0.001, ROLL.straight * 0.9),
        ...leaves(81 + row),
      ],
      whole,
    );
  }
  // On top, or towards the back when the noodles have the front.
  const back = noodles ? -0.012 : 0.018;
  if (has("shrimp")) {
    for (const x of [-0.078, 0.078]) {
      dish.use(servedShrimp(kit), turn([x, ROLL.radius * 2 - 0.02, back], x > 0 ? 200 : 20, 0.5));
    }
  }
  if (has("pork")) {
    dish.bake(
      [-0.076, 0.076].flatMap((px) =>
        porkSlice(
          { width: 0.138, depth: noodles ? 0.07 : 0.084 },
          {
            position: [px, ROLL.radius * 2 - 0.004, back],
            rotation: [rad(noodles ? -4 : 10), 0, 0],
          },
        ),
      ),
      whole,
    );
  }
  if (has("cucumber")) {
    dish.bake(
      [
        ...batons(),
        ...[-0.1, 0, 0.1].flatMap((px) =>
          cucumberSlice(0.046, {
            position: [px, ROLL.radius * 2 - 0.004, 0.01],
            rotation: [rad(14), 0, 0],
          }),
        ),
      ],
      whole,
    );
  }
  if (noodles) dish.bake(strands(), whole);
}

/** Three fresh rolls side by side, as wide as the plate allows. */
export function rollsFood(kit: RendererKit, has: Has): BufferGeometry {
  const dish = composer();
  for (const row of [-1, 0, 1]) wholeRoll(dish, kit, has, row);
  return dish.build();
}
