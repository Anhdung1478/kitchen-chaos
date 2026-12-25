import { hostConsole } from "./host-console";
import { Group, type Object3D } from "three";
import {
  fallbackKeys,
  parseModelKey,
  type IngredientId,
  type LevelTheme,
  type ModelKey,
  type ParsedModelKey,
} from "./keys";
import { getModelMeta, setModelMeta } from "./meta";
import type { RendererKit } from "./kit";
import { DEFAULT_ANCHORS } from "./style/proportions";
import type { LevelLayout } from "./types";

/** A side of a model as it faces: its front is +z, its right +x. */
export type ModelSide = "front" | "right" | "back" | "left";

export interface ModelVariant {
  /** Default "starter-kitchen"; stations, tiles, env. */
  readonly theme?: LevelTheme;
  /** Crate contents. */
  readonly ingredient?: IngredientId;
  /** Env models. */
  readonly layout?: LevelLayout;
  /** The sink and the dish rack: the side, as the model faces, on which the other one stands. */
  readonly joined?: ModelSide;
}

export interface ResolvedVariant {
  readonly theme: LevelTheme;
  readonly ingredient: IngredientId | null;
  readonly layout: LevelLayout | null;
  readonly joined: ModelSide | null;
}

export interface ModelContext {
  /** The resolved key whose factory is running. */
  readonly key: ModelKey;
  readonly parsed: ParsedModelKey;
  readonly variant: ResolvedVariant;
  /** Materials, geometries and the registry, for composing models. */
  readonly kit: RendererKit;
}

/** May be async, so a GLTF loader can register under the same keys later without callers changing. */
export type ModelFactory = (ctx: ModelContext) => Object3D | Promise<Object3D>;

export interface RegisterOptions {
  /** Default false: registering an existing key throws. */
  readonly replace?: boolean;
  /**
   * "template" (default): build once per (key, theme, ingredient, joined side), then clone; clones share geometry and materials.
   * "fresh": call the factory every time (chefs, envs, anything with per-instance runtime state).
   */
  readonly mode?: "template" | "fresh";
}

export class UnknownModelKeyError extends Error {
  readonly key: string;
  constructor(key: string) {
    super(`unknown model key ${key}`);
    this.name = "UnknownModelKeyError";
    this.key = key;
  }
}

export class ModelNotReadyError extends Error {
  readonly key: string;
  constructor(key: string) {
    super(`model ${key} is not ready: preload it first`);
    this.name = "ModelNotReadyError";
    this.key = key;
  }
}

export interface ModelRegistry {
  /** Throws UnknownModelKeyError if parseModelKey(key) is null. */
  register(key: ModelKey, factory: ModelFactory, options?: RegisterOptions): void;
  has(key: ModelKey): boolean;
  keys(): readonly ModelKey[];
  /** First of the fallback keys that is registered, else null. */
  resolve(key: ModelKey): ModelKey | null;
  /**
   * Materials and geometry are shared between all instances of a key: callers must never mutate or dispose them.
   * Per-instance state lives in child meshes' visibility and transforms (dynamic parts), never in shared resources.
   * Throws after the kit is disposed.
   * A key with no look never throws when the registry has a blockout. A well-formed key gets a blockout model. A key
   * that does not parse gets an empty placeholder with `blockout: true` and `family: "env"`.
   *
   * Synchronous when the factory is synchronous or the template is preloaded; otherwise a Promise.
   * A key with no look never throws when the registry has a blockout: it gets the blockout (and a dev warning).
   */
  create(key: ModelKey, variant?: ModelVariant): Object3D | Promise<Object3D>;
  /** Throws ModelNotReadyError if only an async factory exists and it was not preloaded. */
  createSync(key: ModelKey, variant?: ModelVariant): Object3D;
  /** Runs async "template" factories ahead of time so createSync works. */
  preload(keys: Iterable<ModelKey>, variant?: ModelVariant): Promise<void>;
  isBlockout(key: ModelKey): boolean;
  clearTemplates(): void;
}

export interface ModelRegistryOptions {
  /** Whether a miss warns. Default: decided from NODE_ENV, else from Vite's import.meta.env.DEV. Tests force both modes. */
  readonly development?: boolean;
  /** The stand-in for every key that has no look. Without it such a key throws UnknownModelKeyError. */
  readonly blockout?: ModelFactory;
}

interface Entry {
  readonly factory: ModelFactory;
  readonly mode: "template" | "fresh";
}

const isPromise = (value: Object3D | Promise<Object3D>): value is Promise<Object3D> =>
  value instanceof Promise;

function isDevelopment(): boolean {
  const env = (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env;
  if (env?.NODE_ENV !== undefined) return env.NODE_ENV !== "production";
  // Written literally: Vite only injects import.meta.env where the source contains exactly this.
  return import.meta.env?.DEV === true;
}

/**
 * An invisible stand-in for a key that cannot even be parsed. ModelMeta.family has no "unknown" member and the public
 * types stay as planned, so it claims "env": an empty group with a zero footprint, which is what env models may be.
 * blockout is true, so a test for a real model rejects it.
 */
function placeholder(key: ModelKey): Object3D {
  const group = new Group();
  setModelMeta(group, {
    key,
    family: "env",
    blockout: true,
    anchors: {},
    footprint: [0, 0],
  });
  return group;
}

export function createModelRegistry(
  getKit: () => RendererKit,
  options: ModelRegistryOptions = {},
): ModelRegistry {
  const { blockout } = options;
  const development = (): boolean => options.development ?? isDevelopment();
  const assertLive = (): void => {
    if (getKit().disposed)
      throw new Error("ModelRegistry: used after its RendererKit was disposed");
  };
  const entries = new Map<ModelKey, Entry>();
  const templates = new Map<string, Object3D | Promise<Object3D>>();
  const warned = new Set<ModelKey>();

  const resolve = (key: ModelKey): ModelKey | null =>
    fallbackKeys(key).find((candidate) => entries.has(candidate)) ?? null;

  const dropTemplates = (key: ModelKey): void => {
    for (const templateKey of [...templates.keys()]) {
      if (templateKey.startsWith(`${key}|`)) templates.delete(templateKey);
    }
  };

  const finish = (object: Object3D, key: ModelKey, parsed: ParsedModelKey | null): Object3D => {
    const meta = getModelMeta(object);
    setModelMeta(object, {
      blockout: false,
      anchors: parsed ? DEFAULT_ANCHORS[parsed.family] : {},
      footprint: [0.5, 0.5],
      family: parsed?.family ?? "env",
      ...meta,
      key,
    });
    return object;
  };

  const build = (
    requested: ModelKey,
    resolved: ModelKey,
    entry: Entry,
    variant: ModelVariant | undefined,
  ): Object3D | Promise<Object3D> => {
    const parsed = parseModelKey(resolved);
    if (parsed === null) return placeholder(requested);
    const resolvedVariant: ResolvedVariant = {
      theme: variant?.theme ?? "starter-kitchen",
      ingredient: variant?.ingredient ?? null,
      layout: variant?.layout ?? null,
      joined: variant?.joined ?? null,
    };
    const ctx: ModelContext = { key: resolved, parsed, variant: resolvedVariant, kit: getKit() };
    const complete = (object: Object3D): Object3D => finish(object, requested, parsed);
    if (entry.mode === "fresh") {
      const made = entry.factory(ctx);
      return isPromise(made) ? made.then(complete) : complete(made);
    }
    const templateKey = `${resolved}|${resolvedVariant.theme}|${resolvedVariant.ingredient ?? "-"}|${resolvedVariant.joined ?? "-"}`;
    const cached = templates.get(templateKey);
    if (cached !== undefined) {
      return isPromise(cached)
        ? cached.then((t) => complete(t.clone(true)))
        : complete(cached.clone(true));
    }
    const made = entry.factory(ctx);
    if (!isPromise(made)) {
      templates.set(templateKey, made);
      return complete(made.clone(true));
    }
    const pending = made.then(
      (template) => {
        assertLive();
        if (templates.get(templateKey) === pending) templates.set(templateKey, template);
        return template;
      },
      (error: unknown) => {
        if (templates.get(templateKey) === pending) templates.delete(templateKey);
        throw error;
      },
    );
    templates.set(templateKey, pending);
    return pending.then((template) => complete(template.clone(true)));
  };

  const create = (key: ModelKey, variant?: ModelVariant): Object3D | Promise<Object3D> => {
    assertLive();
    const resolved = resolve(key);
    if (resolved !== null) {
      const entry = entries.get(resolved);
      if (entry !== undefined) return build(key, resolved, entry, variant);
    }
    if (blockout === undefined) throw new UnknownModelKeyError(key);
    if (development() && !warned.has(key)) {
      warned.add(key);
      hostConsole.warn(`[game-renderer] no model for key "${key}": using a blockout`);
    }
    return build(key, key, { factory: blockout, mode: "template" }, variant);
  };

  return {
    register(key, factory, registerOptions = {}) {
      if (parseModelKey(key) === null) throw new UnknownModelKeyError(key);
      if (entries.has(key) && registerOptions.replace !== true) {
        throw new Error(`duplicate model key ${key}`);
      }
      entries.set(key, { factory, mode: registerOptions.mode ?? "template" });
      dropTemplates(key);
    },
    has: (key) => entries.has(key),
    keys: () => [...entries.keys()],
    resolve,
    create,
    createSync(key, variant) {
      const result = create(key, variant);
      if (isPromise(result)) {
        // The promise stays cached, so a later preload finishes it; keep a rejection from going unhandled.
        result.catch(() => undefined);
        throw new ModelNotReadyError(key);
      }
      return result;
    },
    async preload(keys, variant) {
      assertLive();
      for (const key of keys) await create(key, variant);
    },
    isBlockout(key) {
      const resolved = resolve(key);
      if (resolved === null) return blockout !== undefined;
      return blockout !== undefined && entries.get(resolved)?.factory === blockout;
    },
    clearTemplates: () => templates.clear(),
  };
}
