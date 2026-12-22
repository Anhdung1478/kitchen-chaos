import type { BufferGeometry } from "three";
import { bakeParts, deform, linearRgb, recolor, type PartSpec } from "../geometry";
import type { RendererKit } from "../kit";
import { FOOD } from "../style/palette";
import type { Has } from "./build";
import { assemble, composer, ingredientGeometry, rad } from "./compose";
import { carrotShred, cucumberSlice, lettuceFrill, porkSlice } from "./parts";
import { PLATE_FLOOR } from "./shared";

const BREAD_HEIGHT = 0.118;
/** The loaf is cut here: the bottom 60 % stays, the top 40 % becomes a lid. */
const CUT = BREAD_HEIGHT * 0.6;
/** The loaf is this much wider than the grilled baguette, so that the filling has a bed wide enough to be read. */
const WIDEN = 1.35;
const HALF_WIDTH = 0.0714 * WIDEN;
/** The lid is hinged at the back edge: how far it is lifted there, and how far it is tipped open. */
const HINGE = { lift: 0.014, back: 0.012, tip: 0.72 } as const;
const YAW = 18;
/** The whole sandwich is this much larger than the grilled baguette it is made from. */
const SIZE = 1.12;
/** Moves the open sandwich forward or back so that it sits in the middle of the plate. */
const SHIFT_Z = 0.01;

/** The lid: the cooked loaf with everything below the cut flattened onto it, its underside the colour of crumb. */
function lidOf(bread: BufferGeometry): BufferGeometry {
  const flat = deform(bread, ([x, y, z]) => [x, Math.max(y, CUT), z * WIDEN]);
  const crumb = linearRgb(FOOD.bread.slash);
  const out = recolor(flat, (rgb, [, y]) =>
    Math.abs(y - CUT) < 1e-4 ? [crumb[0], crumb[1], crumb[2]] : rgb,
  );
  flat.dispose();
  return out.translate(0, -CUT, HALF_WIDTH);
}

/** The bottom 60 % of the loaf: a plain capsule loaf (no slashes or stripes, they are on the lid) cut flat, crumb on top. */
function bottomOf(): BufferGeometry {
  const loaf = bakeParts([
    {
      shape: { kind: "capsule", radius: 0.0714, length: 0.34, capSegments: 4, radialSegments: 14 },
      color: FOOD.bread.cooked,
      gradient: { axis: "x", from: FOOD.bread.cookedUnder, to: FOOD.bread.cooked },
      position: [0, BREAD_HEIGHT / 2, 0],
      rotation: [0, 0, Math.PI / 2],
      scale: [0.8 * (BREAD_HEIGHT / 0.1142), 1, WIDEN],
    },
  ]);
  const flat = deform(loaf, ([x, y, z]) => [x, Math.min(y, CUT), z]);
  const crumb = linearRgb(FOOD.bread.slash);
  const out = recolor(flat, (rgb, [, y]) =>
    y > CUT - 1e-4 ? [crumb[0], crumb[1], crumb[2]] : rgb,
  );
  loaf.dispose();
  flat.dispose();
  return out;
}

/** Slices of pork like shingles along the loaf, sticking out at the front unless something else lies there. */
function pork(places: readonly number[], front: number): PartSpec[] {
  return places.flatMap((x, i) =>
    porkSlice(
      { width: 0.112, depth: 0.13 },
      {
        position: [x, CUT + 0.02 + (i % 2) * 0.006, front],
        rotation: [rad(12), rad(i % 2 === 0 ? 6 : -8), rad(7)],
      },
    ),
  );
}

/** Slices of cucumber leaning against what is behind them. */
function cucumber(places: readonly (readonly [x: number, z: number])[]): PartSpec[] {
  return places.flatMap(([x, z], i) =>
    cucumberSlice(0.05, {
      position: [x, CUT + 0.034 + (i % 2) * 0.006, z],
      rotation: [rad(38), 0, rad(i % 2 === 0 ? 8 : -6)],
    }),
  );
}

/** A bundle of orange carrot sticks at the right end of the loaf (moved by `shift`), on the pale crumb and out at the front. */
function carrot(shift = 0): PartSpec[] {
  return [0.082, 0.106, 0.13, 0.154, 0.178, 0.202, 0.094, 0.118, 0.142, 0.166, 0.19].map((x, i) =>
    carrotShred(
      [x + shift, CUT + 0.02 + (i > 5 ? 0.02 : 0), 0.052 + ((i * 2) % 3) * 0.008],
      86 + ((i * 5) % 3) * 4,
      0.14,
    ),
  );
}

type Row = readonly (readonly [x: number, z: number])[];
const FRONT_ROW: Row = [-0.16, -0.08, 0, 0.08, 0.16].map((x) => [x, 0.088]);
const BESIDE_EGG: Row = [-0.18, -0.115, 0.115, 0.18].map((x) => [x, 0.088]);
/** Between the pork and the carrot: two overlapping rows. */
const MIDDLE: Row = [
  [-0.002, 0.012],
  [0.044, 0.02],
  [-0.01, 0.088],
  [0.046, 0.084],
];

/** What lies beside carrot, on the rest of the loaf; carrot alone fills all of it. */
function withCarrot(has: Has): PartSpec[] {
  if (has("pork") && has("cucumber")) {
    return [...pork([-0.158, -0.084], 0.03), ...carrot(), ...cucumber(MIDDLE)];
  }
  if (has("pork")) return [...pork([-0.152, -0.074, 0.004], 0.03), ...carrot()];
  if (has("cucumber")) return [...cucumber(FRONT_ROW.slice(0, 3)), ...carrot()];
  return [-0.24, -0.12, 0].flatMap(carrot);
}

/**
 * The open sandwich along x, its bread at the origin: a grilled baguette, split and opened towards the camera, the lid
 * tipped back so that the filling lies in the open: slabs of pork, fried eggs, a row of cucumber slices, a frill of
 * lettuce, carrot shreds. Any part of a banh mi's fillings has a look, also those that are no dish yet.
 */
export function openBanhMi(kit: RendererKit, has: Has): BufferGeometry {
  const bottom = bottomOf();
  const lid = lidOf(ingredientGeometry(kit, "bread", "cooked"));
  const dish = composer();
  dish.use(bottom);
  dish.use(lid, {
    position: [0, CUT + HINGE.lift, -HALF_WIDTH - HINGE.back],
    rotation: [-HINGE.tip, 0, 0],
  });
  if (has("lettuce")) dish.bake([lettuceFrill(0.46, 0.165, 6)], { position: [0, CUT + 0.012, 0] });
  // With carrot and cucumber as well, each filling has its own third of the loaf, the cucumber
  // in the middle: orange is lost next to brown pork.
  if (has("carrot")) {
    dish.bake(withCarrot(has));
  } else {
    const front = has("cucumber") ? 0.004 : has("lettuce") ? 0.008 : 0.03;
    if (has("pork")) dish.bake(pork([-0.142, -0.048, 0.046, 0.14], front));
    if (has("cucumber")) dish.bake(cucumber(has("fried-egg") ? BESIDE_EGG : FRONT_ROW));
  }
  if (has("fried-egg")) {
    const egg = ingredientGeometry(kit, "egg", "cooked:fry");
    if (has("pork") || has("cucumber")) {
      dish.use(egg, {
        position: [0, CUT + (has("pork") ? 0.045 : 0.03), has("pork") ? 0.04 : 0.045],
        rotation: [rad(14), rad(30), 0],
        scale: has("pork") ? [0.72, 0.9, 0.58] : [0.58, 0.9, 0.52],
      });
    } else {
      for (const side of [-1, 1]) {
        dish.use(egg, {
          position: [side * 0.105, CUT + 0.014, 0.03],
          rotation: [rad(14), rad(side * 50), 0],
          scale: [0.56, 0.9, 0.56],
        });
      }
    }
  }
  const sandwich = dish.build();
  bottom.dispose();
  lid.dispose();
  return sandwich;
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
