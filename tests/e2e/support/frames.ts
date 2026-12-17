import type { Page } from "@playwright/test";

/**
 * The slowest frame rate the key-driven chefs are run at. The client runs one frame's worth of
 * 60 Hz input steps per animation frame, all with the key state of that moment, and caps a frame
 * at MAX_STEPS_PER_FRAME (15 steps, 250 ms; apps/web runtime.ts): beyond that it drops steps, so
 * held keys no longer map to walking time at all. 200 ms keeps a margin below that cap, and the
 * walk's tap phase (kitchen.ts) still converges there.
 */
export const FRAME_LIMIT_MS = 200;

/** The page's mean animation-frame interval over `ms` milliseconds. */
export async function meanFrameMs(page: Page, ms = 1_000): Promise<number> {
  return page.evaluate(
    (span) =>
      new Promise<number>((resolve) => {
        const g = globalThis as unknown as { requestAnimationFrame(cb: () => void): number };
        const t0 = performance.now();
        let frames = 0;
        const tick = (): void => {
          frames += 1;
          const elapsed = performance.now() - t0;
          if (elapsed < span) g.requestAnimationFrame(tick);
          else resolve(elapsed / frames);
        };
        g.requestAnimationFrame(tick);
      }),
    ms,
  );
}

/** Throws a clear error when `frameMs` is over the limit the helpers can work at. */
export function assertFrameRate(frameMs: number, who: string): void {
  if (frameMs > FRAME_LIMIT_MS) {
    throw new Error(
      `machine too slow for key-driven walking: ${frameMs.toFixed(0)} ms per frame ` +
        `(limit ${FRAME_LIMIT_MS}) — ${who}`,
    );
  }
}
