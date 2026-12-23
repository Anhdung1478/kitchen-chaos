import { CHAPTERS, getLevel } from "@kc/game-content";
import { loadLevel, planksAt, type LevelRuntime } from "@kc/game-core";
import {
  buildLevel,
  createLightingRig,
  createRendererKit,
  fitGameCamera,
  type LevelView,
  type LightingRig,
  type RendererKit,
} from "@kc/game-renderer";
import {
  CircleGeometry,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PointLight,
  Scene,
  ShaderMaterial,
  type Object3D,
  type Vector3Tuple,
} from "three";
import { levelLayoutFrom } from "../src/scene/levelLayout";
import { BACKDROP, PICTURE_KIT } from "./settings";

export type ChapterId = (typeof CHAPTERS)[number]["id"];

export const BACKDROP_CHAPTERS: readonly ChapterId[] = CHAPTERS.map((c) => c.id);

type KitchenSettings = (typeof BACKDROP.kitchens)[keyof typeof BACKDROP.kitchens];
/** A chapter without settings of its own is framed and lit like the floating restaurant. */
const KITCHENS: Readonly<Partial<Record<ChapterId, KitchenSettings>>> = BACKDROP.kitchens;

/** Where a lamp hangs, how strong it is, and the size of the soft disc it makes out of focus. */
interface Lamp {
  readonly at: Vector3Tuple;
  readonly colour: number;
  readonly strength: number;
  readonly disc: number;
}

/** Lanterns down both sides and along the back row, a bright one over each serving window, fires. */
function lampsOf(view: LevelView): Lamp[] {
  const { width, height, stations } = view.layout;
  const { lantern, window, fire } = BACKDROP.lamps;
  const lamps: Lamp[] = [];
  // Not in even rows, and not all of one size: lamps, not a border.
  const hang = (x: number, y: number, z: number, size: number): void => {
    lamps.push({ ...lantern, disc: lantern.disc * size, at: [x, y, z] });
  };
  for (const [z, out, size] of [
    [0.16, 0.9, 0.8],
    [0.47, 1.3, 1.1],
    [0.82, 0.8, 0.9],
  ] as const) {
    hang(-out, 1.6, height * z, size);
    hang(width + out, 1.6, height * (z + 0.06), 1.9 - size);
  }
  for (const [x, y, size] of [
    [0.09, 1.9, 1.1],
    [0.33, 1.6, 0.75],
    [0.61, 1.8, 1],
    [0.91, 1.5, 0.85],
  ] as const) {
    hang(width * x, y, -0.6, size);
    hang(width * (1 - x), y - 0.3, height + 0.9, 1.9 - size);
  }
  for (const s of stations) {
    if (s.type === "serving-window") lamps.push({ ...window, at: [s.x + 0.5, 1.7, s.y + 1.1] });
    if (s.type === "stove" || s.type === "grill") {
      lamps.push({ ...fire, at: [s.x + 0.5, 1.3, s.y + 0.6] });
    }
  }
  return lamps;
}

/** The renderer's angles: 0 = east, growing towards larger y (south). */
const ANGLES = { E: 0, S: Math.PI / 2, W: Math.PI, N: -Math.PI / 2 } as const;

/** Turning planks lie as they do when a match begins: the baskets of a chapter are joined by them. */
function layPlanks(view: LevelView, level: LevelRuntime): void {
  const def = level.def.environment.find((m) => m.id === "turning-planks");
  if (def === undefined) return;
  view.setPlanks(
    planksAt(level, def, 0).map((p) => ({
      angle: ANGLES[p.from],
      joined: p.joined,
      warning: false,
    })),
  );
}

/** Turns the kitchen's own light down to night. Water carries its colours itself, no light does. */
function dim(rig: LightingRig, scene: Scene, level: Object3D, own: number, air: string): void {
  const night = new Color(air);
  rig.key.color.set(BACKDROP.moon);
  rig.fill.color.set(BACKDROP.moon);
  rig.key.intensity *= own;
  rig.fill.intensity *= own;
  rig.background.multiply(night);
  if (rig.fog !== null) rig.fog.color.multiply(night);
  scene.background = rig.background;
  scene.fog = rig.fog;
  level.traverse((o) => {
    if (!(o instanceof Mesh) || !(o.material instanceof ShaderMaterial)) return;
    for (const { value } of Object.values(o.material.uniforms)) {
      if (value instanceof Color) value.multiply(night);
    }
  });
}

/** The lamps' light in the kitchen, and the lamps themselves as discs facing the camera. */
function lightLamps(lamps: readonly Lamp[], power: number, camera: OrthographicCamera): Group {
  const group = new Group();
  const circle = new CircleGeometry(1, 32);
  for (const { at, colour, strength, disc } of lamps) {
    const light = new PointLight(colour, strength * power, BACKDROP.lamps.reach);
    light.position.set(...at);
    group.add(light);
    if (disc === 0) continue;
    const glow = new Mesh(
      circle,
      new MeshBasicMaterial({
        color: BACKDROP.lamps.discColour,
        transparent: true,
        opacity: BACKDROP.lamps.discOpacity,
        depthTest: false,
        fog: false,
        toneMapped: false,
      }),
    );
    glow.position.set(...at);
    glow.quaternion.copy(camera.quaternion);
    glow.scale.setScalar(disc);
    group.add(glow);
  }
  return group;
}

/**
 * The kitchen behind the menus of a chapter: its last stage at the angle of the match, empty, held
 * at one moment, at night under warm lamps. The camera takes in BACKDROP.bleed pixels more on every
 * side than the picture keeps, so the blur has something to draw on at the edges.
 */
export function createBackdropStage(chapter: ChapterId): {
  kit: RendererKit;
  scene: Scene;
  camera: OrthographicCamera;
} {
  const stage = CHAPTERS.find((c) => c.id === chapter)?.stages.at(-1);
  if (stage === undefined) throw new Error(`no stage in chapter ${chapter}`);
  const { width, height, bleed } = BACKDROP;
  const { fit, own, air, lamps } = KITCHENS[chapter] ?? BACKDROP.kitchens["floating-restaurant"];
  const kit = createRendererKit({ quality: PICTURE_KIT, reducedMotion: true });
  const level = loadLevel(getLevel(stage), 4);
  const view = buildLevel(kit, levelLayoutFrom(level));
  layPlanks(view, level);
  const rig = createLightingRig(kit, chapter);
  const scene = new Scene();
  scene.add(rig.root, view.root);

  const camera = new OrthographicCamera();
  fitGameCamera(camera, view.bounds, { width, height }, fit);
  camera.left *= 1 + (2 * bleed) / width;
  camera.right *= 1 + (2 * bleed) / width;
  camera.top *= 1 + (2 * bleed) / height;
  camera.bottom *= 1 + (2 * bleed) / height;
  camera.updateProjectionMatrix();
  kit.update(0, camera);
  dim(rig, scene, view.root, own, air);
  scene.add(lightLamps(lampsOf(view), lamps, camera));
  return { kit, scene, camera };
}
