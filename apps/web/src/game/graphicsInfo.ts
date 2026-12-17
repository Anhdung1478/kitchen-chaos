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

const blockouts = new Map<string, number>();

/**
 * A scene layer reports how many placeholder (blockout) models it holds right now; a layer that goes
 * away reports 0. For the debug hook's `scene.blockout`.
 */
export function reportBlockouts(source: string, count: number): void {
  if (count > 0) blockouts.set(source, count);
  else blockouts.delete(source);
}

/** Placeholder models currently in the scene, over all reporting layers. */
export function blockoutCount(): number {
  let total = 0;
  for (const n of blockouts.values()) total += n;
  return total;
}

let warmedUp = false;
let reducedMotion = false;

/** The shader warm-up of the live match scene: true once its programs were precompiled. */
export function reportWarmup(done: boolean): void {
  warmedUp = done;
}

/** Whether the match scene runs with reduced motion; null when there is no canvas. */
export function reportReducedMotion(on: boolean | null): void {
  reducedMotion = on === true;
}

export function warmupDone(): boolean {
  return warmedUp;
}

export function reducedMotionOn(): boolean {
  return reducedMotion;
}

let failedPrograms = 0;

/** Shader programs of the live match scene whose link failed (0 without a canvas). */
export function reportFailedPrograms(count: number): void {
  failedPrograms = count;
}

export function failedProgramCount(): number {
  return failedPrograms;
}

let programCounter: (() => number) | null = null;

/** The live canvas registers how to count its compiled shader programs; null when it goes away. */
export function setProgramCounter(counter: (() => number) | null): void {
  programCounter = counter;
}

/** Compiled shader programs of the live canvas, read when asked (0 without a canvas). */
export function programCount(): number {
  return programCounter?.() ?? 0;
}
