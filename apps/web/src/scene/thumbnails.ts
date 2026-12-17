import {
  createIconStage,
  createRendererKit,
  RENDER_SETTINGS,
  type RendererKit,
} from "@kc/game-renderer";
import { WebGLRenderer, type Object3D } from "three";

/** Renders one model to a PNG data URL (null when it cannot). */
export interface ThumbnailBackend {
  render(model: Object3D, size: number): string | null;
  dispose?(): void;
}

/** True where the browser has WebGL at all (jsdom does not, so tests never reach a context). */
export function webglAvailable(): boolean {
  return typeof WebGLRenderingContext !== "undefined";
}

/**
 * One offscreen WebGL renderer and one icon stage (the game's angle and lighting) for every icon.
 * The canvas is small, not antialiased and cleared to transparent; the stage's own background is
 * dropped so the icons sit on whatever the UI draws behind them. Null when WebGL is unavailable.
 */
export function createWebGLBackend(kit: RendererKit): ThumbnailBackend | null {
  if (!webglAvailable()) return null;
  let renderer: WebGLRenderer;
  try {
    const canvas = document.createElement("canvas");
    renderer = new WebGLRenderer({
      canvas,
      alpha: true,
      antialias: false,
      preserveDrawingBuffer: true,
    });
  } catch {
    return null;
  }
  renderer.toneMapping = RENDER_SETTINGS.toneMapping;
  renderer.toneMappingExposure = RENDER_SETTINGS.toneMappingExposure;
  renderer.outputColorSpace = RENDER_SETTINGS.outputColorSpace;
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  const stage = createIconStage(kit);
  stage.scene.background = null;
  return {
    render(model, size) {
      renderer.setSize(size, size, false);
      stage.frame(model);
      renderer.render(stage.scene, stage.camera);
      return renderer.domElement.toDataURL("image/png");
    },
    dispose() {
      stage.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

type KitSource = RendererKit | (() => RendererKit);
type BackendSource = ThumbnailBackend | null | ((kit: RendererKit) => ThumbnailBackend | null);

export interface ThumbnailOptions {
  /** How long a lazily created backend and kit stay alive with nothing to render. */
  releaseAfterMs?: number;
}

const DEFAULT_RELEASE_MS = 15_000;

/**
 * Turns model keys into small images, one model per scheduled callback, cached by `key@size` for the
 * session. `backend` and `kit` may be factories: they run at the first render and are released
 * (the WebGL context freed) after `releaseAfterMs` with nothing queued; cached images stay. A key
 * that fails to render keeps its fallback and is not retried.
 */
export class ThumbnailService {
  private readonly cache = new Map<string, string>();
  private readonly known = new Set<string>();
  private readonly queue: { id: string; key: string; size: number }[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly releaseMs: number;
  private scheduled = false;
  private unavailable: boolean;
  private kitInstance: RendererKit | null = null;
  private ownsKit = false;
  private backendInstance: ThumbnailBackend | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(
    private readonly backend: BackendSource,
    private readonly kit: KitSource,
    private readonly schedule: (cb: () => void) => void = scheduleIdle,
    options: ThumbnailOptions = {},
  ) {
    this.releaseMs = options.releaseAfterMs ?? DEFAULT_RELEASE_MS;
    this.unavailable = backend === null;
    if (typeof backend === "object" && backend !== null) this.backendInstance = backend;
  }

  get(key: string, size: number): string | null {
    return this.cache.get(`${key}@${size}`) ?? null;
  }

  request(key: string, size: number): void {
    const id = `${key}@${size}`;
    if (this.unavailable || this.disposed || this.known.has(id)) return;
    this.known.add(id);
    this.queue.push({ id, key, size });
    this.clearIdle();
    this.arm();
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  /** Frees the context and stops the timers. The cache stays readable. */
  dispose(): void {
    this.disposed = true;
    this.queue.length = 0;
    this.clearIdle();
    this.release();
  }

  private arm(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    this.schedule(() => this.step());
  }

  private step(): void {
    this.scheduled = false;
    const task = this.queue.shift();
    if (task === undefined || this.disposed) return;
    const backend = this.ensureBackend();
    if (backend === null) {
      this.unavailable = true;
      this.queue.length = 0;
      return;
    }
    try {
      const url = backend.render(this.buildModel(task.key), task.size);
      if (url !== null) {
        this.cache.set(task.id, url);
        for (const cb of [...this.listeners]) cb();
      }
    } catch {
      // The fallback stays: a lost context or a bad model never reaches the UI.
    }
    if (this.queue.length > 0) this.arm();
    else this.armIdle();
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

  private buildModel(key: string): Object3D {
    const { registry } = this.ensureKit();
    const model = registry.create(registry.resolve(key) ?? key);
    if (model instanceof Promise) throw new Error("model is not ready");
    return model;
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

/** Idle time when the browser offers it, else the next animation frame, else a timer. */
function scheduleIdle(cb: () => void): void {
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => cb(), { timeout: 1000 });
  else if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => cb());
  else setTimeout(cb, 16);
}

/** The app's one icon service. Nothing is created until the first icon is asked for. */
export const thumbnails = new ThumbnailService(webglAvailable() ? createWebGLBackend : null, () =>
  createRendererKit({ quality: "low" }),
);
