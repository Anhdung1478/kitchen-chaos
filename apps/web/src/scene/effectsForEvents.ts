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

/** The serving window whose tile centre is nearest the chef of `slot`; null without either. */
function nearestWindow(view: EntityView, slot: number): number | null {
  const chef = view.players.get(slot);
  if (chef === undefined) return null;
  let best: number | null = null;
  let bestDistance = Infinity;
  for (const s of view.stations.values()) {
    if (s.type !== "serving-window") continue;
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
        const window = nearestWindow(view, e.slot);
        if (window === null) break;
        out.push({ burst: "confetti", at: copy(anchor(window)) });
        out.push({ burst: "sparkle", at: copy(anchor(window)) });
        break;
      }
      case "fireOut":
        out.push({ burst: "extinguish", at: copy(anchor(e.stationId)) });
        break;
      default:
        break;
    }
  }
  return out;
}
