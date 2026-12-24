import {
  buildLevel,
  createChef,
  createLightingRig,
  createRendererKit,
  layoutFromAscii,
  LEVEL_FIXTURES,
  type LevelView,
  type RendererKit,
} from "@kc/game-renderer";
import {
  Color,
  InstancedMesh,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  PointLight,
  Scene,
  Vector3,
  type Object3D,
} from "three";
import {
  createHalos,
  createSky,
  createSquare,
  createSteam,
  createTown,
  type Lamp,
} from "./title-parts";
import { TITLE, type TitleChef } from "./title-settings";

/** What of the market the picture replaces with its own: the town, the moon and the ground. */
const BEHIND = -4.4;

/** Drops the triangles of a merged mesh that `drop` picks by their middle. */
function cut(mesh: Mesh, drop: (x: number, y: number, z: number) => boolean): void {
  const old = mesh.geometry.index === null ? mesh.geometry : mesh.geometry.toNonIndexed();
  const at = old.getAttribute("position");
  const kept: number[] = [];
  for (let i = 0; i < at.count; i += 3) {
    const middle = (axis: "getX" | "getY" | "getZ"): number =>
      (at[axis](i) + at[axis](i + 1) + at[axis](i + 2)) / 3;
    if (!drop(middle("getX"), middle("getY"), middle("getZ"))) kept.push(i, i + 1, i + 2);
  }
  const geometry = old.clone();
  geometry.setIndex(kept);
  mesh.geometry = geometry;
}

const solid = (root: Object3D): void =>
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.castShadow = true;
    o.receiveShadow = true;
  });

/** Gives every corner of one colour another. */
function repaint(mesh: Mesh, from: Color, to: Color): void {
  const colours = mesh.geometry.getAttribute("color");
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.004;
  for (let i = 0; i < colours.count; i += 1) {
    if (!near(colours.getX(i), from.r)) continue;
    if (!near(colours.getY(i), from.g) || !near(colours.getZ(i), from.b)) continue;
    colours.setXYZ(i, to.r, to.g, to.b);
  }
}

function stationAt(view: LevelView, x: number, y: number): number {
  const station = view.layout.stations.find((s) => s.x === x && s.y === y);
  if (station === undefined) throw new Error(`no station at ${x}, ${y} of the market`);
  return station.id;
}

/** One of the market's sets of equal things. */
function setOf(view: LevelView, name: string): InstancedMesh {
  const found = view.root.getObjectByName(name);
  if (!(found instanceof InstancedMesh)) throw new Error(`the market has no ${name}`);
  return found;
}

/** Shrinks those of a set to nothing that `drop` picks by their place. */
function thin(set: InstancedMesh, drop: (at: Vector3) => boolean): void {
  const matrix = new Matrix4();
  for (let i = 0; i < set.count; i += 1) {
    set.getMatrixAt(i, matrix);
    if (drop(new Vector3().setFromMatrixPosition(matrix)))
      set.setMatrixAt(i, matrix.makeScale(0, 0, 0));
  }
}

/** Takes out what the picture has better, and what would stand behind the menu. */
function clear(view: LevelView): void {
  const end = view.layout.width + 0.4;
  view.root.traverse((o) => {
    if (!(o instanceof Mesh) || !o.name.startsWith("static-")) return;
    // The town behind the stalls, the puddles, and the string of lights on the right.
    cut(o, (x, y, z) => z < BEHIND || (o.name === "static-liquid" && y < 0) || x > end);
    for (const [from, to] of TITLE.lift) repaint(o, new Color(from), new Color(to));
  });
  for (const name of ["env-bulbs", "light-pool-lift", "light-pool-wash"]) {
    thin(setOf(view, name), ({ x }) => x > end);
  }
  // The halos of the market face the camera of a match.
  for (const name of ["env-windows", "env-steam", "glow-sprites"]) {
    setOf(view, name).removeFromParent();
  }
}

/** Hangs the market's lanterns under the awning, and lights them and the string of bulbs. */
function hangLanterns(view: LevelView, camera: PerspectiveCamera): void {
  const { scale, at, window, glow, bulb } = TITLE.lanterns;
  const hung = setOf(view, "env-lanterns");
  const lanterns = new InstancedMesh(hung.geometry, hung.material, at.length);
  const matrix = new Matrix4();
  at.forEach(([x, y, z], i) => {
    lanterns.setMatrixAt(i, matrix.makeScale(scale, scale, scale).setPosition(x, y, z));
  });
  hung.removeFromParent();
  const papers = at.map(([x, y, z]) => new Vector3(x, y - 0.45 * scale, z));
  const lamps: Lamp[] = [...papers, new Vector3(...window)].map((paper) => ({
    ...glow,
    at: paper.setZ(paper.z + 0.4),
  }));
  const bulbs = setOf(view, "env-bulbs");
  for (let i = 0; i < bulbs.count; i += 4) {
    bulbs.getMatrixAt(i, matrix);
    if (matrix.determinant() > 0)
      lamps.push({ ...bulb, at: new Vector3().setFromMatrixPosition(matrix) });
  }
  view.root.add(lanterns, createHalos(camera, lamps));
}

/** Dishes on the counters, pots and pans on the stoves, steam over what boils. */
function layCounters(kit: RendererKit, view: LevelView, camera: PerspectiveCamera): void {
  const boiling: Vector3[] = [];
  for (const [x, y, key] of TITLE.laid) {
    const thing = kit.registry.createSync(key, { theme: "night-market" });
    view.itemAnchor(stationAt(view, x, y), thing.position);
    solid(thing);
    view.root.add(thing);
    if (key === "cookware:pot") boiling.push(thing.position.clone().setY(thing.position.y + 0.3));
  }
  view.root.add(createSteam(camera, boiling));
}

function createTitleChef(
  kit: RendererKit,
  { chef: id, dish, x, z, turn, lean }: TitleChef,
): Object3D {
  const chef = createChef(kit, id, { slot: null });
  chef.root.position.set(x, 0, z);
  chef.root.scale.setScalar(TITLE.chefScale);
  chef.setFacing(turn, true);
  chef.attach(kit.registry.createSync(dish));
  // Until the arms are under the dish.
  const still = { speed: 0, dashing: false, activity: "none", connected: true } as const;
  for (let i = 0; i < 30; i += 1) chef.update(1 / 60, { ...still, carrying: true });
  const head = chef.root.getObjectByName("bone:head");
  if (head !== undefined) head.rotation.z += lean;
  chef.carryAnchor.position.y -= TITLE.dishLow;
  solid(chef.root);
  return chef.root;
}

/** Four chefs with a dish each before the night market: what `drawTitle` draws and the fingerprint reads. */
export function createTitleStage(): { kit: RendererKit; scene: Scene; camera: PerspectiveCamera } {
  const kit = createRendererKit({ quality: "high", reducedMotion: true });
  const { rows, crates } = LEVEL_FIXTURES["night-market"];
  const layout = layoutFromAscii("night-market", rows, crates);
  const [middle, front] = [layout.width / 2, layout.height];
  const view = buildLevel(kit, layout);
  const scene = new Scene();
  const rig = createLightingRig(kit, "night-market");
  scene.background = new Color(TITLE.sky.top);
  scene.add(rig.root, view.root, createTown(), createSquare());

  for (const chef of TITLE.chefs) {
    scene.add(createTitleChef(kit, { ...chef, x: middle + chef.x, z: front + chef.z }));
  }

  const { fov, at, look } = TITLE.camera;
  const camera = new PerspectiveCamera(fov, TITLE.width / TITLE.height, 0.1, 300);
  camera.position.set(middle + at[0], at[1], front + at[2]);
  camera.lookAt(middle + look[0], look[1], front + look[2]);
  camera.add(createSky(camera));
  scene.add(camera);

  camera.updateMatrixWorld(true);
  kit.update(0, camera);
  clear(view);
  hangLanterns(view, camera);
  layCounters(kit, view, camera);

  rig.key.intensity *= TITLE.light.key;
  for (const { colour, strength, reach, decay, at: where } of [
    TITLE.light.warm,
    TITLE.light.rim,
    ...TITLE.light.lamps,
  ]) {
    const light = new PointLight(colour, strength, reach, decay);
    light.position.set(middle + where[0], where[1], front + where[2]);
    scene.add(light);
  }
  rig.fitShadow(view.bounds.clone().expandByScalar(4));
  scene.updateMatrixWorld(true);
  return { kit, scene, camera };
}
