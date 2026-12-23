// One-shot effects for game events (the renderer's "Suggested wiring"). Pure over plain positions:
// the caller turns each call into fx.burst. The score "+total" pop is DOM (Task 18).
import { INGREDIENT_IDS, fxColorFor, type FxBurstKind, type IngredientId } from "@kc/game-renderer";
import type { EntityView } from "../game/entityView";
import type { GameEvent } from "../net/protocol";

export type FxCall = {
  burst: FxBurstKind;
  at: { x: number; y: number; z: number };
  color?: number;
};

type Anchor = (stationId: number) => { x: number; y: number; z: number };

function isIngredient(def: string): def is IngredientId {
  return (INGREDIENT_IDS as readonly string[]).includes(def);
}

function copy(p: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
  return { x: p.x, y: p.y, z: p.z };
}

/** Over the head of a chef who was hit: so many stars, in a ring of this radius, at this height. */
const STARS = 4;
const STAR_RADIUS = 0.35;
const STAR_HEIGHT = 1.1;
/** The middle of a chef who comes back. */
const CHEF_HEIGHT = 0.6;
const FLOOR_FIRE_HEIGHT = 0.1;

/** The station of `type` whose tile centre is nearest the chef of `slot`; null without either. */
export function nearestStationOfType(view: EntityView, slot: number, type: string): number | null {
  const chef = view.players.get(slot);
  if (chef === undefined) return null;
  let best: number | null = null;
  let bestDistance = Infinity;
  for (const s of view.stations.values()) {
    if (s.type !== type) continue;
    const d = Math.hypot(s.x + 0.5 - chef.x, s.y + 0.5 - chef.y);
    if (d < bestDistance) {
      bestDistance = d;
      best = s.id;
    }
  }
  return best;
}

export function effectsForEvents(
  events: readonly GameEvent[],
  view: EntityView,
  anchor: Anchor,
): FxCall[] {
  const out: FxCall[] = [];
  for (const e of events) {
    switch (e.e) {
      case "chopDone": {
        const item = view.items.get(e.itemId);
        if (item?.loc.t !== "station") break;
        const call: FxCall = { burst: "chopFlecks", at: copy(anchor(item.loc.id)) };
        if (isIngredient(item.def)) call.color = fxColorFor(item.def);
        out.push(call);
        break;
      }
      case "orderServed": {
        const window = nearestStationOfType(view, e.slot, "serving-window");
        if (window === null) break;
        out.push({ burst: "confetti", at: copy(anchor(window)) });
        out.push({ burst: "sparkle", at: copy(anchor(window)) });
        break;
      }
      case "trash": {
        const trash = nearestStationOfType(view, e.slot, "trash");
        if (trash === null) break;
        out.push({ burst: "dashPuff", at: copy(anchor(trash)) });
        break;
      }
      case "fireOut":
        out.push({ burst: "extinguish", at: copy(anchor(e.stationId)) });
        break;
      case "knockedOut": {
        const x = e.x / 100;
        const z = e.y / 100;
        out.push({ burst: "dashPuff", at: { x, y: 0, z } });
        for (let i = 0; i < STARS; i++) {
          const a = ((i + 0.5) * 2 * Math.PI) / STARS;
          const at = {
            x: x + Math.cos(a) * STAR_RADIUS,
            y: STAR_HEIGHT,
            z: z + Math.sin(a) * STAR_RADIUS,
          };
          out.push({ burst: "sparkle", at });
        }
        break;
      }
      case "chefBack": {
        // The body has waited at its spawn since the hit.
        const chef = view.players.get(e.slot);
        if (chef === undefined) break;
        out.push({ burst: "sparkle", at: { x: chef.x, y: CHEF_HEIGHT, z: chef.y } });
        break;
      }
      case "floorFireOut":
        if (!e.sprayed) break;
        out.push({
          burst: "extinguish",
          at: { x: e.x + 0.5, y: FLOOR_FIRE_HEIGHT, z: e.y + 0.5 },
        });
        break;
      default:
        break;
    }
  }
  return out;
}
