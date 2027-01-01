import type { BufferGeometry } from "three";
import { noodleNest } from "../ingredients/pantry/paint";
import { herbBits, herbTuft, HERBS } from "../ingredients/produce/paint";
import { beefSlice, brothSurface } from "../ingredients/proteins/paint";
import { hash, merge, place, relight, tones, unit, type V3 } from "../paint";
import { PAINT_PHO_BROTH } from "../style/paint-dishes";
import type { Has } from "./build";
import { BOWL, into, part, serve, type Part, type Slot } from "./serve";
import { BROTH_RADIUS, BROTH_Y } from "./shared";
import { servedChicken } from "./toppings";

const BROTH = tones(PAINT_PHO_BROTH);
/** The painter's light in a bowl of soup: the shadow comes up from the broth. */
const LIGHT = { floor: BROTH_Y - 0.004, reach: 0.03, shade: 0.8 } as const;

/** The nest at the back left, the meat round the front right, herbs at the front left. */
const SLOTS = {
  nest: { at: [-0.035, BROTH_Y + 0.002, -0.045] },
  fan: { at: [0.075, BROTH_Y + 0.012, 0.055] },
  tuft: { at: [-0.095, BROTH_Y + 0.016, 0.075] },
} as const satisfies Record<string, Slot>;

/** The clear amber broth, its drops of fat where the player sees them. */
export const phoBroth = (): BufferGeometry =>
  relight(
    brothSurface({
      radius: BROTH_RADIUS,
      y: BROTH_Y,
      tones: BROTH,
      eyes: 9,
      sides: 20,
      seed: 5,
      clear: [[-0.035, -0.045, 0.15]],
    }),
    LIGHT,
  );

/** A white nest of rice noodles standing out of the broth. */
const noodles = (slot: Slot, radius = 0.175, height = 0.058, detail = 1.1): Part =>
  part(
    "rice-noodles",
    "glazed",
    into(
      slot,
      noodleNest({
        kind: "rice",
        radius,
        height,
        seed: 1,
        detail,
        loose: 0,
        soak: { level: 0.001, colour: BROTH.light, depth: 0.008 },
      }),
    ),
  );

/** A thin slice of beef: where it lies, how it is turned and how far it leans on the one before it. */
type Lie = readonly [x: number, y: number, z: number, yaw: number, tip: number];

/** Four slices in a bow from the right round to the front. */
const BOW: readonly Lie[] = [
  [0.075, 0.006, -0.085, -1.15, 0.22],
  [0.07, 0.014, -0.012, -0.8, 0.28],
  [0.02, 0.018, 0.045, -0.4, 0.32],
  [-0.05, 0.012, 0.078, -0.05, 0.3],
];

/** Thin slices of beef, each lying on the next, red in the middle and turned brown at the edge by the broth. */
const beef = (slot: Slot, lies: readonly Lie[]): Part =>
  part(
    "beef",
    "glazed",
    into(
      slot,
      merge(
        lies.map(([x, y, z, yaw, tip], k) =>
          place(
            place(beefSlice({ seed: k * 1.9 + 1, size: 0.6, done: 0.4, drape: 0.014 }), {
              rotation: [tip, 0, 0],
            }),
            { rotation: [0, yaw, 0], position: [x, y, z] },
          ),
        ),
      ),
    ),
  );

/** Chopped herbs: a tuft, and bits strewn round it over the noodles and the broth. */
function herbs(slot: Slot): Part {
  const bits = [];
  for (let k = 0; k < 26; k += 1) {
    const a = k * 2.4 + 0.5;
    const far = 0.06 + 0.055 * hash(k, 1, 11);
    bits.push({
      p: [far * Math.cos(a), 0.012, far * Math.sin(a)] as V3,
      n: unit([0.4 * (hash(k, 2, 11) - 0.5), 1, 0.4 * (hash(k, 3, 11) - 0.5)]),
      size: 0.046 + 0.012 * hash(k, 4, 11),
      turn: hash(k, 5, 11) * 6.3,
      colour: HERBS.chopped,
      tip: HERBS.choppedLight,
    });
  }
  const tuft = herbTuft(0.11, { seed: 3, bits: 26, high: 0.26, bit: 0.32 });
  return part("herbs", "glazed", into(slot, merge([tuft, herbBits(bits)])));
}

/**
 * Pho: a white nest of rice noodles at the back left of the clear broth, the meat in a bow round its front right and a
 * tuft of herbs at the front left. Without herbs the meat comes round to the front; without meat the nest fills the bowl.
 */
export function phoFood(has: Has): BufferGeometry {
  const withHerbs = has("herbs");
  const parts: Part[] = [];
  if (has("beef")) parts.push(noodles(SLOTS.nest));
  // Chicken is made of more triangles than thin slices of beef, so the nest under it is made of a few less.
  else if (has("chicken")) parts.push(noodles(SLOTS.nest, 0.175, 0.058, 0.95));
  else parts.push(noodles({ at: [-0.005, BROTH_Y + 0.002, -0.005] }, 0.2, 0.075));
  if (has("beef")) {
    parts.push(
      withHerbs
        ? beef(SLOTS.fan, BOW)
        : beef({ at: [0, BROTH_Y + 0.012, 0.09] }, [
            [0.125, 0.004, -0.085, -0.95, 0.24],
            [0.075, 0.014, -0.005, -0.5, 0.3],
            [-0.005, 0.018, 0.03, 0, 0.32],
            [-0.09, 0.01, 0.01, 0.45, 0.3],
          ]),
    );
  }
  if (has("chicken")) {
    parts.push(
      part(
        "chicken",
        "glazed",
        into(
          withHerbs
            ? { at: [0.085, BROTH_Y - 0.008, 0.045] }
            : { at: [0.025, BROTH_Y - 0.008, 0.075], yaw: -0.25, size: 1.15 },
          servedChicken({ size: 0.56, at: [0.02, 0.022, -0.055], rotation: [0, 0.75, 0.22] }, [
            { size: 0.8, at: [0.05, 0, 0.035], rotation: [0, 1.25, 0] },
            { size: 0.78, at: [-0.035, 0, 0.065], rotation: [0, -0.1, 0] },
          ]),
        ),
      ),
    );
  }
  if (withHerbs) parts.push(herbs(SLOTS.tuft));
  return serve(parts, LIGHT, { glazed: { glow: 0.3 } }, BOWL);
}
