// The operating system's reduced-motion preference. The game has no setting of its own for it.
const QUERY = "(prefers-reduced-motion: reduce)";

function query(): MediaQueryList | null {
  try {
    return typeof window.matchMedia === "function" ? window.matchMedia(QUERY) : null;
  } catch {
    return null;
  }
}

/** Whether the operating system asks for reduced motion right now. */
export function prefersReducedMotion(): boolean {
  return query()?.matches ?? false;
}

/** Calls `listener` whenever the preference changes; returns the unsubscribe function. */
export function subscribeReducedMotion(listener: (on: boolean) => void): () => void {
  const mql = query();
  if (mql === null) return () => undefined;
  const onChange = (e: { matches: boolean }): void => listener(e.matches);
  if (typeof mql.addEventListener === "function") {
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }
  // Older browsers: the deprecated MediaQueryList listener methods.
  mql.addListener(onChange);
  return () => mql.removeListener(onChange);
}
