import { createHash } from "node:crypto";
import { createIconStage, createRendererKit, RENDER_SETTINGS } from "@kc/game-renderer";
import {
  Color,
  DataTexture,
  DirectionalLight,
  InstancedMesh,
  Light,
  Mesh,
  Points,
  REVISION,
  ShaderMaterial,
  Texture,
  Vector2,
  Vector3,
  Vector4,
  type Camera,
  type Object3D,
  type Scene,
} from "three";
import { BACKDROP_CHAPTERS, createBackdropStage } from "./backdrop";
import { createKitchenStage } from "./kitchen";
import { PICTURE_KIT } from "./settings";
import { createTitleStage } from "./title";
import type { SheetPlan } from "./keys";

/**
 * What one picture is drawn from, in short: a hash of all that is exact (what there is, switches,
 * counts) and two weighted sums over every number (places, normals, colours, settings). The numbers
 * are not hashed: machines may differ in the last bit of a sine, and any rounding has an edge where
 * that bit decides. In a sum it stays far below TOLERANCE, while one corner moved by a millimetre
 * does not.
 */
export type Fingerprint = readonly [exact: string, sumA: number, sumB: number];

const TOLERANCE = 1e-4;

export function sameFingerprint(a: Fingerprint | undefined, b: Fingerprint | undefined): boolean {
  if (a === undefined || b === undefined) return false;
  return a[0] === b[0] && Math.abs(a[1] - b[1]) < TOLERANCE && Math.abs(a[2] - b[2]) < TOLERANCE;
}

class Fingerprinter {
  private readonly hash = createHash("sha256");
  private sums = [0, 0];
  private seed = 1;

  text(value: string): void {
    this.hash.update(`${value};`);
  }

  numbers(name: string, values: ArrayLike<number>): void {
    this.text(`${name}[${values.length}]`);
    for (let i = 0; i < values.length; i += 1) {
      const value = values[i] ?? 0;
      if (!Number.isFinite(value)) throw new Error(`a fingerprint cannot add up ${name}: ${value}`);
      this.sums[0] = (this.sums[0] ?? 0) + value * this.weight();
      this.sums[1] = (this.sums[1] ?? 0) + value * this.weight();
    }
  }

  /** The next of a fixed row of weights, all of a size from 0.5 to 1.5 and of either sign. */
  private weight(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    const size = 0.5 + (this.seed >>> 8) / 2 ** 24;
    return (this.seed & 0x80) === 0 ? size : -size;
  }

  result(): Fingerprint {
    const round = (sum = 0): number => Number(sum.toFixed(6));
    return [this.hash.digest("hex").slice(0, 16), round(this.sums[0]), round(this.sums[1])];
  }
}

/** Bookkeeping of three.js that never changes how a material looks, and ids that differ every run. */
const NOT_LOOK = new Set(["uuid", "id", "version", "needsUpdate", "name"]);

/** What a shader is given besides its code: numbers, vectors, colours and textures made of data. */
function printUniform(print: Fingerprinter, name: string, value: unknown): void {
  if (typeof value === "number") print.numbers(name, [value]);
  else if (value === null || typeof value === "boolean") print.text(`${name}=${value}`);
  else if (value instanceof DataTexture) {
    const { data, width, height } = value.image;
    print.text(`${name} ${width}x${height}`);
    print.numbers(name, data ?? []);
  } else if (
    value instanceof Color ||
    value instanceof Vector2 ||
    value instanceof Vector3 ||
    value instanceof Vector4
  ) {
    print.numbers(name, value.toArray());
  } else if (Array.isArray(value)) {
    print.text(`${name} of ${value.length}`);
    value.forEach((item, i) => printUniform(print, `${name}[${i}]`, item));
  } else
    throw new Error(`a fingerprint cannot see into uniform ${name}: teach fingerprint.ts first`);
}

function printUniforms(print: Fingerprinter, material: ShaderMaterial): void {
  for (const name of Object.keys(material.uniforms).sort()) {
    printUniform(print, name, material.uniforms[name]?.value);
  }
}

/** Every plain setting of a material or light: numbers, switches, texts and colours. */
function printSettings(print: Fingerprinter, object: object): void {
  for (const [name, value] of Object.entries(object).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (NOT_LOOK.has(name.replace(/^_+/, ""))) continue;
    if (value instanceof Texture) {
      throw new Error(
        `a fingerprint cannot see into textures (${name}): teach fingerprint.ts first`,
      );
    }
    if (typeof value === "number") print.numbers(name, [value]);
    else if (typeof value === "boolean" || typeof value === "string")
      print.text(`${name}=${value}`);
    else if (value instanceof Color) print.numbers(name, value.toArray());
  }
}

/**
 * All the picture camera sees: shapes, places, colours, materials and lights; `shadows` where the
 * picture is drawn with them.
 */
function printScene(print: Fingerprinter, root: Object3D, shadows = false): void {
  root.updateMatrixWorld(true);
  root.traverseVisible((o) => {
    print.text(o.type);
    print.numbers("place", o.matrixWorld.elements);
    // See-through parts lie over one another in this order.
    print.numbers("order", [o.renderOrder]);
    if (o instanceof Light) printSettings(print, o);
    if (o instanceof DirectionalLight) {
      print.numbers("target", o.target.matrixWorld.elements);
      if (o.castShadow && !shadows) throw new Error("this picture is drawn without shadows");
      if (o.castShadow) {
        const { mapSize, bias, normalBias, radius, camera } = o.shadow;
        print.numbers("shadow", [...mapSize.toArray(), bias, normalBias, radius]);
        print.numbers("shadow lens", camera.projectionMatrix.elements);
      }
    }
    if (!(o instanceof Mesh || o instanceof Points)) return;
    if (shadows) print.text(`casts ${o.castShadow} takes ${o.receiveShadow}`);
    if (o instanceof InstancedMesh) {
      print.numbers("instances", o.instanceMatrix.array.slice(0, o.count * 16));
      if (o.instanceColor !== null) print.numbers("tints", o.instanceColor.array);
    }
    const geometry = (o as Mesh).geometry;
    for (const name of Object.keys(geometry.attributes).sort()) {
      const attribute = geometry.getAttribute(name);
      print.numbers(name, attribute.array);
    }
    if (geometry.index !== null) print.text(`index ${geometry.index.array.join()}`);
    // Which part of the shape is drawn, and with which material.
    const { drawRange, groups } = geometry;
    print.text(`range ${drawRange.start} ${drawRange.count}`);
    print.text(`groups ${JSON.stringify(groups)}`);
    for (const material of [(o as Mesh).material].flat()) {
      printSettings(print, material);
      if (material instanceof ShaderMaterial) printUniforms(print, material);
    }
  });
}

/** The fingerprint of one thing as the camera would see it. */
export function sceneFingerprint(root: Object3D): Fingerprint {
  const print = new Fingerprinter();
  printScene(print, root);
  return print.result();
}

function printCamera(print: Fingerprinter, camera: Camera): void {
  camera.updateMatrixWorld(true);
  print.numbers("camera", camera.matrixWorld.elements);
  print.numbers("lens", camera.projectionMatrix.elements);
}

/** What lies behind everything in the scene, and the haze over it. */
function printAir(print: Fingerprinter, { background, fog }: Scene): void {
  if (background instanceof Color) print.numbers("background", background.toArray());
  else if (background !== null) throw new Error("a fingerprint knows plain backgrounds only");
  if (fog !== null) printSettings(print, fog);
}

/** The files in this folder that decide how a picture is drawn from its scene. */
export const DRAWING_CODE = ["draw.ts", "settings.ts"];
/** The same for the title picture, which is drawn by itself. */
export const TITLE_DRAWING_CODE = ["draw-title.ts", "title-settings.ts"];
/** The same for the kitchens in the lobby. */
export const KITCHEN_DRAWING_CODE = ["draw-kitchen.ts", "kitchen-settings.ts"];

/**
 * One fingerprint per picture, from what is drawn (the built model, the picture camera and lights,
 * the drawing settings), not from the pixels: it needs no GPU and is the same on every machine.
 */
export function fingerprints(plans: readonly SheetPlan[]): Record<string, Fingerprint> {
  const kit = createRendererKit({ quality: PICTURE_KIT });
  const stage = createIconStage(kit);
  const out: Record<string, Fingerprint> = {};
  for (const { cell, keys } of plans) {
    for (const key of keys) {
      const print = new Fingerprinter();
      print.text(JSON.stringify([REVISION, cell, RENDER_SETTINGS]));
      stage.frame(kit.registry.createSync(key));
      printScene(print, stage.scene);
      printCamera(print, stage.camera);
      out[key] = print.result();
    }
  }
  kit.dispose();
  return out;
}

/** One fingerprint per chapter: its kitchen as the lobby's picture shows it. */
export function kitchenFingerprints(): Record<string, Fingerprint> {
  const out: Record<string, Fingerprint> = {};
  for (const chapter of BACKDROP_CHAPTERS) {
    const print = new Fingerprinter();
    print.text(JSON.stringify([REVISION, RENDER_SETTINGS]));
    const { kit, scene, camera } = createKitchenStage(chapter);
    printScene(print, scene, true);
    printAir(print, scene);
    printCamera(print, camera);
    out[chapter] = print.result();
    kit.dispose();
  }
  return out;
}

/** One fingerprint per chapter: its kitchen as the backdrop shows it. */
export function backdropFingerprints(): Record<string, Fingerprint> {
  const out: Record<string, Fingerprint> = {};
  for (const chapter of BACKDROP_CHAPTERS) {
    const print = new Fingerprinter();
    print.text(JSON.stringify([REVISION, RENDER_SETTINGS]));
    const { kit, scene, camera } = createBackdropStage(chapter);
    printScene(print, scene);
    printAir(print, scene);
    printCamera(print, camera);
    out[chapter] = print.result();
    kit.dispose();
  }
  return out;
}

/** The fingerprint of the title picture's scene. */
export function titleFingerprint(): Fingerprint {
  const print = new Fingerprinter();
  print.text(JSON.stringify([REVISION, RENDER_SETTINGS]));
  const { kit, scene, camera } = createTitleStage();
  printScene(print, scene, true);
  printAir(print, scene);
  printCamera(print, camera);
  kit.dispose();
  return print.result();
}

/** The fingerprint of a finished file: a sheet that was not made together with the list is noticed. */
export function fileFingerprint(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex").slice(0, 16);
}

/** The fingerprint of source code, the same whatever line endings it was checked out with. */
export function codeFingerprint(text: string): string {
  return fileFingerprint(Buffer.from(text.replaceAll("\r\n", "\n")));
}
