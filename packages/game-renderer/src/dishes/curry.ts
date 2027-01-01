import type { BufferGeometry } from "three";
import { CURRY, currySauce } from "../ingredients/pantry/paint";
import { carrotRound, potatoChunk } from "../ingredients/produce/paint";
import { merge, mix, place, ribbon, smooth, span, type V3 } from "../paint";
import type { Has } from "./build";
import { riceHeap } from "./grains";
import { into, part, PLATE, serve, type Part, type Slot } from "./serve";
import { PLATE_FLOOR } from "./shared";
import { servedChicken } from "./toppings";

const SAUCE_HIGH = 0.026;
/** What lies in the sauce stands a little under its surface. */
const IN_SAUCE = PLATE_FLOOR + SAUCE_HIGH - 0.014;

/** The rice at the left, the sauce over the rest of the plate, two patches of pieces in it. */
const SLOTS = {
  rice: { at: [-0.135, PLATE_FLOOR, -0.03] },
  sauce: { at: [0.055, PLATE_FLOOR, 0.01] },
  back: { at: [0.09, IN_SAUCE, -0.105] },
  front: { at: [0.095, IN_SAUCE, 0.085] },
} as const satisfies Record<string, Slot>;

/** A white dome of steamed rice. */
const rice = (slot: Slot): Part =>
  part(
    "rice",
    "glazed",
    into(
      slot,
      riceHeap({ radius: 0.155, height: 0.15, finish: "steamed", grains: 250, seed: 2 }).geometry,
    ),
  );

/** The sauce, ladled beside the rice and run up against it. */
const sauce = (slot: Slot): BufferGeometry =>
  into(
    slot,
    place(
      currySauce({ radius: 0.232, height: SAUCE_HIGH, lobes: 0.1, cream: 0, lumps: 0, seed: 3 }),
      { scale: [1.02, 1, 1.06] },
    ),
  );

/** Coconut cream stirred into the sauce: a spiral that thins out towards its end, soft at its edges. */
function cream(slot: Slot): BufferGeometry {
  const turns = 1.6;
  const spiral = span(28).map((s) => {
    const a = 2.2 + s * turns * Math.PI * 2;
    const r = 0.014 + 0.096 * s;
    return { p: [r * Math.cos(a), 0, 1.15 * r * Math.sin(a)] as V3, n: [0, 1, 0] as V3 };
  });
  const thin = (s: number): number => smooth(0, 0.06, s) * (1 - 0.72 * s);
  return into(
    slot,
    merge([
      ribbon(
        spiral,
        (s) => 0.05 * thin(s),
        () => mix(CURRY.sauceGold, CURRY.cream, 0.45),
        0.001,
      ),
      ribbon(
        spiral,
        (s) => 0.03 * thin(s),
        () => CURRY.cream,
        0.002,
      ),
    ]),
  );
}

/** A chunk of potato: where it lies, its size, its turn, and whether an edge of skin is left on it. */
type Chunk = readonly [at: V3, size: number, yaw: number, skin: boolean];

/** Three chunks at the back of the sauce. */
const BACK: readonly Chunk[] = [
  [[-0.07, 0, 0], 0.115, 0.5, false],
  [[0.035, 0, -0.03], 0.12, -0.35, true],
  [[0.105, 0, 0.055], 0.11, 0.9, false],
];

/** Boiled potato in the sauce. */
const potato = (slot: Slot, chunks: readonly Chunk[]): Part =>
  part(
    "potato",
    "glazed",
    ...chunks.map(([at, size, yaw, skin], k) =>
      into(
        slot,
        place(potatoChunk(size, { finish: "boiled", seed: k * 2.1 + 1, skin }), {
          position: at,
          rotation: [0.06, yaw, -0.05],
        }),
      ),
    ),
  );

/** Boiled chicken in the sauce: the end of a leg with its white bone, and two pieces of meat. */
const chicken = (slot: Slot): Part =>
  part(
    "chicken",
    "glazed",
    into(
      slot,
      servedChicken({ size: 0.66, at: [0, 0.004, -0.03], rotation: [0, 0.3, 0.1] }, [
        { size: 0.85, at: [-0.085, 0, 0.065], rotation: [0, 0.2, 0] },
        { size: 0.85, at: [0.03, 0, 0.066], rotation: [0, 1.2, 0] },
      ]),
    ),
  );

/** Thick rounds of boiled carrot, each leaning on the one beside it. */
function carrot(slot: Slot): Part {
  const rounds: [V3, number, number][] = [
    [[-0.115, 0.018, 0.035], 0.3, 0.06],
    [[-0.035, 0.03, 0.06], -0.1, 0.062],
    [[0.045, 0.022, 0.055], 0.25, 0.06],
    [[0.1, 0.024, 0], -0.3, 0.058],
    [[0.01, 0.022, -0.015], 0.1, 0.056],
  ];
  return part(
    "boiled-carrot",
    "glazed",
    ...rounds.map(([at, lean, r], k) =>
      into(
        slot,
        place(carrotRound(r, { finish: "boiled", seed: k * 1.7, around: 10, thick: 0.032 }), {
          position: at,
          rotation: [0.42, 0, lean],
        }),
      ),
    ),
  );
}

/**
 * Curry: a white dome of rice at the left, the sauce over the rest of the plate and the pieces standing in it, potato
 * at the back and the other kind in front. One kind alone takes all of the sauce.
 */
export function curryFood(has: Has): BufferGeometry {
  const [p, c, k] = [has("potato"), has("chicken"), has("boiled-carrot")];
  const pool = [sauce(SLOTS.sauce)];
  if (!p && !c && !k) pool.push(cream({ at: [0.125, PLATE_FLOOR + SAUCE_HIGH + 0.005, 0.025] }));
  const parts = [
    rice(c || k ? SLOTS.rice : { ...SLOTS.rice, size: 0.9 }),
    part("curry", "wet", ...pool),
  ];
  if (p) {
    parts.push(
      c || k
        ? potato(SLOTS.back, BACK)
        : potato({ at: [0.09, IN_SAUCE, 0] }, [
            [[-0.02, 0, -0.125], 0.12, 0.5, false],
            [[0.095, 0, -0.07], 0.125, -0.35, true],
            [[0, 0, 0.01], 0.13, 0.9, false],
            [[0.105, 0, 0.07], 0.12, 0.2, false],
            [[-0.02, 0, 0.14], 0.125, 1.2, true],
          ]),
    );
  }
  if (c) {
    parts.push(chicken(p ? SLOTS.front : { at: [0.085, IN_SAUCE, 0.01], yaw: 0.25, size: 1.12 }));
  }
  if (k) parts.push(carrot(SLOTS.front));
  return serve(
    parts,
    { floor: PLATE_FLOOR, reach: 0.04, shade: 0.8 },
    { glazed: { shade: 0.6 }, wet: { reach: 0.015, shade: 0.5 } },
    PLATE,
  );
}
