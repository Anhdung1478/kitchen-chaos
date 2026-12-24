import { useEffect, useState } from "react";

/** The things on the page that came in with a motion: how many there are, and since when. */
const shown = new Map<string, { count: number; since: number }>();

/**
 * How long ago a thing that several screens share came in, in ms, as the delay of its entry motion: 0
 * where it comes in now, less where the screen before had it too. So the motion runs through a change
 * of screens and is not played again.
 */
export function useEntry(name: string): number {
  const [{ since, delay }] = useState(() => {
    const now = performance.now();
    const before = shown.get(name);
    const start = before !== undefined && before.count > 0 ? before.since : now;
    return { since: start, delay: start - now };
  });
  useEffect(() => {
    // One that takes over comes after the last one has gone, in the same commit: it keeps the start.
    shown.set(name, { count: (shown.get(name)?.count ?? 0) + 1, since });
    return () => void shown.set(name, { count: (shown.get(name)?.count ?? 1) - 1, since });
  }, [name, since]);
  return delay;
}
