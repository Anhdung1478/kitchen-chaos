import { useEffect, useState } from "react";

/**
 * Whole seconds left of a countdown of `seconds`, started on mount and again by `restart()`;
 * `finish()` ends it at once.
 * Measured against the clock, so a throttled background tab does not stretch it.
 */
export function useCountdown(seconds: number): { left: number; restart(): void; finish(): void } {
  const [deadline, setDeadline] = useState(() => Date.now() + seconds * 1000);
  const [left, setLeft] = useState(seconds);

  useEffect(() => {
    const timer = setInterval(() => {
      const next = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setLeft(next);
      if (next === 0) clearInterval(timer);
    }, 500);
    return () => clearInterval(timer);
  }, [deadline]);

  return {
    left,
    finish: () => {
      setDeadline(Date.now());
      setLeft(0);
    },
    restart: () => {
      setDeadline(Date.now() + seconds * 1000);
      setLeft(seconds);
    },
  };
}
