import type { BufferGeometry } from "three";
import { noodleNest } from "../ingredients/pantry/paint";
import { boiledEggHalf, brothSurface } from "../ingredients/proteins/paint";
import { place, relight, tones } from "../paint";
import { PAINT_RAMEN_BROTH, PAINT_RAMEN_NOODLES } from "../style/paint-dishes";
import type { Has } from "./build";
import { BOWL, into, part, serve, tint, type Part, type Slot } from "./serve";
import { BROTH_RADIUS, BROTH_Y } from "./shared";
import { servedChicken, toppingShrimp } from "./toppings";

const BROTH = tones(PAINT_RAMEN_BROTH);
const NOODLES = tones(PAINT_RAMEN_NOODLES);
/** The painter's light in a bowl of soup: the shadow comes up from the broth. */
const LIGHT = { floor: BROTH_Y - 0.004, reach: 0.03, shade: 0.8 } as const;

/** The nest at the back, one topping at the front left and one at the right; one alone lies at the front. */
const SLOTS = {
  nest: { at: [-0.025, BROTH_Y - 0.01, -0.06] },
  left: { at: [-0.08, BROTH_Y - 0.012, 0.095], yaw: 0.35 },
  right: { at: [0.095, BROTH_Y - 0.01, 0.045] },
} as const satisfies Record<string, Slot>;

/** The cloudy tan broth, its drops of fat where the player sees them. */
export const ramenBroth = (): BufferGeometry =>
  relight(
    brothSurface({
      radius: BROTH_RADIUS,
      y: BROTH_Y,
      tones: BROTH,
      eyes: 8,
      sides: 20,
      seed: 11,
      clear: [[-0.025, -0.06, 0.14]],
    }),
    LIGHT,
  );

/** A tall yellow nest of wavy noodles. */
const noodles = (slot: Slot, radius = 0.155, height = 0.1): Part =>
  part(
    "wheat-noodles",
    "glazed",
    into(
      slot,
      tint(
        noodleNest({
          kind: "wheat",
          radius,
          height,
          seed: 2,
          detail: 1.1,
          loose: 3,
          soak: { level: 0.01, colour: BROTH.mid, depth: 0.01 },
        }),
        NOODLES,
        0.42,
      ),
    ),
  );

/** Half a boiled egg, its face up and towards the player. */
const egg = (...slots: readonly Slot[]): Part =>
  part(
    "boiled-egg",
    "glazed",
    ...slots.map((slot, k) => into(slot, boiledEggHalf({ size: 0.72, seed: 1 + 3 * k, tip: 0.3 }))),
  );

/** Boiled chicken: the end of a leg with its white bone up, and two pieces of meat in front of it. */
const chicken = (slot: Slot): Part =>
  part(
    "chicken",
    "glazed",
    into(
      slot,
      servedChicken({ size: 0.52, at: [0.025, 0.02, -0.055], rotation: [0, 0.85, 0.22] }, [
        { size: 0.78, at: [0.055, 0, 0.03], rotation: [0, 1.25, 0] },
        { size: 0.75, at: [-0.03, 0, 0.075], rotation: [0, -0.1, 0] },
      ]),
    ),
  );

/** Steamed shrimp lying in the broth, their curls towards the player. */
function shrimp(slots: readonly Slot[]): Part {
  const one = place(toppingShrimp(18), { scale: 0.62 });
  const all = part("shrimp", "glazed", ...slots.map((slot) => into(slot, one.clone())));
  one.dispose();
  return all;
}

/**
 * Ramen: a tall yellow nest of wavy noodles at the back of the tan broth and the toppings in front of it: the egg at
 * the front left, chicken or shrimp at the right. One topping alone takes the whole front; without any the nest fills
 * the bowl.
 */
export function ramenFood(has: Has): BufferGeometry {
  const [e, c, s] = [has("boiled-egg"), has("chicken"), has("shrimp")];
  const parts: Part[] = [];
  if (e || c || s) parts.push(noodles(SLOTS.nest));
  else parts.push(noodles({ at: [0, BROTH_Y - 0.01, 0] }, 0.2, 0.125));
  if (e) {
    parts.push(
      c || s ? egg(SLOTS.left) : egg(SLOTS.left, { at: [0.1, BROTH_Y - 0.012, 0.045], yaw: -0.6 }),
    );
  }
  if (c)
    parts.push(
      chicken(e ? SLOTS.right : { at: [0.08, BROTH_Y - 0.012, 0.048], yaw: -0.05, size: 1.15 }),
    );
  if (s) {
    parts.push(
      shrimp(
        e
          ? [
              { at: [0.07, BROTH_Y + 0.005, 0.12], yaw: -0.4, tip: 0.2 },
              { at: [0.13, BROTH_Y + 0.01, 0.01], yaw: -1.3, tip: 0.2 },
            ]
          : [
              { at: [-0.115, BROTH_Y + 0.008, 0.06], yaw: 0.9, tip: 0.2 },
              { at: [0, BROTH_Y + 0.008, 0.12], yaw: 0, tip: 0.2 },
              { at: [0.115, BROTH_Y + 0.008, 0.06], yaw: -0.9, tip: 0.2 },
            ],
      ),
    );
  }
  return serve(parts, LIGHT, { glazed: { shade: 0.6 } }, BOWL);
}
