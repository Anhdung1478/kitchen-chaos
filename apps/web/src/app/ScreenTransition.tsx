import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { prefersReducedMotion, subscribeReducedMotion } from "../scene/reducedMotion";
import { cx } from "../ui/cx";
import styles from "./ScreenTransition.module.css";

function subscribe(onChange: () => void): () => void {
  return subscribeReducedMotion(onChange);
}

/**
 * Wraps the routed screen: a fade and 12 px rise when it appears (nothing under reduced motion),
 * and, when the route changes, focus moves to the new screen's `h1` so keyboard and screen-reader
 * users start at the top. The `h1` gets `tabindex="-1"`, so it is focusable by script only; the
 * global `:focus-visible` rule keeps mouse users free of a ring.
 */
export function ScreenTransition({
  routeKey,
  animate = true,
  children,
}: {
  routeKey: string;
  /** False for a screen that holds fixed layers (the match): the animation's transform would move them. */
  animate?: boolean;
  children: ReactNode;
}) {
  const reduced = useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
  const rootRef = useRef<HTMLDivElement>(null);
  // The route whose entry animation has finished. While it runs the root clips its overflow (the
  // 12 px rise would otherwise make the page 12 px taller than the window for 220 ms); afterwards
  // it clips nothing, so focus rings and sticky bars are never cut.
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const entering = animate && !reduced && settledKey !== routeKey;
  // Compared, not a "first run" flag, so StrictMode's second effect run does not move focus.
  const shownKey = useRef(routeKey);

  useEffect(() => {
    if (shownKey.current === routeKey) return;
    shownKey.current = routeKey;
    const heading = rootRef.current?.querySelector<HTMLElement>("h1");
    if (!heading) return;
    heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
  }, [routeKey]);

  return (
    <div className={cx(styles.clip, entering && styles.entering)}>
      <div
        key={routeKey}
        ref={rootRef}
        className={cx(styles.root, animate && !reduced && styles.enter)}
        onAnimationEnd={(e) => {
          if (e.target === e.currentTarget) setSettledKey(routeKey);
        }}
        data-testid="screen-transition"
      >
        {children}
      </div>
    </div>
  );
}
