import { Box3, Vector3, type Object3D } from "three";
import { createChef } from "../../animation/chef-rig";
import { layoutFromAscii } from "../../environments/ascii-layout";
import { rigVehicle, rollWheels } from "../../environments/busy-street/vehicles";
import { poseWalk, rigWalker, STRIDE } from "../../environments/busy-street/walkers";
import { LEVEL_FIXTURES } from "../../environments/fixtures";
import { buildLevel, tileToWorld } from "../../environments/level-builder";
import {
  CHEF_IDS,
  VEHICLE_IDS,
  WALKER_LOOKS,
  type IngredientId,
  type ModelFamily,
  type ModelKey,
  type SlotIndex,
  type WalkerLook,
} from "../../keys";
import type { CarPose, LevelLayout, WalkerPose } from "../../types";
import { preset } from "./preset";
import type { GalleryContext, GalleryPreset, GalleryView } from "./types";

/**
 * The Busy Street: its five stages with chefs, people and cars on their timetables, and close-ups of its models.
 * Choose it with `busy-street`. The query has no key for a stage, so `family` picks what is shown (SCENES).
 */
const VIEW = "busy-street";

interface Route {
  readonly from: readonly [number, number];
  readonly to: readonly [number, number];
  readonly every: number;
  readonly offset: number;
  readonly looks: readonly WalkerLook[];
}
interface Stage {
  readonly rows: readonly string[];
  readonly routes: readonly Route[];
  readonly lanes: readonly (NonNullable<LevelLayout["lanes"]>[number] & {
    readonly every: number;
    readonly offset: number;
  })[];
}

const LOOKS_A = ["shopper", "porter", "tourist"] as const;
const LOOKS_B = ["porter", "tourist", "shopper"] as const;
/** Copied from the content's levels, as the fixtures are. */
export const CRATES: Readonly<Record<string, IngredientId>> = {
  b: "bread",
  c: "carrot",
  e: "egg",
  f: "beef",
  h: "chicken",
  j: "herbs",
  k: "pork",
  l: "lettuce",
  n: "soup-bones",
  o: "onion",
  p: "rice-paper",
  r: "rice",
  s: "shrimp",
  u: "cucumber",
  v: "rice-noodles",
};
const STREET_CORNER: Stage = {
  rows: [
    "###############",
    "#CukCGGCBBlbcC#",
    "#.............#",
    "#e.1.......2.X#",
    "H.............H",
    "#F.3.......4.T#",
    "#.............#",
    "#CDKRPCCOCCCCC#",
    "###############",
  ],
  routes: [{ from: [0, 4], to: [14, 4], every: 7, offset: 2, looks: LOOKS_A }],
  lanes: [],
};
const CROWDED_PAVEMENT: Stage = {
  rows: [
    "#######H#######",
    "#CnvhUU.CpkluC#",
    "#.............#",
    "#..1.......2..#",
    "#f..CB...BC..G#",
    "H.............H",
    "#X..CC...CC..T#",
    "#..3.......4..#",
    "#.............#",
    "#CDKRCW.PCCOCC#",
    "#######H#######",
  ],
  routes: [
    { from: [0, 5], to: [14, 5], every: 8, offset: 2, looks: LOOKS_A },
    { from: [7, 10], to: [7, 0], every: 8, offset: 7.4, looks: LOOKS_B },
  ],
  lanes: [],
};
const ZEBRA_CROSSING: Stage = {
  rows: [
    "###############",
    "#CrkeCBBCcouCC#",
    "#.............#",
    "#X...CC.CC...C#",
    "#..1.......2..#",
    "H:::::::::::::H",
    "#..3.......4..#",
    "#...CC.C.CC...#",
    "#.............#",
    "#CUFGCPCOCDKRT#",
    "###############",
  ],
  routes: [],
  lanes: [{ axis: "x", at: 5, direction: 1, vehicle: "van", every: 12, offset: 6 }],
};
const TWO_WAY_STREET: Stage = {
  rows: [
    "########HH#######",
    "#CnvfjhC::CUUUMC#",
    "#C......::.....G#",
    "#b.1....::...2.G#",
    "#k...B..::..C..X#",
    "#u...B..::..C..O#",
    "#c...C..::..D..K#",
    "#p.3....::...4.R#",
    "#s......::.....T#",
    "#ClCCCCC::CWCPCC#",
    "########HH#######",
  ],
  routes: [],
  lanes: [
    { axis: "y", at: 8, direction: 1, vehicle: "van", every: 10, offset: 6 },
    { axis: "y", at: 9, direction: -1, vehicle: "scooter", every: 10, offset: 11 },
  ],
};
const RUSH_HOUR: Stage = {
  rows: LEVEL_FIXTURES["busy-street"].rows,
  routes: [
    { from: [8, 0], to: [8, 10], every: 12, offset: 9, looks: LOOKS_A },
    { from: [0, 7], to: [16, 7], every: 6, offset: 5.3, looks: LOOKS_B },
  ],
  lanes: [
    { axis: "x", at: 5, direction: 1, vehicle: "van", every: 12, offset: 6 },
    { axis: "x", at: 6, direction: -1, vehicle: "scooter", every: 12, offset: 9 },
  ],
};

/** The five stages of the chapter by their ids, as game-content has them. */
export const STAGES = {
  "street-corner": STREET_CORNER,
  "crowded-pavement": CROWDED_PAVEMENT,
  "zebra-crossing": ZEBRA_CROSSING,
  "two-way-street": TWO_WAY_STREET,
  "rush-hour": RUSH_HOUR,
} as const;

/** What `family` shows; every other value shows stage 4-5. */
const SCENES: Partial<Record<ModelFamily | "all", Stage | "walkers" | "vehicles">> = {
  chef: STREET_CORNER,
  dish: CROWDED_PAVEMENT,
  station: ZEBRA_CROSSING,
  tile: TWO_WAY_STREET,
  walker: "walkers",
  vehicle: "vehicles",
};

const WALK = 1.4;
const DRIVE = 7;
const WARN = 2;

/** The people on the routes `t` seconds after the start, as the game moves them. */
function walkersAt(stage: Stage, t: number): WalkerPose[] {
  return stage.routes.flatMap((route) => {
    const dx = route.to[0] - route.from[0];
    const dy = route.to[1] - route.from[1];
    const length = Math.abs(dx) + Math.abs(dy);
    const s = t - route.offset;
    const poses: WalkerPose[] = [];
    for (let n = 0; n * route.every <= s; n += 1) {
      const walked = (s - n * route.every) * WALK;
      if (walked > length) continue;
      poses.push({
        look: route.looks[n % route.looks.length] ?? "shopper",
        x: route.from[0] + 0.5 + (dx / length) * walked,
        y: route.from[1] + 0.5 + (dy / length) * walked,
        angle: Math.atan2(dy, dx),
        walked,
      });
    }
    return poses;
  });
}

function carsAt(stage: Stage, layout: LevelLayout, t: number): CarPose[] {
  return stage.lanes.flatMap((lane) => {
    const length = lane.axis === "x" ? layout.width : layout.height;
    const s = t - lane.offset;
    const driven = (s < 0 ? -1 : s % lane.every) * DRIVE;
    if (driven < 0 || driven > length + 4) return [];
    const along = lane.direction === 1 ? driven - 2 : length + 2 - driven;
    const across = lane.at + 0.5;
    const turn = lane.axis === "x" ? 0 : Math.PI / 2;
    return [
      {
        vehicle: lane.vehicle,
        x: lane.axis === "x" ? along : across,
        y: lane.axis === "x" ? across : along,
        angle: lane.direction === 1 ? turn : turn + Math.PI,
      },
    ];
  });
}

function buildStage(ctx: GalleryContext, stage: Stage): Box3 {
  const layout = layoutFromAscii("busy-street", stage.rows, CRATES, { lanes: stage.lanes });
  const level = buildLevel(ctx.kit, layout);
  ctx.scene.add(level.root);
  stage.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      const slot = Number(row.charAt(x)) - 1;
      if (!(slot >= 0 && slot <= 3)) continue;
      const chef = createChef(ctx.kit, CHEF_IDS[slot] ?? "tomato", { slot: slot as SlotIndex });
      tileToWorld(x, y, chef.root.position);
      level.root.add(chef.root);
    }
  });
  const move = (): void => {
    const t = ctx.kit.time.value;
    level.setWalkers(walkersAt(stage, t));
    level.setCars(carsAt(stage, layout, t));
    level.setCarWarnings(
      stage.lanes.map(({ every, offset }) => {
        const left = (((offset - t) % every) + every) % every;
        return left > 0 && left <= WARN;
      }),
    );
  };
  move();
  ctx.kit.own({ update: move, dispose: () => undefined });
  return level.bounds.clone();
}

/** Puts models on a small piece of the kitchen's floor, `road` with the rows of it that are road. */
function ground(ctx: GalleryContext, width: number, depth: number, road: readonly number[]): Box3 {
  for (let z = 0; z < depth; z += 1) {
    for (let x = 0; x < width; x += 1) {
      const key: ModelKey = road.includes(z) ? "tile:road" : "tile:floor";
      const tile = ctx.kit.registry.createSync(key, { theme: "busy-street" });
      ctx.scene.add(tile);
      tileToWorld(x, z, tile.position);
    }
  }
  return new Box3(new Vector3(0, 0, 0), new Vector3(width, 1.1, depth));
}

/** The three walkers at eight moments of two steps, going right, with a chef and a counter for scale. */
function buildWalkers(ctx: GalleryContext): Box3 {
  const moments = 8;
  const bounds = ground(ctx, moments + 2, 6, []);
  const add = (object: Object3D, x: number, z: number, yaw: number): void => {
    object.position.set(x, 0, z);
    object.rotation.y = yaw;
    ctx.scene.add(object);
  };
  WALKER_LOOKS.forEach((look, row) => {
    for (let i = 0; i < moments; i += 1) {
      const walker = ctx.kit.registry.createSync(`walker:${look}`, { theme: "busy-street" });
      poseWalk(rigWalker(walker, look), (i / moments) * STRIDE[look]);
      // One turn round the row, starting to the right: every side is seen.
      add(walker, i + 0.5, 0.8 + 1.5 * row, Math.PI / 2 - (i / moments) * 2 * Math.PI);
    }
  });
  const chef = createChef(ctx.kit, "tomato", { slot: 0 });
  add(chef.root, moments + 0.6, 0.6, 0);
  add(
    ctx.kit.registry.createSync("station:counter", { theme: "busy-street" }),
    moments + 1.5,
    0.5,
    0,
  );
  add(ctx.kit.registry.createSync("tile:gate", { theme: "busy-street" }), moments + 1.5, 2.5, 0);
  WALKER_LOOKS.forEach((look, i) => {
    const walker = ctx.kit.registry.createSync(`walker:${look}`, { theme: "busy-street" });
    poseWalk(rigWalker(walker, look), 0.25 * STRIDE[look]);
    add(walker, 1 + 2 * i, 5.3, Math.PI / 2);
  });
  return bounds;
}

/** The van and the scooter driving right, left and towards the camera, a chef, and the sign dark and lit. */
function buildVehicles(ctx: GalleryContext): Box3 {
  const bounds = ground(ctx, 9, 5, [1, 2]);
  const { registry } = ctx.kit;
  VEHICLE_IDS.forEach((id, i) => {
    for (const [x, z, yaw] of [
      [1.6, 1.5 + i, Math.PI / 2],
      [4.2, 1.5 + i, -Math.PI / 2],
      [6 + i, 3.7, 0],
      [7.2 + i, 1.6, Math.PI],
    ] as const) {
      const vehicle = registry.createSync(`vehicle:${id}`, { theme: "busy-street" });
      rollWheels(rigVehicle(vehicle, id), x * 0.31);
      vehicle.position.set(x, 0, z);
      vehicle.rotation.y = yaw;
      ctx.scene.add(vehicle);
    }
  });
  const chef = createChef(ctx.kit, "tomato", { slot: 0 });
  chef.root.position.set(0.7, 0, 3.7);
  ctx.scene.add(chef.root);
  for (const [x, lit] of [
    [1.9, null],
    [3, "lamp-a"],
    [4.1, "lamp-b"],
  ] as const) {
    const sign = registry.createSync("prop:car-sign", { theme: "busy-street" });
    const lamp = lit === null ? undefined : sign.getObjectByName(lit);
    if (lamp !== undefined) lamp.visible = true;
    sign.position.set(x, 0, 3.9);
    ctx.scene.add(sign);
  }
  return bounds;
}

function build(ctx: GalleryContext): Promise<Box3> {
  const scene = SCENES[ctx.params.family] ?? RUSH_HOUR;
  const bounds =
    scene === "walkers"
      ? buildWalkers(ctx)
      : scene === "vehicles"
        ? buildVehicles(ctx)
        : buildStage(ctx, scene);
  ctx.scene.updateMatrixWorld(true);
  return Promise.resolve(bounds);
}

const show = (
  name: string,
  t: number,
  family?: ModelFamily,
  extra: { quality?: "low" | "high"; px?: number; size?: { width: number; height: number } } = {},
): GalleryPreset =>
  preset(
    VIEW,
    `busy-street-${name}`,
    {
      theme: "busy-street",
      quality: extra.quality ?? "high",
      t,
      ...(family === undefined ? {} : { family }),
      ...(extra.px === undefined ? {} : { px: extra.px }),
    },
    extra.size,
  );

const HD = { width: 1280, height: 720 } as const;

export const view: GalleryView = {
  name: VIEW,
  presets: [
    // Stage 4-5: warned of, then the van, then the scooter among the people.
    show("kitchen", 5.6),
    show("van", 6.9),
    show("rush", 22.1),
    show("low", 22.1, undefined, { quality: "low" }),
    // The scooter's sign is lit while the van is still on the road, at the smallest scale of the game.
    show("game", 19.6, undefined, { size: HD, px: 48 }),
    show("corner", 14, "chef"),
    show("pavement", 11.3, "dish"),
    show("crossing", 6.8, "station"),
    show("two-way", 11.9, "tile"),
    show("two-way-low", 6.7, "tile", { quality: "low" }),
    show("tall", 11.9, "tile", { size: { width: 1000, height: 1000 } }),
    show("walkers", 0, "walker", { px: 150 }),
    show("walkers-small", 0, "walker", { px: 56, size: { width: 640, height: 320 } }),
    show("vehicles", 0, "vehicle", { px: 170 }),
  ],
  build,
};
