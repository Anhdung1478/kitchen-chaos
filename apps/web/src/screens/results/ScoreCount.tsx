import { useLayoutEffect, useRef } from "react";
import type { MatchResult } from "../../net/protocol";
import { playMotion } from "../../ui/motion";
import { MOTION_MS } from "../../ui/theme";
import { tallyMs, tallyValue } from "./tally";

const FLASH_MS = 400;

/**
 * The score counting up, past the points of each star as that star lands. For the eye only: the
 * real value is said beside it, once. The digits are written straight into the element.
 */
export function ScoreCount({
  result,
  delay,
  still,
}: {
  result: MatchResult;
  /** Milliseconds before the count starts. */
  delay: number;
  /** Shows the score at once: a count that is running ends. */
  still: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const { score, stars } = result;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (still) {
      el.textContent = String(score);
      return undefined;
    }
    const startAt = performance.now() + delay;
    const step = () => {
      const elapsed = performance.now() - startAt;
      el.textContent = String(tallyValue(result, elapsed, MOTION_MS.story));
      if (elapsed < tallyMs(stars, MOTION_MS.story)) frame = requestAnimationFrame(step);
      else if (score > 0)
        playMotion(el, [{ color: "var(--kc-gold-200)", offset: 0 }], {
          duration: FLASH_MS,
          easing: "linear",
        });
    };
    let frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [result, score, stars, still, delay]);

  return (
    <span
      ref={ref}
      className="kc-count"
      // As wide as the score, so that nothing beside it moves while it counts.
      style={{ minWidth: `${String(score).length}ch` }}
      aria-hidden="true"
      data-testid="results-score-anim"
    >
      {still ? score : 0}
    </span>
  );
}
