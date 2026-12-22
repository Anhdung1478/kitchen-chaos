import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useT } from "../i18n/useT";
import { useMatchHud } from "../state/matchHud";
import { useToasts, type ToastItem } from "../state/toasts";
import { cx } from "./cx";
import { hudLayoutFor, toastInBand, toastCapFor, toastDock } from "./hudLayout";
import { Icon } from "./icons";
import styles from "./Toast.module.css";
import { useViewport } from "./useViewport";

const DISMISS_MS = 4000;
const DISMISS_ERROR_MS = 6000;

const MARKS = { info: "info", success: "check", warning: "alert", error: "cross" } as const;

function Toast({ item, compact, hidden }: { item: ToastItem; compact: boolean; hidden: boolean }) {
  const t = useT();
  const dismiss = useToasts((s) => s.dismiss);
  const { id, variant } = item;
  const remaining = useRef(variant === "error" ? DISMISS_ERROR_MS : DISMISS_MS);
  const startedAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hovered = useRef(false);
  const focused = useRef(false);

  const stop = () => {
    if (timer.current === null) return;
    clearTimeout(timer.current);
    timer.current = null;
    remaining.current -= Date.now() - startedAt.current;
  };
  const start = () => {
    if (timer.current !== null) return;
    startedAt.current = Date.now();
    timer.current = setTimeout(() => dismiss(id), Math.max(0, remaining.current));
  };
  const update = () => (hovered.current || focused.current ? stop() : start());

  // Starts the countdown on mount; clears it on unmount, manual dismiss or being dropped from the queue.
  useEffect(() => {
    start();
    return () => {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [id, dismiss]);

  return (
    <div
      className={cx(styles.toast, styles[variant], compact && styles.compact)}
      data-testid="toast"
      data-variant={variant}
      hidden={hidden}
      onMouseEnter={() => {
        hovered.current = true;
        update();
      }}
      onMouseLeave={() => {
        hovered.current = false;
        update();
      }}
      onFocus={() => {
        focused.current = true;
        update();
      }}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        focused.current = false;
        update();
      }}
    >
      <span className={styles.mark}>
        <Icon name={MARKS[variant]} size={18} />
      </span>
      <span className={styles.text} title={compact ? item.text : undefined}>
        {item.text}
      </span>
      <button
        type="button"
        className={styles.close}
        aria-label={t("common.close")}
        title={t("common.close")}
        onClick={() => dismiss(id)}
      >
        <Icon name="cross" size={14} />
      </button>
    </div>
  );
}

/**
 * The one place toasts are announced: each toast's full text enters a visually hidden live region
 * when it is pushed (polite for info, success and warning, assertive for errors) and leaves it when
 * the toast does. The visible toast elements carry no live role, so showing, hiding or showing
 * them again (a short window shows one at a time) announces nothing.
 */
function Announcer({ items }: { items: readonly ToastItem[] }) {
  return (
    <div className="kc-visually-hidden" data-testid="toast-announcer">
      <div role="status" aria-live="polite" aria-atomic="false">
        {items
          .filter((i) => i.variant !== "error")
          .map((i) => (
            <p key={i.id}>{i.text}</p>
          ))}
      </div>
      <div role="alert" aria-live="assertive" aria-atomic="false">
        {items
          .filter((i) => i.variant === "error")
          .map((i) => (
            <p key={i.id}>{i.text}</p>
          ))}
      </div>
    </div>
  );
}

/** The toasts a window with room for `cap` of them shows: errors first, then the newest. */
function visibleIds(items: readonly ToastItem[], cap: number): Set<number> | null {
  if (items.length <= cap) return null;
  const ranked = [...items]
    .reverse()
    .sort((a, b) => Number(b.variant === "error") - Number(a.variant === "error"));
  return new Set(ranked.slice(0, cap).map((i) => i.id));
}

/**
 * Renders the toast queue at the top centre; mount it once. It portals into its own body-level
 * container (marked `data-kc-live`) so an open Modal never makes it inert.
 */
export function ToastHost() {
  const items = useToasts((s) => s.items);
  const inMatch = useMatchHud((s) => s.phase === "countdown" || s.phase === "playing");
  const viewport = useViewport();
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const [cardsRight, setCardsRight] = useState<number | null>(null);
  const watching = inMatch && items.length > 0 && hudLayoutFor(viewport).compact;
  // The controls hint comes and goes by itself (it fades after 20 s): look at it while a toast shows.
  useEffect(() => {
    if (!watching) {
      setCardsRight(null);
      return;
    }
    const look = () => {
      const hint = document.querySelector('[data-testid="hud-controls"]');
      let right: number | null = null;
      if (hint) {
        right = 0;
        const queue = document.querySelector('[data-testid="hud-orders"]');
        for (const card of Array.from(queue?.children ?? []))
          right = Math.max(right, Math.ceil(card.getBoundingClientRect().right));
      }
      setCardsRight((old) => (old === right ? old : right));
    };
    look();
    const timer = setInterval(look, 200);
    return () => clearInterval(timer);
  }, [watching]);
  useEffect(() => {
    const el = document.createElement("div");
    el.setAttribute("data-kc-live", "");
    el.setAttribute("data-testid", "toast-host");
    document.body.appendChild(el);
    setContainer(el);
    return () => {
      el.remove();
      setContainer(null);
    };
  }, []);
  if (!container) return null;
  // A short window shows one toast (toastCapFor): the newest error while one is active, else the
  // newest toast. The others stay mounted but hidden, so each one's timer still runs from its push
  // and a toast that comes back is the same element (no second announcement).
  const compact = inMatch && hudLayoutFor(viewport).compact;
  const visible = inMatch ? visibleIds(items, toastCapFor(viewport)) : null;
  const dock = toastDock(viewport);
  const dockStyle: CSSProperties =
    dock.edge === "bottom" ? { top: "auto", bottom: dock.offset } : { top: dock.offset };
  const band = compact && cardsRight !== null ? toastInBand(viewport, cardsRight) : null;
  if (band !== null) {
    Object.assign(dockStyle, {
      top: band.top,
      bottom: "auto",
      left: band.left,
      right: band.right,
      width: "auto",
      marginInline: 0,
    });
  }
  return createPortal(
    <div
      className={styles.host}
      // In a match the toasts sit below the HUD band (order cards and the score cluster), or on
      // the bottom edge in a compact window: hudLayout says where.
      style={inMatch ? dockStyle : undefined}
    >
      <Announcer items={items} />
      {items.map((item) => (
        <Toast
          key={item.id}
          item={item}
          compact={compact}
          hidden={visible !== null && !visible.has(item.id)}
        />
      ))}
    </div>,
    container,
  );
}
