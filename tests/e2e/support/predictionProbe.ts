import type { Page } from "@playwright/test";

// Measures the size of the local chef's prediction errors, for the input jitter buffer decision.
// `__kcDebug.stats()` only counts corrections, so the probe reaches the live runtime through the
// same module instance the app uses (Vite dev serves /src/game/matchController.ts once) and wraps
// that runtime's `predictor.reconcile` to record the `error` (tiles) it returns: the distance
// between the server's state replayed with the unacknowledged inputs and the prediction. It also
// records every non-repeat keydown/keyup. Nothing in the game changes: the wrapper returns what
// reconcile returned. Test-only instrumentation; apps/web is not edited.

const INSTALL = `(async () => {
  const m = await import("/src/game/matchController.ts");
  const rt = m.useRuntimeHolder.getState().runtime;
  const p = rt === null ? null : rt.predictor;
  if (p === null) return false;
  const probe = { reconciles: [], keys: [], gaps: [], base: {}, maxMoved: {} };
  globalThis.__e2eProbe = probe;
  const reconcile = p.reconcile;
  p.reconcile = function (...args) {
    const r = reconcile.apply(this, args);
    probe.reconciles.push([performance.now(), r.kind, r.error]);
    return r;
  };
  addEventListener("keydown", (e) => { if (!e.repeat) probe.keys.push(performance.now()); }, true);
  addEventListener("keyup", () => probe.keys.push(performance.now()), true);
  // Every frame: predicted position minus the server's position of the same chef in the latest
  // snapshot (mostly the prediction's lead over the server, not an error).
  const frame = () => {
    if (m.useRuntimeHolder.getState().runtime !== rt) return;
    // How far each chef has got from where this page first saw it (server-confirmed positions).
    const seen = globalThis.__kcDebug.match();
    for (const c of seen === null ? [] : seen.players) {
      const b = (probe.base[c.slot] ??= { x: c.x, y: c.y });
      probe.maxMoved[c.slot] = Math.max(probe.maxMoved[c.slot] ?? 0, Math.hypot(c.x - b.x, c.y - b.y));
    }
    const server = rt.view.players.get(rt.mySlot);
    if (server !== undefined) {
      probe.gaps.push([performance.now(), Math.hypot(p.current.x - server.x, p.current.y - server.y)]);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return true;
})()`;

/** Installs the probe on the page's current match runtime; throws if there is none. */
export async function installPredictionProbe(page: Page): Promise<void> {
  const ok = await page.evaluate<boolean>(INSTALL);
  if (!ok) throw new Error("prediction probe: no match runtime with a predictor on this page");
}

/**
 * The farthest each chef (by slot) has been, in this page's `__kcDebug.match()` view, from where
 * the page first saw it after the probe was installed; sampled every animation frame.
 */
export function readMaxMoved(page: Page): Promise<Record<string, number>> {
  return page.evaluate<Record<string, number>>("globalThis.__e2eProbe.maxMoved");
}

/** The page's clock, to mark the measured window. */
export function pageNow(page: Page): Promise<number> {
  return page.evaluate<number>("performance.now()");
}

interface ProbeData {
  reconciles: [number, string, number][];
  keys: number[];
  gaps: [number, number][];
}

/** Tiles: RECONCILE_EPS in apps/web/src/game/prediction.ts (that module needs the web's types). */
const RECONCILE_EPS = 0.05;

/** A reconcile within this long after a key press or release counts as "after an input change". */
export const TRANSITION_MS = 250;

export interface ErrorSummary {
  n: number;
  median: number;
  p95: number;
  max: number;
  /** How many errors were above RECONCILE_EPS (each one is a "smoothed" or "snapped"). */
  overEps: number;
}

function summarize(values: number[]): ErrorSummary {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  const round = (v: number) => Math.round(v * 10_000) / 10_000;
  return {
    n: sorted.length,
    median: round(at(0.5)),
    p95: round(at(0.95)),
    max: round(sorted[sorted.length - 1] ?? 0),
    overEps: sorted.filter((v) => v > RECONCILE_EPS).length,
  };
}

export interface ProbeReport {
  all: ErrorSummary;
  steady: ErrorSummary;
  afterInputChange: ErrorSummary;
  predictedMinusServer: ErrorSummary;
  /** Animation frames per second the page managed in the window (each frame steps the game). */
  fps: number;
}

/** Summarises the reconcile errors and frame gaps recorded between `from` and `to` (page clock). */
export async function readPredictionProbe(
  page: Page,
  from: number,
  to: number,
): Promise<ProbeReport> {
  const data = await page.evaluate<ProbeData>("globalThis.__e2eProbe");
  const inWindow = data.reconciles.filter(
    ([t, kind]) => t >= from && t <= to && kind !== "stale" && kind !== "waiting",
  );
  const frames = data.gaps.filter(([t]) => t >= from && t <= to);
  const afterChange = (t: number) => data.keys.some((k) => t >= k && t - k <= TRANSITION_MS);
  return {
    all: summarize(inWindow.map(([, , e]) => e)),
    steady: summarize(inWindow.filter(([t]) => !afterChange(t)).map(([, , e]) => e)),
    afterInputChange: summarize(inWindow.filter(([t]) => afterChange(t)).map(([, , e]) => e)),
    predictedMinusServer: summarize(frames.map(([, g]) => g)),
    fps: Math.round((frames.length / Math.max(1, to - from)) * 10_000) / 10,
  };
}
