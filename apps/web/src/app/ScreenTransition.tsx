import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { prefersReducedMotion, subscribeReducedMotion } from "../scene/reducedMotion";
import { cx } from "../ui/cx";
import { useHandover } from "./handover";
import styles from "./ScreenTransition.module.css";

/** The plates after this one come in together with it. */
const LAST_STEP = 3;

function subscribe(onChange: () => void): () => void {
  return subscribeReducedMotion(onChange);
}

/**
 * Wraps the routed screen. The first one fades in with its plates rising one after the other; from
 * then on each cross-fades to the next (handover.ts; nothing moves under reduced motion). When the
 * route changes, focus moves to the new screen's `h1` so keyboard and screen-reader users start at
 * the top. The `h1` gets `tabindex="-1"`, so it is
 * focusable by script only; the global `:focus-visible` rule keeps mouse users free of a ring.
 */
export function ScreenTransition({
  routeKey,
  frame = routeKey,
  animate = true,
  children,
}: {
  routeKey: string;
  /** The same for routes that share a screen and change a part of it (the sign-in screens). */
  frame?: string;
  /** False for a screen that comes in by itself (the match). */
  animate?: boolean;
  children: ReactNode;
}) {
  const reduced = useSyncExternalStore(subscribe, prefersReducedMotion, () => false);
  const rootRef = useRef<HTMLDivElement>(null);
  // Compared, not a "first run" flag, so StrictMode's second effect run does not move focus.
  const shownKey = useRef(routeKey);
  const [firstFrame, setFirstFrame] = useState<string | null>(frame);
  if (firstFrame !== null && firstFrame !== frame) setFirstFrame(null);
  useHandover(rootRef, "page");

  // A plate that comes later (its data was loading) has no number: it rises at once.
  useLayoutEffect(() => {
    const plates = rootRef.current?.querySelectorAll<HTMLElement>("[data-plate]") ?? [];
    plates.forEach((plate, i) =>
      plate.style.setProperty("--enter-step", String(Math.min(i, LAST_STEP))),
    );
  }, [frame]);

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
      ref={rootRef}
      className={cx(styles.root, animate && !reduced && firstFrame !== null && styles.enter)}
      data-testid="screen-transition"
    >
      <Fragment key={frame}>{children}</Fragment>
    </div>
  );
}
