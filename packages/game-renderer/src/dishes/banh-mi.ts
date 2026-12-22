import type { BufferGeometry } from "three";
import type { PartSpec } from "../geometry";
import { halfLoaf, LOAF, LOAF_CUT } from "../ingredients/pantry/bread";
import type { RendererKit } from "../kit";
import type { Has } from "./build";
import { assemble, composer, ingredientGeometry, rad } from "./compose";
import { carrotShred, cucumberSlice, lettuceFrill, porkSlice } from "./parts";
import { PLATE_FLOOR } from "./shared";

/** The lower half lies this far forward, so that its crumb and crust show in front of the filling. */
const LOWER_Z = 0.07;
/** The lower half is this much thicker than the loaf's, so that its crust shows under the filling. */
const LOWER_RISE = 1.9;
/** The height of the cut, on which the filling lies. */
const CUT = LOAF_CUT * LOWER_RISE;
/** The lid is hinged behind the lower half: how far it is lifted and moved back there, and how far it is tipped open. */
const HINGE = { lift: 0.022, back: 0.045, tip: 0.36 } as const;
const YAW = 14;
/** On a plate the sandwich is this much larger than the loaf it is made from. */
const SIZE = 1.13;
/** Moves the sandwich to the middle of the plate. */
const SHIFT_Z = 0.03;

type Row = readonly (readonly [x: number, z: number])[];

/** Slices of pork like shingles along the loaf, standing out of it towards the front; `lift` puts them on top of lettuce. */
function pork(places: readonly number[], z: number, lift = 0): PartSpec[] {
  return places.flatMap((x, i) =>
    porkSlice(
      { width: 0.118, depth: 0.13 },
      {
        position: [x, CUT + 0.036 + lift + (i % 2) * 0.007, z - Math.abs(x) * 0.12],
        rotation: [rad(30), rad(i % 2 === 0 ? 6 : -8), rad(6)],
      },
    ),
  );
}

/** Slices of cucumber leaning against what is behind them. */
function cucumber(places: Row, lift = 0): PartSpec[] {
  return places.flatMap(([x, z], i) =>
    cucumberSlice(0.052, {
      position: [x, CUT + 0.034 + lift + (i % 2) * 0.006, z],
      rotation: [rad(42), 0, rad(i % 2 === 0 ? 8 : -6)],
    }),
  );
}

/** A bundle of orange carrot sticks towards the right end of the loaf (moved by `shift`), out at the front. */
function carrot(shift = 0): PartSpec[] {
  return [0.07, 0.094, 0.118, 0.142, 0.166, 0.19, 0.082, 0.106, 0.13, 0.154, 0.178].map((x, i) =>
    carrotShred(
      [x + shift, CUT + 0.022 + (i > 5 ? 0.02 : 0), 0.07 + ((i * 2) % 3) * 0.008],
      80 + ((i * 5) % 3) * 9,
      0.13,
    ),
  );
}

const FRONT_ROW: Row = [-0.16, -0.08, 0, 0.08, 0.16].map((x) => [x, 0.112 - x * x]);
const BESIDE_EGG: Row = [-0.17, -0.105, 0.105, 0.17].map((x) => [x, 0.11 - x * x]);
/** Between the pork and the carrot: two overlapping rows. */
const MIDDLE: Row = [
  [-0.012, 0.06],
  [0.036, 0.066],
  [-0.016, 0.112],
  [0.04, 0.11],
];

/** What lies beside carrot, on the rest of the loaf; carrot alone fills all of it. */
function withCarrot(has: Has): PartSpec[] {
  if (has("pork") && has("cucumber")) {
    return [...pork([-0.158, -0.08], 0.08), ...carrot(), ...cucumber(MIDDLE)];
  }
  if (has("pork")) return [...pork([-0.158, -0.078, 0.002], 0.08), ...carrot()];
  if (has("cucumber")) return [...cucumber(FRONT_ROW.slice(0, 3)), ...carrot()];
  return [-0.24, -0.12, 0].flatMap(carrot);
}

/**
 * The open sandwich along x: a grilled loaf cut open towards the camera, its lid tipped back like a hinge, the filling
 * standing out of the gap: slabs of pork, fried eggs, a row of cucumber slices, a frill of lettuce, carrot shreds. Any
 * part of a banh mi's fillings has a look, also those that are no dish yet.
 */
export function openBanhMi(kit: RendererKit, has: Has): BufferGeometry {
  const dish = composer();
  dish.bake(halfLoaf("lower"), {
    position: [0, 0, LOWER_Z],
    scale: [1, LOWER_RISE, 1],
  });
  const turn = Math.sin(HINGE.tip);
  const flat = Math.cos(HINGE.tip);
  // Turned about its back edge, which is LOAF.depth behind the middle and LOAF_CUT above its bottom.
  dish.bake(halfLoaf("lid"), {
    position: [
      0,
      CUT + HINGE.lift + LOAF.depth * turn - LOAF_CUT * flat,
      LOAF.depth * flat - LOAF.depth - HINGE.back + LOAF_CUT * turn,
    ],
    rotation: [-HINGE.tip, 0, 0],
  });
  if (has("lettuce")) {
    dish.bake([lettuceFrill(0.455, has("pork") && has("fried-egg") ? 0.162 : 0.148, 7)], {
      position: [0, CUT + 0.046, 0.06],
      rotation: [rad(12), 0, 0],
    });
  }
  // With carrot and cucumber as well, each filling has its own third of the loaf, the cucumber
  // in the middle: orange is lost next to pink pork.
  if (has("carrot")) {
    dish.bake(withCarrot(has));
  } else {
    if (has("pork")) {
      const front = has("cucumber") ? 0.05 : has("lettuce") ? 0.035 : 0.08;
      // Beside an egg the pork has the left half of the loaf to itself, on top of any lettuce.
      dish.bake(
        has("fried-egg")
          ? pork([-0.165, -0.077, 0.011], has("lettuce") ? 0.05 : 0.072, has("lettuce") ? 0.024 : 0)
          : pork([-0.15, -0.05, 0.05, 0.15], front),
      );
    }
    if (has("cucumber")) {
      // Lettuce lies under the slices and stays seen in front of them.
      const places = has("fried-egg") ? BESIDE_EGG : FRONT_ROW;
      dish.bake(
        has("lettuce")
          ? cucumber(
              places.map(([x, z]) => [x, z - 0.03]),
              0.032,
            )
          : cucumber(places),
      );
    }
  }
  if (has("fried-egg")) {
    const egg = ingredientGeometry(kit, "egg", "cooked:fry");
    if (has("pork") || has("cucumber")) {
      dish.use(egg, {
        position: [
          has("pork") ? 0.122 : 0,
          CUT + (has("pork") ? 0.06 : 0.04),
          has("lettuce") ? 0.065 : 0.085,
        ],
        rotation: [rad(30), rad(30), 0],
        scale: [0.56, 0.9, 0.5],
      });
    } else {
      for (const side of [-1, 1]) {
        dish.use(egg, {
          position: [side * 0.1, CUT + 0.03, 0.07],
          rotation: [rad(26), rad(side * 50), 0],
          scale: [0.56, 0.9, 0.54],
        });
      }
    }
  }
  return dish.build();
}

/** Banh mi on its plate, laid diagonally. */
export function banhMiFood(kit: RendererKit, has: Has): BufferGeometry {
  const sandwich = openBanhMi(kit, has);
  return assemble(
    [
      {
        geometry: sandwich,
        place: { position: [0, PLATE_FLOOR, SHIFT_Z], rotation: [0, rad(YAW), 0], scale: SIZE },
      },
    ],
    [sandwich],
  );
}
