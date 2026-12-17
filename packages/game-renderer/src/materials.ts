import { Color, MeshBasicMaterial, MeshStandardMaterial, type Material } from "three";
import { SHADOW_COLOR } from "./style/palette.js";
import { MATERIAL_SETTINGS } from "./style/proportions.js";

export interface MaterialStats {
  readonly created: number;
  readonly disposed: number;
}

export interface MaterialLibrary {
  /** vertexColors, roughness 0.82, metalness 0. Most surfaces. */
  readonly matte: MeshStandardMaterial;
  /** vertexColors, roughness 0.35. Cooked food, enamel, glaze. */
  readonly glossy: MeshStandardMaterial;
  /** vertexColors, roughness 0.45, metalness 0.2. Steel without an env map. */
  readonly satin: MeshStandardMaterial;
  /** vertexColors, roughness 0.12. Broth, curry, oil, water surfaces. */
  readonly liquid: MeshStandardMaterial;
  /** vertexColors, transparent, opacity 0.55, depthWrite false. Sink water, glass. */
  readonly translucent: MeshStandardMaterial;
  /** MeshBasicMaterial, vertexColors, toneMapped false. Bulbs, glow, burner and coal heat, badges. */
  readonly unlit: MeshBasicMaterial;
  /** Black, transparent, opacity 0.28, depthWrite false. Contact shadow discs. */
  readonly shadowBlob: MeshBasicMaterial;
  /** A named singleton made on first use. The same name always returns the same instance. */
  custom<T extends Material>(name: string, create: () => T): T;
  /** Shared time uniform (seconds). Shader materials read it. */
  readonly time: { value: number };
  stats(): MaterialStats;
  dispose(): void;
}

export function createMaterialLibrary(): MaterialLibrary {
  const all: Material[] = [];
  const customs = new Map<string, Material>();
  let disposed = 0;
  let isDisposed = false;

  const register = <T extends Material>(name: string, material: T): T => {
    material.name = name;
    all.push(material);
    return material;
  };
  const standard = (
    name: string,
    s: { roughness: number; metalness: number; opacity?: number },
  ): MeshStandardMaterial => {
    const translucent = s.opacity !== undefined;
    return register(
      name,
      new MeshStandardMaterial({
        vertexColors: true,
        roughness: s.roughness,
        metalness: s.metalness,
        ...(translucent ? { transparent: true, opacity: s.opacity, depthWrite: false } : {}),
      }),
    );
  };

  const matte = standard("matte", MATERIAL_SETTINGS.matte);
  const glossy = standard("glossy", MATERIAL_SETTINGS.glossy);
  const satin = standard("satin", MATERIAL_SETTINGS.satin);
  const liquid = standard("liquid", MATERIAL_SETTINGS.liquid);
  const translucent = standard("translucent", MATERIAL_SETTINGS.translucent);
  const unlit = register("unlit", new MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  const shadowBlob = register(
    "shadowBlob",
    new MeshBasicMaterial({
      color: new Color(SHADOW_COLOR),
      transparent: true,
      opacity: MATERIAL_SETTINGS.shadowBlob.opacity,
      depthWrite: false,
    }),
  );

  return {
    matte,
    glossy,
    satin,
    liquid,
    translucent,
    unlit,
    shadowBlob,
    time: { value: 0 },
    custom<T extends Material>(name: string, create: () => T): T {
      if (isDisposed) throw new Error(`MaterialLibrary: custom("${name}") after dispose()`);
      const existing = customs.get(name);
      if (existing) return existing as T;
      const made = register(name, create());
      customs.set(name, made);
      return made;
    },
    stats: () => ({ created: all.length, disposed }),
    dispose() {
      if (isDisposed) return;
      isDisposed = true;
      for (const material of all) {
        material.dispose();
        disposed += 1;
      }
    },
  };
}

/**
 * The variant of a library material for an `InstancedMesh`: three.js compiles a different program for instanced
 * draws (and again when the mesh has per-instance colours), so a material drawn by both plain and instanced meshes
 * makes the renderer re-resolve its program every time the draw order alternates (`getParameters` / `getProgram`
 * on every frame). Instanced meshes take their own clone: one per base material and colour mode, made on first use.
 * For library materials only: the clone is a snapshot (it does not follow later changes to the base), and the cache
 * key is the base's name, so two different bases with one name would share a clone.
 */
export function instancedMaterial<T extends Material>(
  materials: MaterialLibrary,
  base: T,
  withColor = false,
): T {
  return materials.custom(
    `${base.name}|instanced${withColor ? "-color" : ""}`,
    () => base.clone() as T,
  );
}
