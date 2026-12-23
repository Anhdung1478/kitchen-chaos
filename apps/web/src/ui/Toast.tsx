import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type Ref } from "react";
import { createPortal } from "react-dom";
import { useT } from "../i18n/useT";
import { useMatchHud } from "../state/matchHud";
import { matchRuns, TOAST_RANK, useToasts, type ToastItem } from "../state/toasts";
import { cx } from "./cx";
import { hudLayoutFor, toastInBand, toastDock } from "./hudLayout";
import { Icon } from "./icons";
import { fadeAway, Glide, motionOn } from "./motion";
import { MOTION_MS } from "./theme";
import styles from "./Toast.module.css";
import { useViewport } from "./useViewport";

const DISMISS_MS = 4000;
const DISMISS_ERROR_MS = 6000;
/** A notice that is still waiting for its turn this long after its push is old news: it is dropped. */
const STALE_MS = 8000;

const MARKS = { info: "info", success: "check", warning: "alert", error: "cross" } as const;

function Toast({
  item,
  compact,
  hidden,
  ref,
}: {
  item: ToastItem;
  compact: boolean;
  hidden: boolean;
  ref: Ref<HTMLDivElement>;
}) {
  const t = useT();
  const dismiss = useToasts((s) => s.dismiss);
  const { id, variant } = item;
  const remaining = useRef(variant === "error" ? DISMISS_ERROR_MS : DISMISS_MS);
  const startedAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hovered = useRef(false);
  const focused = useRef(false);
  const pushedAt = useRef(0);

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
  const update = () => (hidden || hovered.current || focused.current ? stop() : start());

  // The countdown runs only while the toast is seen. Also cleared on unmount, manual dismiss or being
  // dropped from the queue.
  useEffect(() => {
    pushedAt.current ||= Date.now();
    if (hidden) {
      // What is hidden is neither pointed at nor focused, and may leave without saying so.
      hovered.current = false;
      focused.current = false;
      if (TOAST_RANK[variant] > 0) return undefined;
      const stale = setTimeout(
        () => dismiss(id),
        Math.max(0, pushedAt.current + STALE_MS - Date.now()),
      );
      return () => clearTimeout(stale);
    }
    start();
    return stop;
  }, [id, variant, hidden, dismiss]);

  return (
    <div
      ref={ref}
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

/** Where a toast stood in the window, and its slide. */
interface Place {
  el: HTMLDivElement;
  glide: Glide;
  top: number;
  left: number;
  width: number;
}

/**
 * When a toast leaves, a picture of it fades out where it stood; then those that stay slide to their
 * new places, and a new one waits until its place is free.
 */
function useToastMotion(
  items: readonly ToastItem[],
  into: HTMLElement | null,
  left: number | null,
) {
  const elements = useRef(new Map<number, HTMLDivElement>());
  const places = useRef(new Map<number, Place>());
  useLayoutEffect(() => {
    if (!into || !motionOn()) return;
    const old = places.current;
    const next = new Map<number, Place>();
    for (const { id } of items) {
      const el = elements.current.get(id);
      const host = el?.offsetParent;
      if (!el || !host) continue;
      const box = host.getBoundingClientRect();
      next.set(id, {
        el,
        glide: old.get(id)?.glide ?? new Glide("Y"),
        top: box.top + el.offsetTop,
        left: box.left + el.offsetLeft,
        // Not rounded, or the picture of it may break its line.
        width: el.getBoundingClientRect().width,
      });
    }
    places.current = next;
    const live = new Set(items.map((i) => i.id));
    let left = false;
    for (const [id, place] of old) {
      if (live.has(id)) continue;
      left = true;
      fadeAway(place.el, into, {
        style: {
          position: "fixed",
          top: `${place.top}px`,
          left: `${place.left}px`,
          width: `${place.width}px`,
          zIndex: "var(--kc-z-toast)",
        },
      });
    }
    let wait = 0;
    for (const [id, place] of next) {
      const before = old.get(id);
      if (before && before.top !== place.top)
        place.glide.move(place.el, before.top - place.top, { delay: left ? MOTION_MS.fast : 0 });
      if (!before && wait > 0) place.el.style.animationDelay = `${Math.round(wait)}ms`;
      wait = Math.max(wait, place.glide.msLeft() - MOTION_MS.base / 3);
    }
  }, [items, into, left]);
  return (id: number) => (el: HTMLDivElement | null) => {
    if (el) elements.current.set(id, el);
    else elements.current.delete(id);
  };
}

/** The one toast a match shows: of the most important kind there is, the newest. */
function matchToast(items: readonly ToastItem[]): number | undefined {
  let best: ToastItem | undefined;
  for (const item of items)
    if (best === undefined || TOAST_RANK[item.variant] >= TOAST_RANK[best.variant]) best = item;
  return best?.id;
}

/**
 * Renders the toast queue at the top centre, or in a match under the clock; mount it once. It portals
 * into its own body-level container (marked `data-kc-live`) so an open Modal never makes it inert.
 */
export function ToastHost() {
  const items = useToasts((s) => s.items);
  const inMatch = useMatchHud(matchRuns);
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
  // The lobby's top bar has its copy button where a toast would start: the toasts begin beside it.
  const [clearOf, setClearOf] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (items.length === 0) return;
    const copy = inMatch ? null : document.querySelector('[data-testid="lobby-copy"]');
    setClearOf(copy ? Math.ceil(copy.getBoundingClientRect().right) : null);
  }, [items, inMatch, viewport]);
  const refOf = useToastMotion(items, container, clearOf);
  const visible = inMatch ? matchToast(items) : undefined;
  // News of the kitchen that still waits when the match ends has nobody to tell; an error has.
  const [waiting, setWaiting] = useState<readonly number[]>([]);
  const waits = inMatch
    ? items.filter((i) => i.id !== visible && i.variant !== "error").map((i) => i.id)
    : [];
  if (inMatch && waits.join() !== waiting.join()) setWaiting(waits);
  useLayoutEffect(() => {
    if (inMatch || waiting.length === 0) return;
    for (const id of waiting) useToasts.getState().dismiss(id);
    setWaiting([]);
  }, [inMatch, waiting]);
  if (!container) return null;
  // A match shows one toast at a time (matchToast): two would stack up over the kitchen. The others
  // wait for their turn, mounted but hidden, so a toast that comes is the same element (no second
  // announcement).
  const compact = inMatch && hudLayoutFor(viewport).compact;
  const dock = toastDock(viewport);
  const dockStyle: CSSProperties =
    dock.edge === "bottom"
      ? { top: "auto", bottom: dock.offset }
      : {
          top: dock.offset,
          left: "auto",
          right: hudLayoutFor(viewport).side,
          marginInline: 0,
          alignItems: "flex-end",
        };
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
      className={cx(styles.host, !inMatch && clearOf !== null && styles.beside)}
      // In a match the toast hangs under the score cluster, or on the bottom edge in a compact
      // window: hudLayout says where.
      style={
        inMatch
          ? dockStyle
          : clearOf !== null
            ? ({ "--toast-clear-of": `${clearOf}px` } as CSSProperties)
            : undefined
      }
    >
      <Announcer items={items} />
      {items.map((item) => (
        <Toast
          key={item.id}
          ref={refOf(item.id)}
          item={item}
          compact={compact}
          hidden={inMatch ? visible !== item.id : waiting.includes(item.id)}
        />
      ))}
    </div>,
    container,
  );
}
