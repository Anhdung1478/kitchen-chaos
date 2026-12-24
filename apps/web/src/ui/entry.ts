import { useEffect, useState } from "react";

/** How many of a thing are on the page: two while one screen takes over from another. */
const shown = new Map<string, number>();

/**
 * Whether a thing that several screens share comes in with its entry motion: not when the screen
 * before had it too, for then it is already there.
 */
export function useEntry(name: string): boolean {
  const [enters] = useState(() => (shown.get(name) ?? 0) === 0);
  useEffect(() => {
    shown.set(name, (shown.get(name) ?? 0) + 1);
    return () => void shown.set(name, (shown.get(name) ?? 1) - 1);
  }, [name]);
  return enters;
}
