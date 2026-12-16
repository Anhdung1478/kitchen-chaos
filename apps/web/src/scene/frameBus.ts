// Per-frame fan-out outside React: RuntimeDriver publishes the runtime's frame once per animation
// frame; scene layers read it from their own useFrame (or subscribe). Nothing here touches React
// state. The frame is the runtime's reused object: read it during the frame, do not keep it.
import type { RenderFrame } from "../game/runtime";

const subscribers = new Set<(f: RenderFrame) => void>();
/** Subscribers already reported as throwing (each is logged once, then stays subscribed). */
const reported = new WeakSet<(f: RenderFrame) => void>();
let latest: RenderFrame | null = null;

/**
 * Stores `f` as the latest frame and hands it to every subscriber. A subscriber that throws is
 * logged once and never stops the others or the frame loop.
 */
export function publishFrame(f: RenderFrame): void {
  latest = f;
  for (const cb of subscribers) {
    try {
      cb(f);
    } catch (error) {
      if (!reported.has(cb)) {
        reported.add(cb);
        console.error("[kc] a frame subscriber threw", error);
      }
    }
  }
}

export function subscribeFrame(cb: (f: RenderFrame) => void): () => void {
  subscribers.add(cb);
  return () => {
    subscribers.delete(cb);
  };
}

/** The last published frame, or null before the first one and after clearFrame. */
export function latestFrame(): RenderFrame | null {
  return latest;
}

/** Forgets the latest frame (RuntimeDriver calls it on unmount: the runtime it came from is gone). */
export function clearFrame(): void {
  latest = null;
}
