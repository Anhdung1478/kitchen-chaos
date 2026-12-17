import {
  createIconStage,
  createRendererKit,
  RENDER_SETTINGS,
  type IconStage,
  type RendererKit,
} from "@kc/game-renderer";
import { WebGLRenderer, type Object3D } from "three";

/** Renders one model to a PNG data URL (null when it cannot). */
export interface ThumbnailBackend {
  render(model: Object3D, size: number): string | null;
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
}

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
  const stage = (seams.createStage ?? createIconStage)(kit);
  stage.scene.background = null;
  const isLost = (): boolean => lost || renderer.getContext().isContextLost();
  return {
    render(model, size) {
      if (isLost()) return null;
      renderer.setSize(size, size, false);
      stage.frame(model);
      renderer.render(stage.scene, stage.camera);
      if (isLost()) return null;
      return renderer.domElement.toDataURL("image/png");
    },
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
   * labelled fallback shows meanwhile.
   */
  setBusy(busy: boolean): void {
    this.busy = busy;
    if (!busy && this.queue.length > 0) this.arm();
  }

  /** Frees the context and stops the timers. The cache stays readable. */
  dispose(): void {
    this.disposed = true;
    this.queue.length = 0;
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
    const task = this.queue.shift();
    if (task === undefined) return;
    const model = this.buildModel(task.key);
    if (model === null) {
      this.finish();
      return;
    }
    const backend = this.ensureBackend();
    if (backend === null) {
      this.unavailable = true;
      this.queue.length = 0;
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
    if (typeof this.backend !== "function" || this.idleTimer !== null) return;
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
