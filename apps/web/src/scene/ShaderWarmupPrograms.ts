// What ShaderWarmup compiles besides the scene's own materials: the shadow pass's depth programs and
// the composer's pass programs. three makes both only in their first draw, which waits for the
// driver to link them; issuing them here lets them compile in the background with the rest.
import {
  BackSide,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  FrontSide,
  Mesh,
  MeshDepthMaterial,
  Object3D,
  OrthographicCamera,
  Scene,
  WebGLRenderTarget,
  type Camera,
  type Light,
  type Material,
  type Side,
  type WebGLRenderer,
} from "three";
import { withSceneToneMapping } from "./sceneToneMapping";

/** The part of the renderer the warm-up uses (a fake in tests). */
export type CompilingRenderer = Pick<
  WebGLRenderer,
  "compile" | "getRenderTarget" | "setRenderTarget" | "toneMapping"
>;

/** Runs `work` with `target` bound (null: none), then restores what was bound. */
export function withTarget(
  gl: CompilingRenderer,
  target: WebGLRenderTarget | null,
  work: () => void,
): void {
  const previous = gl.getRenderTarget();
  try {
    gl.setRenderTarget(target);
    work();
  } finally {
    gl.setRenderTarget(previous);
  }
}

interface Pollable {
  isReady(): boolean;
}
function pollable(program: object): program is Pollable {
  return typeof (program as Partial<Pollable>).isReady === "function";
}

/**
 * Whether every program the renderer has made can be used without the first draw waiting for it.
 * three's `isReady` asks for KHR_parallel_shader_compile's completion status, which never blocks;
 * without the extension it is always true (the first draw then compiles, as it would anyway).
 */
export function programsReady(gl: { info: { programs: readonly object[] | null } }): boolean {
  const list = gl.info.programs;
  if (list === null) return true;
  for (const program of list) if (pollable(program) && !program.isReady()) return false;
  return true;
}

/**
 * Whether three reads the shader logs (`debug.checkShaderErrors`): in development only. Keyed on the
 * mode, not on DEV: the repo's .env sets NODE_ENV=development, which makes DEV true in `vite build`
 * too. Reading a log waits for the GPU, a stall behind every compile in flight at match start; in the
 * e2e `test` mode, where the pages share one software GPU, each read also waits for the other pages'
 * frames (many seconds in all). LinkCheck reports failed links in every mode.
 */
export function shaderLogsWanted(mode: string = import.meta.env.MODE): boolean {
  return mode === "development";
}

const LINK_STATUS = 0x8b82;

/** What LinkCheck reads of a renderer's context. */
interface LinkReadable {
  getProgramParameter(program: never, pname: number): unknown;
  getProgramInfoLog(program: never): string | null;
}
function linkReadable(context: object): context is LinkReadable {
  const c = context as Partial<LinkReadable>;
  return typeof c.getProgramParameter === "function" && typeof c.getProgramInfoLog === "function";
}

/** The part of three's WebGLProgram LinkCheck reads. */
interface CheckedProgram {
  program: unknown;
  name?: string;
  type?: string;
}

/**
 * Reads each program's link status once its compile has finished (then the read no longer waits for
 * the driver) and reports every failure on the console, with the program's name and material type.
 * Outside development three does not read the logs (shaderLogsWanted), so a failed link would be
 * silent: a blank kitchen or missing meshes. Where three reads them it reports the failure itself;
 * this then only counts it. `failed` is what the debug hook shows.
 */
export class LinkCheck {
  private readonly checked = new WeakSet<object>();
  private lastCount = -1;
  private lastProgram: object | undefined = undefined;
  private pending = false;
  failed = 0;

  /** Checks the programs not checked yet. Returns the failures found by this call. */
  run(gl: {
    info: { programs: readonly object[] | null };
    getContext(): object;
    debug?: { checkShaderErrors: boolean };
  }): number {
    const list = gl.info.programs;
    if (list === null) return 0;
    const last = list[list.length - 1];
    if (!this.pending && list.length === this.lastCount && last === this.lastProgram) return 0;
    const context = gl.getContext();
    if (!linkReadable(context)) return 0;
    this.pending = false;
    let found = 0;
    for (const program of list) {
      if (this.checked.has(program)) continue;
      if (pollable(program) && !program.isReady()) {
        this.pending = true;
        continue;
      }
      this.checked.add(program);
      const p = program as CheckedProgram;
      if (context.getProgramParameter(p.program as never, LINK_STATUS) !== false) continue;
      found += 1;
      if (gl.debug?.checkShaderErrors !== true) {
        console.error(
          `THREE.WebGLProgram: shader program failed to link (${p.name || "unnamed"}, ${p.type ?? "unknown type"})`,
          context.getProgramInfoLog(p.program as never) ?? "",
        );
      }
    }
    this.lastCount = list.length;
    this.lastProgram = last;
    this.failed += found;
    return found;
  }
}

type Drawable = Object3D & { material: Material | Material[] };
function isDrawable(o: Object3D): o is Drawable {
  const flags = o as Partial<{ isMesh: boolean; isLine: boolean; isPoints: boolean }>;
  return flags.isMesh === true || flags.isLine === true || flags.isPoints === true;
}

/**
 * Stand-ins for the shadow pass's depth material. three draws every shadow caster with one shared
 * MeshDepthMaterial that takes the caster's side (flipped: front-face materials cast from their back
 * faces), alpha test, maps and displacement; its programs differ by those and by the caster itself
 * (instanced, instance colours, skinned). Which side the shared material compiles with depends on
 * the draw order, so every side is compiled (a few small extra programs at most).
 */
export class ShadowDepthStandIns {
  private readonly made = new Map<string, MeshDepthMaterial>();

  /** The stand-in for a caster drawn with `material`, on `side`. */
  for(material: Material, side: Side): MeshDepthMaterial {
    const key = `${material.uuid}:${side}`;
    let standIn = this.made.get(key);
    if (standIn === undefined) {
      standIn = new MeshDepthMaterial();
      const source = material as Partial<MeshDepthMaterial>;
      standIn.side = side;
      standIn.alphaTest = material.alphaToCoverage ? 0.5 : material.alphaTest;
      standIn.map = source.map ?? null;
      standIn.alphaMap = source.alphaMap ?? null;
      standIn.displacementMap = source.displacementMap ?? null;
      standIn.displacementScale = source.displacementScale ?? 1;
      standIn.displacementBias = source.displacementBias ?? 0;
      this.made.set(key, standIn);
    }
    return standIn;
  }

  get size(): number {
    return this.made.size;
  }

  /**
   * Frees the stand-ins. three counts each program's users (`usedTimes`) and deletes the program
   * when the count reaches zero: freed before the shadow pass has drawn (its own depth materials then
   * become users too), a stand-in would take its programs with it. Freed once the canvas goes.
   * The depth keys these stand-ins produce were checked against three r187 (WebGLShadowMap, WebGLPrograms).
   */
  dispose(): void {
    for (const m of this.made.values()) m.dispose();
    this.made.clear();
  }
}

const SIDES: readonly Side[] = [FrontSide, BackSide, DoubleSide];

/**
 * Compiles the shadow pass's depth programs for every caster in `scene`: each caster's material is
 * swapped for its depth stand-in for the length of one synchronous compile call per side, with a
 * render target bound (the shadow map is one), then put back. Nothing draws in between.
 *
 * The shadow pass draws with the scene's lights (as last set up: by the scene's own compile, just
 * before this one) but with no scene, so no fog enters its keys. So the call compiles a root that
 * yields only the casters (compiling the real scene would also make every other material again,
 * keyed for a target) against a stand-in scene that holds no fog and shows the real scene's lights.
 */
export function compileShadowDepth(
  gl: CompilingRenderer,
  scene: Object3D,
  camera: Camera,
  standIns: ShadowDepthStandIns,
  target: WebGLRenderTarget,
): void {
  const casters: Drawable[] = [];
  scene.traverse((o) => {
    if (o.castShadow && isDrawable(o)) casters.push(o);
  });
  if (casters.length === 0) return;
  const originals = casters.map((c) => c.material);
  const root = new Object3D();
  root.traverse = (visit) => {
    for (const c of casters) visit(c);
  };
  root.traverseVisible = () => undefined;
  const lightsOnly = new Scene();
  lightsOnly.traverseVisible = (visit) => {
    scene.traverseVisible((o) => {
      if ((o as Partial<Light>).isLight === true) visit(o);
    });
  };
  withTarget(gl, target, () => {
    try {
      for (const side of SIDES) {
        casters.forEach((c, i) => {
          const m = originals[i] as Material | Material[];
          c.material = Array.isArray(m)
            ? m.map((x) => standIns.for(x, side))
            : standIns.for(m, side);
        });
        gl.compile(root, camera, lightsOnly);
      }
    } finally {
      casters.forEach((c, i) => {
        c.material = originals[i] as Material | Material[];
      });
    }
  });
}

/**
 * Compiles the scene as the composer draws it: whole, by SceneRenderPass, and what is transparent
 * once more, by the ambient occlusion into a buffer of its own that is not tone mapped.
 */
export function compileComposedScene(
  gl: CompilingRenderer,
  scene: Scene,
  camera: Camera,
  target: WebGLRenderTarget,
): void {
  const transparent: Drawable[] = [];
  scene.traverse((o) => {
    if (isDrawable(o) && [o.material].flat().some((m) => m.transparent)) transparent.push(o);
  });
  withTarget(gl, target, () => {
    withSceneToneMapping(gl, target, () => gl.compile(scene, camera));
    if (transparent.length === 0) return;
    const root = new Object3D();
    root.traverse = (visit) => transparent.forEach(visit);
    root.traverseVisible = () => undefined;
    gl.compile(root, camera, scene);
  });
}

interface PassLike {
  renderToScreen?: boolean;
}

/** Fields never walked into: scenes and other objects (the main scene among them), renderers, targets and textures. */
function skipped(value: object): boolean {
  const v = value as Partial<
    Record<"isObject3D" | "isWebGLRenderer" | "isRenderTarget" | "isTexture" | "isScene", boolean>
  >;
  return (
    v.isObject3D === true ||
    v.isWebGLRenderer === true ||
    v.isRenderTarget === true ||
    v.isTexture === true ||
    v.isScene === true
  );
}

function isMaterial(value: object): value is Material {
  return (value as Partial<Material>).isMaterial === true;
}
function isMesh(value: object): value is Mesh {
  return (value as Partial<Mesh>).isMesh === true;
}

export interface PassMaterial {
  material: Material;
  /** The pass draws to the screen (no target bound), not into a buffer. */
  toScreen: boolean;
}

/**
 * The materials of a composer's passes, found in their fields (a pass's full-screen mesh, an
 * effect's own quads and spare materials), a few levels deep. Each is marked with whether its pass
 * draws to the screen, which changes its program.
 */
export function composerMaterials(composer: { passes: readonly object[] }): PassMaterial[] {
  const found = new Map<Material, boolean>();
  const seen = new Set<object>();
  const walk = (value: unknown, depth: number, toScreen: boolean): void => {
    if (typeof value !== "object" || value === null || seen.has(value)) return;
    seen.add(value);
    if (isMesh(value)) {
      const m = value.material;
      for (const x of Array.isArray(m) ? m : [m]) found.set(x, (found.get(x) ?? false) || toScreen);
      return;
    }
    if (isMaterial(value)) {
      found.set(value, (found.get(value) ?? false) || toScreen);
      return;
    }
    if (skipped(value) || depth === 0) return;
    const items: unknown[] = Array.isArray(value) ? value : Object.values(value);
    for (const item of items) walk(item, depth - 1, toScreen);
  };
  for (const pass of composer.passes) {
    // The pass's own full-screen mesh is its `screen`; postprocessing keeps it in `pass.scene` too.
    const screen = (pass as { screen?: unknown }).screen;
    const toScreen = (pass as PassLike).renderToScreen === true;
    walk(screen, 1, toScreen);
    walk(pass, 3, toScreen);
  }
  return [...found].map(([material, toScreen]) => ({ material, toScreen }));
}

/** A full-screen triangle with the attributes the passes' own geometry has (position and uv). */
function fullScreenGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  g.setAttribute("uv", new Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  return g;
}

/**
 * Compiles every composer pass material on a full-screen triangle, as its pass draws it: into a
 * buffer (a target bound), and also to the screen for the pass that draws there. Returns the
 * geometry to free once the canvas goes.
 */
export function compileComposer(
  gl: CompilingRenderer,
  composer: { passes: readonly object[] },
  target: WebGLRenderTarget,
): BufferGeometry {
  const geometry = fullScreenGeometry();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mesh = new Mesh(geometry);
  for (const { material, toScreen } of composerMaterials(composer)) {
    mesh.material = material;
    withTarget(gl, target, () => gl.compile(mesh, camera));
    if (toScreen) withTarget(gl, null, () => gl.compile(mesh, camera));
  }
  return geometry;
}
