import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "../i18n/useT";
import { useMatchHud } from "../state/matchHud";
import { useToasts, type ToastItem } from "../state/toasts";
import { cx } from "./cx";
import { hudLayoutFor, toastCapFor, TOAST_GAP } from "./hudLayout";
import { Icon } from "./icons";
import styles from "./Toast.module.css";
import { useViewport } from "./useViewport";

const DISMISS_MS = 4000;
const DISMISS_ERROR_MS = 6000;

function Toast({ item, compact }: { item: ToastItem; compact: boolean }) {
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
      <span className={styles.text} role={variant === "error" ? "alert" : "status"}>
        {item.text}
      </span>
      <button
        type="button"
        className={styles.close}
        aria-label={t("common.close")}
        title={t("common.close")}
        onClick={() => dismiss(id)}
      >
        <Icon name="cross" size={18} />
      </button>
    </div>
  );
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
  // A short window shows the newest toast(s) only, tighter, so the stack stays above the kitchen's
  // back row and the countdown word (toastCapFor); the older ones come back as these are dismissed.
  const compact = inMatch && hudLayoutFor(viewport).compact;
  const shown = inMatch ? items.slice(-Math.min(items.length, toastCapFor(viewport))) : items;
  return createPortal(
    <div
      className={styles.host}
      // In a match the toasts sit below the HUD band (order cards and the score cluster), whose
      // height is the shared one from hudLayout.
      style={inMatch ? { top: hudLayoutFor(viewport).band + TOAST_GAP } : undefined}
    >
      {shown.map((item) => (
        <Toast key={item.id} item={item} compact={compact} />
      ))}
    </div>,
    container,
  );
}
