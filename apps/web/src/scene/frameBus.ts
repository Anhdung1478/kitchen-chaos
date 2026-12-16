// Per-frame fan-out outside React: RuntimeDriver publishes the runtime's frame once per animation
// frame; scene layers read it from their own useFrame (or subscribe). Nothing here touches React
// state. The frame is the runtime's reused object: read it during the frame, do not keep it.
import type { RenderFrame } from "../game/runtime";

const subscribers = new Set<(f: RenderFrame) => void>();
let latest: RenderFrame | null = null;

export function publishFrame(f: RenderFrame): void {
  latest = f;
  for (const cb of subscribers) cb(f);
}

export function subscribeFrame(cb: (f: RenderFrame) => void): () => void {
  subscribers.add(cb);
  return () => {
    subscribers.delete(cb);
  };
}

/** The last published frame, or null before the first one. */
export function latestFrame(): RenderFrame | null {
  return latest;
}
