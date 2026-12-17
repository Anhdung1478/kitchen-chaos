import {
  createIconStage,
  createRendererKit,
  RENDER_SETTINGS,
  type IconStage,
  type RendererKit,
} from "@kc/game-renderer";
import { WebGLRenderer, type Object3D } from "three";
import { programsReady } from "./ShaderWarmupPrograms";

/**
 * A render in progress: `poll()` is undefined while the GPU still works on it (compiling, then
 * drawing), then the PNG data URL, or null when it cannot be had (the context was lost).
 */
export interface RenderJob {
  poll(): string | null | undefined;
}

/** Renders one model to a PNG data URL (null when it cannot). */
export interface ThumbnailBackend {
  render(model: Object3D, size: number): string | null;
  /**
   * Starts the same render without waiting for the GPU: no call made here or in `poll()` blocks on
   * a shader compile or on the draw (the image is read once a fence says the draw is done).
   */
  start?(model: Object3D, size: number): RenderJob;
  /** True once the GL context is gone: a render then gives a blank image, which must not be kept. */
  contextLost?(): boolean;
  dispose?(): void;
}

/** True where the browser has WebGL at all (jsdom does not, so tests never reach a context). */
export function webglAvailable(): boolean {
  return typeof WebGLRenderingContext !== "undefined";
}

/** What the backend needs of a renderer; `WebGLRenderer` satisfies it, tests inject a fake. */
export interface IconRenderer {
  readonly domElement: HTMLCanvasElement;
  toneMapping: number;
  toneMappingExposure: number;
  outputColorSpace: string;
  setPixelRatio(ratio: number): void;
  setClearColor(colour: number, alpha: number): void;
  setSize(width: number, height: number, updateStyle: boolean): void;
  render(scene: IconStage["scene"], camera: IconStage["camera"]): void;
  getContext(): { isContextLost(): boolean };
  dispose(): void;
  forceContextLoss(): void;
  /** Present on a real renderer: what `start` needs to compile ahead of the draw. */
  compile?(scene: IconStage["scene"], camera: IconStage["camera"]): unknown;
  info?: { programs: readonly object[] | null };
  debug?: { checkShaderErrors: boolean };
}

/** The WebGL2 fence calls `start` reads the draw's completion with (none of them blocks). */
interface Fences {
  fenceSync(condition: number, flags: number): unknown;
  getSyncParameter(sync: never, pname: number): unknown;
  deleteSync(sync: never): void;
  flush(): void;
}
const SYNC_GPU_COMMANDS_COMPLETE = 0x9117;
const SYNC_STATUS = 0x9114;
const SIGNALED = 0x9119;
function fences(context: object): Fences | null {
  const c = context as Partial<Fences>;
  return typeof c.fenceSync === "function" &&
    typeof c.getSyncParameter === "function" &&
    typeof c.deleteSync === "function" &&
    typeof c.flush === "function"
    ? (c as Fences)
    : null;
}

/** Polls a staged render gives up waiting after: it then finishes (and may wait) rather than never. */
export const MAX_JOB_POLLS = 120;

export interface BackendSeams {
  createRenderer?: (canvas: HTMLCanvasElement) => IconRenderer;
  createStage?: (kit: RendererKit) => IconStage;
}

/**
 * One offscreen WebGL renderer and one icon stage (the game's angle and lighting) for every icon.
 * The canvas is small, not antialiased and cleared to transparent; the stage's own background is
 * dropped so the icons sit on whatever the UI draws behind them. Null when WebGL is unavailable.
 * A lost context is reported through `contextLost()` (checked before and after each render).
 */
export function createWebGLBackend(
  kit: RendererKit,
  seams: BackendSeams = {},
): ThumbnailBackend | null {
  if (seams.createRenderer === undefined && !webglAvailable()) return null;
  let renderer: IconRenderer;
  const own = document.createElement("canvas");
  try {
    renderer =
      seams.createRenderer?.(own) ??
      new WebGLRenderer({
        canvas: own,
        alpha: true,
        antialias: false,
        preserveDrawingBuffer: true,
      });
  } catch {
    return null;
  }
  const canvas = renderer.domElement;
  let lost = false;
  const onLost = (event: Event): void => {
    event.preventDefault();
    lost = true;
  };
  canvas.addEventListener("webglcontextlost", onLost);
  renderer.toneMapping = RENDER_SETTINGS.toneMapping;
  renderer.toneMappingExposure = RENDER_SETTINGS.toneMappingExposure;
  renderer.outputColorSpace = RENDER_SETTINGS.outputColorSpace;
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  // Reading a shader log waits for the GPU; the shipped shaders are checked in development.
  if (renderer.debug !== undefined) renderer.debug.checkShaderErrors = import.meta.env.DEV;
  const stage = (seams.createStage ?? createIconStage)(kit);
  stage.scene.background = null;
  const isLost = (): boolean => lost || renderer.getContext().isContextLost();
  // Resizing the canvas reallocates its buffer: only when the size changes.
  let size = 0;
  const sizeTo = (next: number): void => {
    if (next === size) return;
    renderer.setSize(next, next, false);
    size = next;
  };
  const read = (): string | null => (isLost() ? null : renderer.domElement.toDataURL("image/png"));
  const { compile, info } = renderer;
  const fence = fences(renderer.getContext());
  const start =
    compile === undefined || info === undefined || fence === null
      ? undefined
      : (model: Object3D, next: number): RenderJob => {
          let sync: unknown = null;
          let polls = 0;
          if (!isLost()) {
            sizeTo(next);
            stage.frame(model);
            compile.call(renderer, stage.scene, stage.camera);
          }
          return {
            poll() {
              if (isLost()) return null;
              polls += 1;
              const patient = polls < MAX_JOB_POLLS;
              if (sync === null) {
                if (patient && !programsReady({ info })) return undefined;
                // One model per stage: whatever drew last is replaced (the stage keeps one).
                stage.frame(model);
                renderer.render(stage.scene, stage.camera);
                sync = fence.fenceSync(SYNC_GPU_COMMANDS_COMPLETE, 0);
                fence.flush();
                polls = 0;
                if (sync !== null) return undefined;
                return read();
              }
              if (patient && fence.getSyncParameter(sync as never, SYNC_STATUS) !== SIGNALED) {
                return undefined;
              }
              fence.deleteSync(sync as never);
              return read();
            },
          };
        };
  return {
    render(model, next) {
      if (isLost()) return null;
      sizeTo(next);
      stage.frame(model);
      renderer.render(stage.scene, stage.camera);
      return read();
    },
    start,
    contextLost: isLost,
    dispose() {
      canvas.removeEventListener("webglcontextlost", onLost);
      stage.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

/**
 * Pixels an icon is rendered at, one size per kind of icon, scaled by CSS wherever it is shown
 * (a model is rendered once, never per display size). Ingredients show at about 26 px, dishes and
 * chefs up to 72 px: twice that, for dense screens.
 */
export function renderSizeFor(key: string): number {
  return key.startsWith("ingredient:") ? 64 : 128;
}

/** The kit the icons are drawn from is always built at this quality, so it is part of the cache key. */
const ICON_QUALITY = "low";
/** Most images kept (finite today: about 50 models). At 128 px a PNG data URL is about 20 to 40 KB: at most about 5 MB. */
export const MAX_THUMBNAILS = 128;
/** A context loss re-queues the icon this many times, then its fallback stays. */
export const MAX_LOSS_RETRIES = 2;
/** Idle time one render needs before it is started (a first render compiles shaders). */
const MIN_BUDGET_MS = 8;

type KitSource = RendererKit | (() => RendererKit);
type BackendSource = ThumbnailBackend | null | ((kit: RendererKit) => ThumbnailBackend | null);

/** The part of `IdleDeadline` the service reads. */
export interface IdleBudget {
  timeRemaining(): number;
  didTimeout?: boolean;
}
/**
 * `force`: the work may run even with no idle time left (never while a match is on). Returns false
 * when it cannot schedule the work now (no idle API while a match is on): the service then holds
 * its queue until `setBusy(false)`.
 */
export type Scheduler = (
  cb: (budget?: IdleBudget) => void,
  opts: { force: boolean },
) => boolean | void;

interface ThumbnailOptions {
  /** How long a lazily created backend and kit stay alive with nothing to render. */
  releaseAfterMs?: number;
}

const DEFAULT_RELEASE_MS = 15_000;

interface Task {
  id: string;
  key: string;
  size: number;
  losses: number;
}

/**
 * Turns model keys into small images, one model per scheduled callback and only when the main
 * thread has time (`setBusy(true)` while a match is on: then never forced), cached by
 * `key@size@quality` for the session and bounded by MAX_THUMBNAILS. `backend` and `kit` may be
 * factories: they run at the first render and are released (the WebGL context freed) after
 * `releaseAfterMs` with nothing queued, or at once when the context is lost. A key that fails to
 * render, or whose model is only a blockout, keeps its fallback and is not retried.
 */
export class ThumbnailService {
  private readonly cache = new Map<string, string>();
  private readonly known = new Set<string>();
  private readonly queue: Task[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly releaseMs: number;
  private scheduled = false;
  private busy = false;
  private unavailable: boolean;
  private kitInstance: RendererKit | null = null;
  private ownsKit = false;
  private backendInstance: ThumbnailBackend | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  /** A staged render the GPU is still working on (one at a time). */
  private job: { task: Task; job: RenderJob } | null = null;

  constructor(
    private readonly backend: BackendSource,
    private readonly kit: KitSource,
    private readonly schedule: Scheduler = scheduleIdle,
    options: ThumbnailOptions = {},
  ) {
    this.releaseMs = options.releaseAfterMs ?? DEFAULT_RELEASE_MS;
    this.unavailable = backend === null;
    if (typeof backend === "object" && backend !== null) this.backendInstance = backend;
  }

  private idOf(key: string, size: number): string {
    return `${key}@${size}@${ICON_QUALITY}`;
  }

  get(key: string, size: number): string | null {
    return this.cache.get(this.idOf(key, size)) ?? null;
  }

  request(key: string, size: number): void {
    const id = this.idOf(key, size);
    if (this.unavailable || this.disposed || this.known.has(id)) return;
    this.known.add(id);
    this.queue.push({ id, key, size, losses: 0 });
    this.clearIdle();
    this.arm();
  }

  /**
   * Queues every key's icon at its render size, the larger ones first (the canvas is resized once
   * between the two sizes, not per icon). The match screen preloads what its order cards will show,
   * during the countdown, so no icon is first drawn in play.
   */
  preload(keys: readonly string[]): void {
    const sized = keys.map((key) => ({ key, size: renderSizeFor(key) }));
    sized.sort((a, b) => b.size - a.size);
    for (const { key, size } of sized) this.request(key, size);
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  /**
   * While busy (a match is on) the service waits for idle time and never forces its work; without an
   * idle API it renders nothing and holds its queue. When the match ends it resumes at once. On a
   * slow machine an icon first requested mid-match may not arrive until the match ends: the
   * labelled fallback shows meanwhile. The backend is kept while busy (the match's icons are drawn
   * with it); its idle release starts when the match ends.
   */
  setBusy(busy: boolean): void {
    this.busy = busy;
    if (busy) this.clearIdle();
    else if (this.queue.length > 0 || this.job !== null) this.arm();
    else this.armIdle();
  }

  /** Frees the context and stops the timers. The cache stays readable. */
  dispose(): void {
    this.disposed = true;
    this.queue.length = 0;
    this.job = null;
    this.clearIdle();
    this.release();
  }

  private arm(): void {
    if (this.scheduled || this.disposed) return;
    this.scheduled = true;
    if (this.schedule((budget) => this.step(budget), { force: !this.busy }) === false) {
      this.scheduled = false;
    }
  }

  private step(budget?: IdleBudget): void {
    this.scheduled = false;
    if (this.disposed) return;
    if (budget !== undefined && !budget.didTimeout && budget.timeRemaining() < MIN_BUDGET_MS) {
      this.arm();
      return;
    }
    if (this.job !== null) {
      this.pollJob(this.job.task, this.job.job);
      return;
    }
    // In a match the context is made in a slice of its own, before any model.
    if (this.busy && this.queue.length > 0 && this.makesBackend()) {
      if (this.ensureBackend() === null) this.giveUp();
      else this.arm();
      return;
    }
    const task = this.queue.shift();
    if (task === undefined) return;
    const model = this.buildModel(task.key);
    if (model === null) {
      this.finish();
      return;
    }
    const backend = this.ensureBackend();
    if (backend === null) {
      this.giveUp();
      return;
    }
    if (backend.start !== undefined) {
      try {
        this.job = { task, job: backend.start(model, task.size) };
      } catch {
        this.finish();
        return;
      }
      this.arm();
      return;
    }
    try {
      const lostBefore = backend.contextLost?.() === true;
      const url = lostBefore ? null : backend.render(model, task.size);
      if (lostBefore || backend.contextLost?.() === true) {
        this.lose(task);
        return;
      }
      if (url !== null) this.store(task.id, url);
    } catch {
      // The fallback stays: a failed render or a bad model never reaches the UI.
    }
    this.finish();
  }

  /** One look at a staged render: wait for another slice, or keep (or lose) its image. */
  private pollJob(task: Task, job: RenderJob): void {
    let url: string | null | undefined;
    try {
      url = job.poll();
    } catch {
      url = null;
    }
    if (url === undefined) {
      this.arm();
      return;
    }
    this.job = null;
    if (url === null && this.backendInstance?.contextLost?.() === true) {
      this.lose(task);
      return;
    }
    if (url !== null) this.store(task.id, url);
    this.finish();
  }

  private makesBackend(): boolean {
    return this.backendInstance === null && typeof this.backend === "function";
  }

  private giveUp(): void {
    this.unavailable = true;
    this.queue.length = 0;
  }

  private finish(): void {
    if (this.queue.length > 0) this.arm();
    else this.armIdle();
  }

  /** The context is gone: drop the backend, keep nothing, and try the icon again a bounded number of times. */
  private lose(task: Task): void {
    this.release();
    task.losses += 1;
    if (task.losses <= MAX_LOSS_RETRIES && typeof this.backend === "function") {
      this.queue.unshift(task);
    }
    this.finish();
  }

  private store(id: string, url: string): void {
    this.cache.set(id, url);
    while (this.cache.size > MAX_THUMBNAILS) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
      this.known.delete(oldest);
    }
    for (const cb of [...this.listeners]) cb();
  }

  private ensureKit(): RendererKit {
    if (this.kitInstance === null || this.kitInstance.disposed) {
      if (typeof this.kit === "function") {
        this.kitInstance = this.kit();
        this.ownsKit = true;
      } else {
        this.kitInstance = this.kit;
      }
    }
    return this.kitInstance;
  }

  private ensureBackend(): ThumbnailBackend | null {
    if (this.backendInstance !== null) return this.backendInstance;
    if (typeof this.backend !== "function") return null;
    try {
      this.backendInstance = this.backend(this.ensureKit());
    } catch {
      this.backendInstance = null;
    }
    if (this.backendInstance === null) this.release();
    return this.backendInstance;
  }

  /** The model for a key, or null when the registry has only a blockout (or nothing) for it. */
  private buildModel(key: string): Object3D | null {
    try {
      const { registry } = this.ensureKit();
      const resolved = registry.resolve(key);
      if (resolved === null || registry.isBlockout(resolved)) return null;
      const model = registry.create(resolved);
      return model instanceof Promise ? null : model;
    } catch {
      return null;
    }
  }

  private armIdle(): void {
    if (typeof this.backend !== "function" || this.idleTimer !== null || this.busy) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      this.release();
    }, this.releaseMs);
  }

  private clearIdle(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  private release(): void {
    this.job = null;
    if (typeof this.backend === "function") {
      try {
        this.backendInstance?.dispose?.();
      } catch {
        // already gone
      }
      this.backendInstance = null;
    }
    if (this.ownsKit && this.kitInstance !== null) {
      try {
        this.kitInstance.dispose();
      } catch {
        // already gone
      }
    }
    if (this.ownsKit) this.kitInstance = null;
  }
}

/** The gap between two renders where there is no idle API (Safari): never back-to-back frames. */
const FALLBACK_GAP_MS = 50;

/**
 * Idle time when the browser offers it (forced after a second only when `force`, i.e. outside a
 * match). Without `requestIdleCallback` there is no way to know the main thread is free, so while a
 * match is on nothing is scheduled (returns false: the queue waits for `setBusy(false)`), and
 * otherwise one model is drawn per timer, FALLBACK_GAP_MS apart. An icon first requested mid-match
 * may therefore arrive only after the match; the labelled dot stays until then.
 */
export const scheduleIdle: Scheduler = (cb, { force }) => {
  if (typeof requestIdleCallback === "function") {
    requestIdleCallback((deadline) => cb(deadline), force ? { timeout: 1000 } : undefined);
    return true;
  }
  if (!force) return false;
  setTimeout(() => cb(), FALLBACK_GAP_MS);
  return true;
};

/** The app's one icon service. Nothing is created until the first icon is asked for. */
export const thumbnails = new ThumbnailService(
  webglAvailable() ? (kit) => createWebGLBackend(kit) : null,
  () => createRendererKit({ quality: ICON_QUALITY }),
);
