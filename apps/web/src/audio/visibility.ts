import type { AudioEngine } from "./types";

/** The part of `document` this needs. */
export interface VisibilityTarget {
  readonly visibilityState: string;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

type VisibilityEngine = Pick<AudioEngine, "state" | "suspend" | "resume">;

const attached = new WeakMap<VisibilityTarget, WeakMap<VisibilityEngine, () => void>>();

function ignore(): void {
  // A closed or disposed context may reject; there is nothing to do about it.
}

function safely(call: () => Promise<void>): void {
  try {
    call().catch(ignore);
  } catch {
    ignore();
  }
}

/**
 * Suspends the audio while the page is hidden and resumes it when visible again, but only if the audio
 * was running when it was hidden (a locked or already suspended engine is left alone). Attaching the
 * same target and engine twice returns the same detach function and adds one listener.
 * Returns a function that removes the listener.
 */
export function attachVisibilityHandling(
  target: VisibilityTarget,
  engine: VisibilityEngine,
): () => void {
  const byEngine = attached.get(target) ?? new WeakMap<VisibilityEngine, () => void>();
  attached.set(target, byEngine);
  const existing = byEngine.get(engine);
  if (existing) return existing;

  let pausedByUs = false;
  const handler = (): void => {
    if (target.visibilityState === "hidden") {
      if (engine.state !== "running") return;
      pausedByUs = true;
      safely(() => engine.suspend());
    } else if (pausedByUs) {
      pausedByUs = false;
      safely(() => engine.resume());
    }
  };
  target.addEventListener("visibilitychange", handler);
  const detach = (): void => {
    target.removeEventListener("visibilitychange", handler);
    byEngine.delete(engine);
  };
  byEngine.set(engine, detach);
  return detach;
}
