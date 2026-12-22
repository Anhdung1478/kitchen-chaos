import {
  createIconStage,
  createRendererKit,
  RENDER_SETTINGS,
  type IconStage,
  type RendererKit,
} from "@kc/game-renderer";
import { WebGLRenderer, type Object3D } from "three";
import { LinkCheck, programsReady, shaderLogsWanted } from "./ShaderWarmupPrograms";

/**
 * A render in progress: `poll()` is undefined while the GPU still works on it (compiling, then
 * drawing), then the PNG data URL, or null when it cannot be had (the context was lost).
 */
export interface RenderJob {
  /**
   * `mayForce` false (in play): keep waiting however long it takes, never draw or read before the
   * GPU is done. Otherwise the job stops waiting after MAX_JOB_POLLS and finishes anyway.
   */
  poll(mayForce?: boolean): string | null | undefined;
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
  /** True once a program failed to link: it stays failed, so a retry needs a new context. */
  broken?(): boolean;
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
/** Polls an encoding gets to report back (about a frame apart: some 10 s) before the dot stays. */
export const MAX_ENCODE_POLLS = 600;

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
  /**
   * The image, encoded off the main thread's critical path: `toBlob` takes a copy of the canvas on
   * the GPU and reads and encodes it asynchronously. `toDataURL` (and any other synchronous read)
   * waits for everything the GPU process is doing for every context: 161–739 ms measured at match
   * start, even after the icon's own fence had signalled.
   */
  const encodeLater = (): { url: string | null | undefined } => {
    const out: { url: string | null | undefined } = { url: undefined };
    const fail = (): void => {
      out.url = null;
    };
    try {
      renderer.domElement.toBlob((blob) => {
        if (blob === null) return fail();
        const reader = new FileReader();
        reader.onload = () => {
          out.url = typeof reader.result === "string" ? reader.result : null;
        };
        reader.onerror = fail;
        reader.readAsDataURL(blob);
      }, "image/png");
    } catch {
      fail();
    }
    return out;
  };
  const links = new LinkCheck();
  const start =
    compile === undefined || info === undefined || fence === null
      ? undefined
      : (model: Object3D, next: number): RenderJob => {
          let sync: unknown = null;
          let encoded: { url: string | null | undefined } | null = null;
          let encodePolls = 0;
          let polls = 0;
          if (!isLost()) {
            sizeTo(next);
            stage.frame(model);
            compile.call(renderer, stage.scene, stage.camera);
          }
          return {
            poll(mayForce = true) {
              if (isLost()) return null;
              polls += 1;
              const patient = !mayForce || polls < MAX_JOB_POLLS;
              if (sync === null) {
                if (patient && !programsReady({ info })) return undefined;
                // A program that failed to link would draw a blank icon: the icon whose compile it
                // came from keeps its labelled fallback (reported once); the others carry on.
                const failed = links.run({
                  info,
                  getContext: () => renderer.getContext(),
                  debug: renderer.debug,
                });
                if (failed > 0) return null;
                // One model per stage: whatever drew last is replaced (the stage keeps one).
                stage.frame(model);
                renderer.render(stage.scene, stage.camera);
                sync = fence.fenceSync(SYNC_GPU_COMMANDS_COMPLETE, 0);
                fence.flush();
                polls = 0;
                if (sync !== null) return undefined;
                return read();
              }
              // An encoding that never reports back gives up (the labelled dot), in play too: nothing
              // is read or drawn by giving up.
              if (encoded !== null) {
                encodePolls += 1;
                if (isLost()) return null;
                if (encoded.url !== undefined) return encoded.url;
                return encodePolls < MAX_ENCODE_POLLS ? undefined : null;
              }
              if (patient && fence.getSyncParameter(sync as never, SYNC_STATUS) !== SIGNALED) {
                return undefined;
              }
              fence.deleteSync(sync as never);
              encoded = encodeLater();
              return isLost() ? null : encoded.url;
            },
          };
        };
  // Reading a shader log waits for the GPU: only outside production builds (shaderLogsWanted), and
  // on the one-shot path (no staged render), which waits for the GPU anyway.
  if (renderer.debug !== undefined) {
    renderer.debug.checkShaderErrors = shaderLogsWanted() || start === undefined;
  }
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
    broken: () => links.failed > 0,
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
/** A context loss re-queues the icon at once this many times, then it counts as a failed drawing. */
export const MAX_LOSS_RETRIES = 2;
/** A failed drawing, and a context that could not be made, are tried again this many times. */
export const MAX_RETRIES = 3;
/** The wait before each of those tries. */
export const RETRY_AFTER_MS = 10_000;
/** Idle time one render needs before it is started, where frames come 60 times a second or fewer. */
const MIN_BUDGET_MS = 8;
/** The longest frame a slice may cause on a faster display: that of a 60 Hz one. */
const SMOOTH_FRAME_MS = 1000 / 60;
/** On any display a frame with less time left than this is a busy one: no slice in it. */
const MIN_IDLE_MS = 1;

/**
 * The idle time a slice needs when frames come every `frameMs`. A 165 Hz frame lasts 6 ms and never
 * has MIN_BUDGET_MS left, however fast the machine: asked for in full, no icon would ever be drawn
 * there. A slice may run on into the next frame as long as the two together take no longer than one
 * 60 Hz frame, so what a faster display has to spare below that counts as idle time. `frameMs` is
 * how often frames really come: a slow machine gets no such credit, whatever its display.
 */
export function idleNeeded(frameMs: number | undefined): number {
  if (frameMs === undefined) return MIN_BUDGET_MS;
  const spare = Math.max(0, SMOOTH_FRAME_MS - frameMs);
  return Math.max(MIN_IDLE_MS, MIN_BUDGET_MS - spare);
}

type KitSource = RendererKit | (() => RendererKit);
type BackendSource = ThumbnailBackend | null | ((kit: RendererKit) => ThumbnailBackend | null);

/** The part of `IdleDeadline` the service reads. */
export interface IdleBudget {
  timeRemaining(): number;
  didTimeout?: boolean;
  /** How often frames come at the moment (the slowest of the last few); undefined when unknown. */
  frameMs?: number;
}
/**
 * `force`: the work may run even with no idle time left (never while a match is on). `timer`: where
 * there is no idle API, the work may run in a timer slice even though a match is on (staged,
 * non-blocking work only). Returns false when it cannot schedule the work now: the service
 * then holds its queue until the match (or play) ends.
 */
export type Scheduler = (
  cb: (budget?: IdleBudget) => void,
  opts: { force: boolean; timer?: boolean },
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
  failures: number;
}

/**
 * Turns model keys into small images, one model per scheduled callback and only when the main
 * thread has time (`setBusy(true)` while a match is on: then never forced), cached by
 * `key@size@quality` for the session and bounded by MAX_THUMBNAILS. `backend` and `kit` may be
 * factories: they run at the first render and are released (the WebGL context freed) after
 * `releaseAfterMs` with nothing queued, or at once when the context is lost. A key that fails to
 * render keeps its fallback and is tried again MAX_RETRIES times, RETRY_AFTER_MS apart; one whose
 * model is only a blockout keeps it for good.
 */
export class ThumbnailService {
  private readonly cache = new Map<string, string>();
  private readonly known = new Set<string>();
  private readonly queue: Task[] = [];
  private readonly listeners = new Set<() => void>();
  private readonly releaseMs: number;
  private scheduled = false;
  private busy = false;
  private playing = false;
  private held = false;
  /** Whether prepare() has made a context in the current play (a page entering mid-match). */
  private preparedInPlay = false;
  private unavailable: boolean;
  private kitInstance: RendererKit | null = null;
  private ownsKit = false;
  private backendInstance: ThumbnailBackend | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  /** Icons whose drawing failed, waiting for their next try. */
  private readonly failed: Task[] = [];
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** How often no context could be made; while `resting` the queue waits for the next try. */
  private refusals = 0;
  private resting = false;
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
    this.queue.push({ id, key, size, losses: 0, failures: 0 });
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
   * idle API it renders nothing and holds its queue. When the match ends it resumes at once. How much
   * idle time it waits for follows the frame rate (idleNeeded), so a fast display is not starved. On
   * a slow machine an icon first requested mid-match may not arrive until the match ends: the
   * labelled fallback shows meanwhile. The backend is kept while busy (the match's icons are drawn
   * with it); its idle release starts when the match ends.
   */
  setBusy(busy: boolean): void {
    this.busy = busy;
    if (!busy && this.retryTimer === null) this.retry();
    if (busy) this.clearIdle();
    else if (this.queue.length > 0 || this.job !== null) this.arm();
    else this.armIdle();
  }

  /**
   * While play is on (`setPlaying(true)`, inside a busy match) nothing may wait for the GPU or make a
   * context: a staged render in flight keeps polling and never forces its finish, a new one starts
   * only on an existing staged backend, and anything else (making the context, a one-shot render)
   * waits for play to end. The one exception: a page that enters a match already in play (a reload
   * mid-match) makes its context once, at entry (prepare).
   */
  setPlaying(playing: boolean): void {
    this.playing = playing;
    if (!playing) this.preparedInPlay = false;
    if (!playing && (this.queue.length > 0 || this.job !== null)) this.arm();
  }

  /**
   * While held (from the match canvas's mount until the GPU has finished the shown scene's first
   * frames, ShaderWarmup's onSettled) the service does nothing: an icon's image read waits for the
   * GPU process, which is busy with the scene's compiles and first frames until then (161–739 ms
   * reads measured, even after the icon's own fence had signalled). When that is only after play
   * has started (a slow compile), the context made at match entry (prepare) lets the staged draws
   * go on in play.
   */
  setHeld(held: boolean): void {
    this.held = held;
    if (!held && (this.queue.length > 0 || this.job !== null)) this.arm();
  }

  /**
   * Makes the icon context now, at match entry, before the match canvas mounts and holds the
   * service: making a context waits for the GPU process, so it must land neither among the scene's
   * compiles nor in play. With the context made here, icons still get drawn (staged, never waiting)
   * when the scene settles only after play has started (a slow compile). A page that enters a match
   * already in play (a reload mid-match) makes it here too, once: one short task at entry rather
   * than labelled dots for the rest of the match. Any later call in that play makes none.
   */
  prepare(): void {
    if (this.unavailable || this.disposed || !this.makesBackend()) return;
    if (this.playing) {
      if (this.preparedInPlay) return;
      this.preparedInPlay = true;
    }
    this.clearIdle();
    if (this.ensureBackend() === null) this.giveUp();
    else {
      this.resting = false;
      if (!this.busy) this.armIdle();
    }
  }

  /** Frees the context and stops the timers. The cache stays readable. */
  dispose(): void {
    this.disposed = true;
    this.queue.length = 0;
    this.failed.length = 0;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.job = null;
    this.clearIdle();
    this.release();
  }

  private arm(): void {
    if (this.scheduled || this.disposed || this.held || this.resting) return;
    this.scheduled = true;
    const staged = this.backendInstance === null || this.backendInstance.start !== undefined;
    // In play only for staged work already under way on the existing backend (never a new context).
    const timer = this.busy && staged && (!this.playing || this.backendInstance !== null);
    if (this.schedule((budget) => this.step(budget), { force: !this.busy, timer }) === false) {
      this.scheduled = false;
    }
  }

  private step(budget?: IdleBudget): void {
    this.scheduled = false;
    if (this.disposed || this.held || this.resting) return;
    if (
      budget !== undefined &&
      !budget.didTimeout &&
      budget.timeRemaining() < idleNeeded(budget.frameMs)
    ) {
      this.arm();
      return;
    }
    if (this.job !== null) {
      this.pollJob(this.job.task, this.job.job);
      return;
    }
    // In play: no context is made and no one-shot render waits for the GPU (setPlaying).
    if (this.playing && (this.makesBackend() || this.backendInstance?.start === undefined)) return;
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
      this.queue.unshift(task);
      this.giveUp();
      return;
    }
    if (backend.start !== undefined) {
      try {
        this.job = { task, job: backend.start(model, task.size) };
      } catch {
        this.retryLater(task);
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
      else this.retryLater(task);
    } catch {
      // The fallback stays meanwhile: a failed render or a bad model never reaches the UI.
      this.retryLater(task);
    }
    this.finish();
  }

  /** One look at a staged render: wait for another slice, or keep (or lose) its image. */
  private pollJob(task: Task, job: RenderJob): void {
    let url: string | null | undefined;
    try {
      url = job.poll(!this.playing);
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
    else this.retryLater(task);
    this.finish();
  }

  private makesBackend(): boolean {
    return this.backendInstance === null && typeof this.backend === "function";
  }

  /** No context could be made: the queue waits for the next try, or is dropped after the last one. */
  private giveUp(): void {
    this.refusals += 1;
    if (this.refusals > MAX_RETRIES || typeof this.backend !== "function") {
      this.unavailable = true;
      this.queue.length = 0;
      return;
    }
    this.resting = true;
    this.armRetry();
  }

  private retryLater(task: Task): void {
    task.failures += 1;
    if (task.failures > MAX_RETRIES) return;
    this.failed.push(task);
    this.armRetry();
  }

  private armRetry(): void {
    this.retryTimer ??= setTimeout(() => {
      this.retryTimer = null;
      this.resting = false;
      this.retry();
      if (this.queue.length > 0) this.arm();
    }, RETRY_AFTER_MS);
  }

  /**
   * Queues the failed icons again. A context with a program that failed to link would draw them
   * blank: they get a new one, which is never made during a match, so they wait for its end.
   */
  private retry(): void {
    if (this.failed.length === 0) return;
    if (this.backendInstance?.broken?.() === true && typeof this.backend === "function") {
      if (this.busy) return;
      if (this.job !== null) this.queue.unshift(this.job.task);
      this.release();
    }
    this.queue.push(...this.failed.splice(0));
    this.clearIdle();
    this.arm();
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
    } else {
      task.losses = 0;
      this.retryLater(task);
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
/** The gap between two staged slices in a match without an idle API: about a frame (none waits). */
const STAGED_GAP_MS = 16;

/** Frames the current frame time is taken from: the slowest of them counts. */
const FRAME_SAMPLES = 4;
/** A longer gap is not a frame time: nothing was scheduled (so nothing measured) meanwhile. */
const FRAME_GAP_MS = 250;

/**
 * Measures how often frames come, only while there is work to schedule: `watch()` asks for one
 * animation frame. After a gap it starts afresh, so a menu's frame rate never speaks for a match's.
 */
export class FrameWatch {
  private readonly gaps: number[] = [];
  private last: number | null = null;
  private pending = false;

  watch(): void {
    if (this.pending || typeof requestAnimationFrame !== "function") return;
    this.pending = true;
    requestAnimationFrame((now) => {
      this.pending = false;
      const gap = this.last === null ? Infinity : now - this.last;
      this.last = now;
      if (gap > FRAME_GAP_MS) this.gaps.length = 0;
      else if (gap > 0) this.gaps.push(gap);
      if (this.gaps.length > FRAME_SAMPLES) this.gaps.shift();
    });
  }

  /** The slowest of the last FRAME_SAMPLES frames; undefined until that many were seen. */
  get frameMs(): number | undefined {
    return this.gaps.length < FRAME_SAMPLES ? undefined : Math.max(...this.gaps);
  }
}
const frameWatch = new FrameWatch();

/**
 * Idle time when the browser offers it (forced after a second only when `force`, i.e. outside a
 * match). Without `requestIdleCallback` (desktop Safari) there is no way to know the main thread is
 * free: one slice per timer, FALLBACK_GAP_MS apart outside a match; in a match only for staged
 * work (`timer`), whose slices never wait for the GPU, STAGED_GAP_MS apart; anything else waits for
 * the match to end (returns false).
 */
export const scheduleIdle: Scheduler = (cb, { force, timer = false }) => {
  if (typeof requestIdleCallback === "function") {
    frameWatch.watch();
    requestIdleCallback(
      (deadline) =>
        cb({
          timeRemaining: () => deadline.timeRemaining(),
          didTimeout: deadline.didTimeout,
          frameMs: frameWatch.frameMs,
        }),
      force ? { timeout: 1000 } : undefined,
    );
    return true;
  }
  if (!force && !timer) return false;
  setTimeout(() => cb(), force ? FALLBACK_GAP_MS : STAGED_GAP_MS);
  return true;
};

/** The app's one icon service. Nothing is created until the first icon is asked for. */
export const thumbnails = new ThumbnailService(
  webglAvailable() ? (kit) => createWebGLBackend(kit) : null,
  () => createRendererKit({ quality: ICON_QUALITY }),
);
