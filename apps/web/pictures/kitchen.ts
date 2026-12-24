import {
  buildLevel,
  createLightingRig,
  createRendererKit,
  fitGameCamera,
  getModelMeta,
  layoutFromAscii,
  LEVEL_FIXTURES,
  setCookwareLiquid,
  setHeatActive,
  yawFromGridDirection,
  type LevelFixture,
  type LevelView,
  type ModelKey,
  type RendererKit,
} from "@kc/game-renderer";
import { Box3, OrthographicCamera, Scene, Vector3, type Object3D } from "three";
import { createChefObject } from "../src/scene/chefObject";
import type { ChapterId } from "./backdrop";
import { KITCHEN, KITCHEN_SHOTS, type KitchenChef, type KitchenShot } from "./kitchen-settings";

/** What a match puts on the stations of a kitchen before it begins, by their letter in the plan. */
const ON_STATION: Readonly<Record<string, ModelKey>> = {
  U: "cookware:pot",
  F: "cookware:pan",
  M: "cookware:steamer",
  X: "item:extinguisher",
};

function stationAt(view: LevelView, x: number, y: number): number {
  const station = view.layout.stations.find((s) => s.x === x && s.y === y);
  if (station === undefined) throw new Error(`no station at ${x}, ${y} of ${view.layout.theme}`);
  return station.id;
}

/** Cookware on the stoves, the shot's dishes on the counters, its pots full and on the boil. */
function layStations(
  kit: RendererKit,
  view: LevelView,
  { rows }: LevelFixture,
  { laid, full = [] }: KitchenShot,
): void {
  const { theme } = view.layout;
  const put = (id: number, key: ModelKey): Object3D => {
    const thing = kit.registry.createSync(key, { theme });
    view.itemAnchor(id, thing.position);
    view.root.add(thing);
    return thing;
  };
  const cookware = new Map<number, Object3D>();
  for (const { id, x, y } of view.layout.stations) {
    const key = ON_STATION[rows[y]?.charAt(x) ?? ""];
    if (key !== undefined) cookware.set(id, put(id, key));
  }
  for (const [x, y, liquid] of full) {
    const id = stationAt(view, x, y);
    const pot = cookware.get(id);
    if (pot === undefined) throw new Error(`no pot at ${x}, ${y} of ${theme}`);
    setCookwareLiquid(pot, liquid);
    setHeatActive(view.station(id), true);
  }
  for (const [x, y, key] of laid) {
    const id = stationAt(view, x, y);
    const thing = put(id, key);
    const pan = cookware.get(id);
    const inside = pan === undefined ? undefined : getModelMeta(pan)?.anchors.contents?.[0];
    if (inside !== undefined) thing.position.add(new Vector3(...inside));
    if (key.includes(":cooked:")) setHeatActive(view.station(id), true);
  }
}

function moveThings(view: LevelView, { walkers, cars, planks }: KitchenShot): void {
  const { lanes = [], width } = view.layout;
  view.setGangplank(1, false);
  view.setWalkers(walkers ?? []);
  view.setCars(
    (cars ?? []).flatMap((along, i) => {
      const lane = lanes[i];
      if (lane === undefined) return [];
      const ahead = lane.direction === 1;
      return [
        {
          vehicle: lane.vehicle,
          x: ahead ? along : width - along,
          y: lane.at + 0.5,
          angle: ahead ? 0 : Math.PI,
        },
      ];
    }),
  );
  view.setPlanks(
    (planks ?? []).map(([quarters, joined]) => ({
      angle: (quarters * Math.PI) / 2,
      joined,
      warning: false,
    })),
  );
}

/** A chef as large as a match draws it, a moment into what it does. */
function createKitchenChef(
  kit: RendererKit,
  { chef, at, towards, holds, does = "none" }: KitchenChef,
  slot: number,
): Object3D {
  const { rig, root } = createChefObject(kit, chef, slot);
  root.position.set(at[0], 0, at[1]);
  rig.setFacing(yawFromGridDirection(...towards), true);
  if (holds !== undefined) rig.attach(kit.registry.createSync(holds));
  const input = { speed: 0, dashing: false, activity: does, connected: true } as const;
  for (let i = 0; i < 40; i += 1) rig.update(1 / 60, { ...input, carrying: holds !== undefined });
  return root;
}

/**
 * A chapter's kitchen as a match shows it at Medium, at work: dishes on the counters, two chefs,
 * and whatever passes through it. The camera stands as in a match and looks at a part of it. What
 * `drawKitchen` draws and the fingerprint reads.
 */
export function createKitchenStage(chapter: ChapterId): {
  kit: RendererKit;
  scene: Scene;
  camera: OrthographicCamera;
} {
  const shot = KITCHEN_SHOTS[chapter];
  const fixture = LEVEL_FIXTURES[chapter];
  const kit = createRendererKit({ quality: "medium", reducedMotion: true });
  const view = buildLevel(kit, layoutFromAscii(chapter, fixture.rows, fixture.crates, fixture));
  layStations(kit, view, fixture, shot);
  moveThings(view, shot);
  const rig = createLightingRig(kit, chapter);
  const scene = new Scene();
  scene.background = rig.background;
  scene.fog = rig.fog;
  scene.add(rig.root, view.root);
  shot.chefs.forEach((chef, slot) => scene.add(createKitchenChef(kit, chef, slot)));

  // After a change of `look` or `across`, check the lobby's round pictures too (KITCHEN_FOCUS in
  // src/ui/kitchenPictures.ts): they show one spot of this picture.
  const camera = new OrthographicCamera();
  const [x, z] = shot.look;
  const half = shot.across / 2;
  const seen = new Box3(new Vector3(x - half, 0, z), new Vector3(x + half, 0, z));
  fitGameCamera(camera, seen, KITCHEN, { margin: 0, hudTop: 0, hudBottom: 0 });
  kit.update(KITCHEN.moment, camera);
  rig.fitShadow(view.bounds);
  scene.updateMatrixWorld(true);
  return { kit, scene, camera };
}
