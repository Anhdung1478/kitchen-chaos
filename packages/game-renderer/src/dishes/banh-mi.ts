import type { BufferGeometry } from "three";
import { bakeParts, createPrng, deform, recolor, linearRgb, type PartSpec } from "../geometry";
import type { RendererKit } from "../kit";
import { FOOD } from "../style/palette";
import { assemble, ingredientGeometry, rad } from "./compose";
import { PLATE_FLOOR } from "./shared";

const BREAD_HEIGHT = 0.118;
/** The loaf is cut here: the bottom 60 % stays, the top 40 % becomes a lid. */
const CUT = BREAD_HEIGHT * 0.6;
const HALF_WIDTH = 0.071;
/** How far the lid sits above the cut, and how far it is tipped open at the front. */
const GAP = 0.04;
const LID_TIP = 0.42;
const LID_BACK = 0.0;
const YAW = 22;

/** The lid: the cooked loaf with everything below the cut flattened onto it, its underside the colour of crumb. */
function lidOf(bread: BufferGeometry): BufferGeometry {
  const flat = deform(bread, ([x, y, z]) => [x, Math.max(y, CUT), z]);
  const crumb = linearRgb(FOOD.bread.slash);
  const out = recolor(flat, (rgb, [, y]) =>
    Math.abs(y - CUT) < 1e-4 ? [crumb[0], crumb[1], crumb[2]] : rgb,
  );
  flat.dispose();
  return out;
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
      scale: [0.8 * (BREAD_HEIGHT / 0.1142), 1, 1],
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

/** The filling's loose parts: cucumber sticks with pale cut ends and carrot shreds (the pork is the cooked pork model). */
function filling(): PartSpec[] {
  const next = createPrng(71);
  const parts: PartSpec[] = [];
  for (const [x, z] of [
    [-0.14, 0.035],
    [-0.01, 0.04],
    [0.12, 0.035],
    [-0.07, -0.03],
    [0.07, -0.035],
  ] as const) {
    parts.push({
      shape: {
        kind: "cylinder",
        radiusTop: 0.012,
        radiusBottom: 0.012,
        height: 0.12,
        radialSegments: 6,
      },
      color: FOOD.cucumber.raw,
      capColor: FOOD.cucumber.flesh,
      position: [x, CUT + 0.026, z],
      rotation: [0, rad(next() * 16 - 8), Math.PI / 2],
    });
  }
  for (let i = 0; i < 7; i += 1) {
    parts.push({
      shape: { kind: "capsule", radius: 0.008, length: 0.07, capSegments: 2, radialSegments: 4 },
      color: FOOD.carrot.raw,
      position: [-0.17 + i * 0.056 + next() * 0.01, CUT + 0.036, 0.055 - next() * 0.1],
      rotation: [rad(90 + next() * 30 - 15), 0, rad(next() * 70 - 35)],
    });
  }
  return parts;
}

/**
 * Banh mi: the grilled baguette laid diagonally and split, its top 40 % a lid tipped open over a long strip of
 * grilled pork, cucumber sticks and carrot shreds, with herb leaves poking out of both ends.
 */
export function banhMiFood(kit: RendererKit): BufferGeometry {
  const bread = ingredientGeometry(kit, "bread", "cooked");
  const bottom = bottomOf();
  const lid = lidOf(bread).translate(0, -CUT, HALF_WIDTH);
  const loose = bakeParts(filling());
  const sandwich = assemble(
    [
      { geometry: bottom },
      {
        geometry: ingredientGeometry(kit, "pork", "cooked"),
        place: { position: [0, CUT - 0.004, 0], scale: [1.08, 0.7, 0.62] },
      },
      { geometry: loose },
      {
        geometry: ingredientGeometry(kit, "herbs", "chopped"),
        place: { position: [-0.165, CUT + 0.002, -0.005], rotation: [0, rad(80), 0], scale: 0.62 },
      },
      {
        geometry: ingredientGeometry(kit, "herbs", "chopped"),
        place: { position: [0.165, CUT + 0.002, -0.005], rotation: [0, rad(-100), 0], scale: 0.62 },
      },
      {
        geometry: lid,
        place: { position: [0, CUT + GAP, -HALF_WIDTH + LID_BACK], rotation: [-LID_TIP, 0, 0] },
      },
    ],
    [bottom, lid, loose],
  );
  return assemble(
    [{ geometry: sandwich, place: { position: [0, PLATE_FLOOR, 0], rotation: [0, rad(YAW), 0] } }],
    [sandwich],
  );
}
