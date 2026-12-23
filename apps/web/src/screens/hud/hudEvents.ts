import type { GameEvent } from "../../net/protocol";
import { TICK_RATE } from "../../net/protocol";
import type { OrderView } from "../../game/entityView";
import type { MessageKey, Params } from "../../i18n/types";

/** What a batch of match events does to the HUD. */
export interface HudEffects {
  toasts: { variant: "info" | "warning"; key: MessageKey; params?: Params; about?: string }[];
  /** The red vignette (an order ran out). */
  flash: boolean;
  /** Orders that were served or ran out, to animate their cards out. */
  cardStatus: { id: number; status: "served" | "expired" }[];
  comboLost: boolean;
}

/** The share of an order's time left (1 = full, 0 = expired). Drives the card's bar. */
export function orderFraction(order: OrderView, serverTick: number): number {
  const total = order.duration * TICK_RATE;
  if (!(total > 0)) return 0;
  const f = (order.expiresAtTick - serverTick) / total;
  return Math.min(1, Math.max(0, f));
}

/**
 * The HUD's reaction to match events. `names` maps a slot to the player's display name,
 * `prevCombo` is the combo before the batch and `gone` holds the slots the room no longer has:
 * their players left for good, the others only lost the connection. `own` is this player's slot: they
 * are not told that they left or came back. Fire and burn warnings appear at most once per batch; the
 * HUD limits them further over time.
 */
export function hudEffectsForEvents(
  events: readonly GameEvent[],
  names: ReadonlyMap<number, string>,
  prevCombo: number,
  gone: ReadonlySet<number> = new Set(),
  own = -1,
): HudEffects {
  const out: HudEffects = {
    toasts: [],
    flash: false,
    cardStatus: [],
    comboLost: false,
  };
  let combo = prevCombo;
  let fire = false;
  let burn = false;
  for (const ev of events) {
    switch (ev.e) {
      case "orderExpired":
        out.flash = true;
        out.cardStatus.push({ id: ev.id, status: "expired" });
        if (combo > 1) out.comboLost = true;
        combo = 1;
        break;
      case "orderServed":
        out.cardStatus.push({ id: ev.id, status: "served" });
        combo = ev.combo;
        break;
      case "playerLeft":
      case "playerBack":
        if (ev.slot === own) break;
        out.toasts.push({
          variant: "info",
          key:
            ev.e === "playerBack"
              ? "hud.playerBack"
              : gone.has(ev.slot)
                ? "hud.playerQuit"
                : "hud.playerLeft",
          params: { name: names.get(ev.slot) ?? `#${ev.slot + 1}` },
          about: `player:${ev.slot}`,
        });
        break;
      case "fireStart":
        if (!fire) out.toasts.push({ variant: "warning", key: "hud.fire" });
        fire = true;
        break;
      case "burnWarning":
        if (!burn) out.toasts.push({ variant: "warning", key: "hud.burnWarning" });
        burn = true;
        break;
      default:
        break;
    }
  }
  return out;
}

/** The combo after a batch of events (served sets it, an expired order resets it to 1). */
export function comboAfter(events: readonly GameEvent[], prevCombo: number): number {
  let combo = prevCombo;
  for (const ev of events) {
    if (ev.e === "orderServed") combo = ev.combo;
    else if (ev.e === "orderExpired") combo = 1;
  }
  return combo;
}
