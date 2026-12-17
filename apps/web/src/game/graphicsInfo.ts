// The graphics settings the live game canvas was made with, for the debug hook. No `three` import,
// so the debug hook can read it without pulling the renderer into the main bundle.
import type { GraphicsQuality } from "../net/protocol";

export interface ActiveGraphics {
  quality: GraphicsQuality;
  antialias: boolean;
  shadows: boolean;
  maxPixelRatio: number;
}

let active: ActiveGraphics | null = null;

/** Set by the game canvas while it is mounted; null when there is none. */
export function setActiveGraphics(next: ActiveGraphics | null): void {
  active = next;
}

export function activeGraphics(): ActiveGraphics | null {
  return active;
}
