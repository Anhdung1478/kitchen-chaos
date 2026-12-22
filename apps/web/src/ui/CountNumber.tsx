import { useLayoutEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "../scene/reducedMotion";
import { cx } from "./cx";
import { playMotion } from "./motion";

const FLASH_MS = 400;

/** How long a change of this size is counted: 150 ms, and up to 450 more for a large one. */
export function countMs(change: number): number {
  return 150 + Math.min(450, Math.abs(change) * 0.75);
}

/** An ease-out count between two whole numbers that reaches `to` exactly at `durationMs`. */
export function countValue(
  from: number,
  to: number,
  elapsedMs: number,
  durationMs: number,
): number {
  if (elapsedMs >= durationMs) return to;
  if (elapsedMs <= 0) return from;
  const left = 1 - elapsedMs / durationMs;
  return from + Math.trunc((to - from) * (1 - left * left));
}

/**
 * A number that counts to each new value and flashes gold when a rise lands. It is for the eye only
 * (hidden from screen readers): the caller says the real value beside it, once. The digits are
 * written straight into the element, so counting renders nothing.
 */
export function CountNumber({
  value,
  from,
  delay = 0,
  still = false,
  className,
  "data-testid": testId,
}: {
  value: number;
  /** Where the first count starts; without it the number starts at its value. */
  from?: number;
  /** Milliseconds before the first count starts. */
  delay?: number;
  /** Shows the value at once: a count that is running ends. */
  still?: boolean;
  className?: string;
  "data-testid"?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [first] = useState(() =>
    from === undefined || still || prefersReducedMotion() ? value : from,
  );
  const shown = useRef(first);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const write = (n: number) => {
      if (shown.current === n) return;
      shown.current = n;
      el.textContent = String(n);
    };
    const start = shown.current;
    if (still || start === value || prefersReducedMotion()) {
      write(value);
      return undefined;
    }
    const ms = countMs(value - start);
    const startAt = performance.now() + delay;
    const step = () => {
      const elapsed = performance.now() - startAt;
      write(countValue(start, value, elapsed, ms));
      if (elapsed < ms) frame = requestAnimationFrame(step);
      else if (value > start)
        playMotion(el, [{ color: "var(--kc-gold-200)", offset: 0 }], {
          duration: FLASH_MS,
          easing: "linear",
        });
    };
    let frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, still, delay]);

  return (
    <span
      ref={ref}
      className={cx("kc-count", className)}
      // As wide as the value it will show, so that nothing beside it moves while it counts.
      style={{ minWidth: `${String(value).length}ch` }}
      aria-hidden="true"
      data-testid={testId}
    >
      {first}
    </span>
  );
}
