import { useEffect, useRef, useState } from "react";
import type { MatchRuntime } from "../../game/runtime";
import type { MessageKey } from "../../i18n/types";
import { useT } from "../../i18n/useT";
import { useMatchHud } from "../../state/matchHud";
import { useToasts } from "../../state/toasts";
import { burnWarningActive } from "./worldLabelFeed";
import { comboAfter, hudEffectsForEvents } from "./hudEvents";
import type { OrderMark, OrderMarks } from "./OrderQueue";

/** A warning of the same kind is shown at most once in this time. */
export const WARNING_GAP_MS = 5000;
const MARK_MS = 2000;
const POP_MS = 600;
const DROP_SYNC_MS = 1000;
const THROTTLED: ReadonlySet<MessageKey> = new Set(["hud.fire", "hud.burnWarning"]);

export interface HudFeed {
  marks: OrderMarks;
  /** Counts up on every order that ran out (0 = none yet). */
  flash: number;
  /** The combo an order just raised to, for a moment. */
  pop: number | null;
}

/**
 * Turns the runtime's match events into HUD effects: toasts (a polite live region), the red flash,
 * served / expired marks for the order cards and the combo pop. Unsubscribes and clears its timers
 * when the runtime changes or the HUD unmounts.
 */
export function useHudFeed(runtime: MatchRuntime | null): HudFeed {
  const t = useT();
  const translate = useRef(t);
  translate.current = t;
  const [marks, setMarks] = useState<OrderMarks>(new Map());
  const [flash, setFlash] = useState(0);
  const [pop, setPop] = useState<number | null>(null);

  useEffect(() => {
    // A new runtime (restart, rejoin) starts with a clean feed.
    setMarks(new Map());
    setFlash(0);
    setPop(null);
    if (!runtime) return;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (ms: number, fn: () => void) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        fn();
      }, ms);
      timers.add(timer);
    };
    const names = new Map(runtime.start.players.map((p) => [p.slot, p.displayName]));
    const lastWarned = new Map<MessageKey, number>();
    // The combo before each batch comes from the events themselves, not the store: the snapshot that
    // carries the new combo may already have been applied when the events arrive.
    let combo = useMatchHud.getState().combo;
    // A snapshot can show a combo no event told us about (a missed message): follow a rise at once,
    // and a drop when no event explained it within a moment.
    const offStore = useMatchHud.subscribe((state, prev) => {
      if (state.combo === prev.combo) return;
      if (state.combo > combo) combo = state.combo;
      else if (state.combo < combo) {
        later(DROP_SYNC_MS, () => {
          combo = useMatchHud.getState().combo;
        });
      }
    });
    let popTimer: ReturnType<typeof setTimeout> | null = null;

    // The burn warning goes away with the danger: once a vessel was seen in the warning state
    // and none is any more, its toast is dismissed (the timer and the close button still work).
    let burnToast: number | null = null;
    let burnSeen = false;
    const off = runtime.subscribe({
      onApplied() {
        if (burnToast === null) return;
        if (burnWarningActive(runtime.view)) burnSeen = true;
        else if (burnSeen) {
          useToasts.getState().dismiss(burnToast);
          burnToast = null;
        }
      },
      onEvents(events) {
        const fx = hudEffectsForEvents(events, names, combo);
        combo = comboAfter(events, combo);
        const toasts = useToasts.getState();
        const now = Date.now();
        for (const toast of fx.toasts) {
          if (THROTTLED.has(toast.key)) {
            const last = lastWarned.get(toast.key);
            if (last !== undefined && now - last < WARNING_GAP_MS) continue;
            lastWarned.set(toast.key, now);
          }
          const id = toasts.push(toast.variant, translate.current(toast.key, toast.params));
          if (toast.key === "hud.burnWarning") {
            burnToast = id;
            burnSeen = burnWarningActive(runtime.view);
          }
        }
        if (fx.comboLost) toasts.push("info", translate.current("hud.comboLost"));
        if (fx.flash) setFlash((n) => n + 1);
        if (fx.cardStatus.length > 0) {
          const added: [number, OrderMark][] = fx.cardStatus.map((c) => [c.id, c.status]);
          setMarks((m) => new Map([...m, ...added]));
          later(MARK_MS, () =>
            setMarks((m) => {
              const next = new Map(m);
              for (const [id] of added) next.delete(id);
              return next;
            }),
          );
        }
        if (fx.comboPop !== null) {
          setPop(fx.comboPop);
          if (popTimer) clearTimeout(popTimer);
          popTimer = setTimeout(() => setPop(null), POP_MS);
          timers.add(popTimer);
        }
      },
    });
    return () => {
      off();
      offStore();
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    };
  }, [runtime]);

  return { marks, flash, pop };
}
