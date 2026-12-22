import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { prefersReducedMotion, subscribeReducedMotion } from "../scene/reducedMotion";
import { cx } from "../ui/cx";
import styles from "./ScreenTransition.module.css";

/** The plates after this one come in together with it. */
const LAST_STEP = 3;

function subscribe(onChange: () => void): () => void {
  return subscribeReducedMotion(onChange);
}

/**
 * Wraps the routed screen: it fades in with its plates rising one after the other (nothing moves
 * under reduced motion), and, when the route changes, focus moves to the new screen's `h1` so
 * keyboard and screen-reader users start at the top. The `h1` gets `tabindex="-1"`, so it is
 * focusable by script only; the global `:focus-visible` rule keeps mouse users free of a ring.
 */
export function ScreenTransition({
  routeKey,
  animate = true,
  children,
}: {
  routeKey: string;
  /** False for a screen that comes in by itself (the match). */
  animate?: boolean;
  children: ReactNode;
}) {
  const reduced = useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
  const rootRef = useRef<HTMLDivElement>(null);
  // Compared, not a "first run" flag, so StrictMode's second effect run does not move focus.
  const shownKey = useRef(routeKey);

  // A plate that comes later (its data was loading) has no number: it rises at once.
  useLayoutEffect(() => {
    const plates = rootRef.current?.querySelectorAll<HTMLElement>("[data-plate]") ?? [];
    plates.forEach((plate, i) =>
      plate.style.setProperty("--enter-step", String(Math.min(i, LAST_STEP))),
    );
  }, [routeKey]);

  useEffect(() => {
    if (shownKey.current === routeKey) return;
    shownKey.current = routeKey;
    const heading = rootRef.current?.querySelector<HTMLElement>("h1");
    if (!heading) return;
    heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
  }, [routeKey]);

  return (
    <div
      key={routeKey}
      ref={rootRef}
      className={cx(styles.root, animate && !reduced && styles.enter)}
      data-testid="screen-transition"
    >
      {children}
    </div>
  );
}
