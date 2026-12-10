import {
  Box3,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
  type Object3D,
} from "three";
import { createChef, type ChefDriveInput, type ChefRig } from "../../animation/chef-rig";
import { POSES, type ChefGesture } from "../../animation/poses";
import { CHEF_IDS, parseModelKey, type ChefId, type ModelKey, type SlotIndex } from "../../keys";
import { getModelMeta } from "../../meta";
import { THEMES } from "../../style/palette";
import { preset } from "./preset";
import type { GalleryContext, GalleryPreset, GalleryView } from "./types";

const VIEW = "rig";
const DT = 1 / 60;
const CELL = 1.15;
const WORK_CELL = 1.9;
const ROW = 1.9;
/** Captions sit this far in front of (below, on screen) the last row of their section. */
const CAPTION = 0.5;
/** A chef pressed against a station: its centre 0.35 (its radius) from the station's front edge. */
const STATION_DISTANCE = 0.35 + 0.48;
const SIDE = Math.PI / 2;
const THREE_QUARTER = Math.PI / 4;

const STILL: ChefDriveInput = {
  speed: 0,
  dashing: false,
  activity: "none",
  carrying: false,
  connected: true,
};
const drive = (patch: Partial<ChefDriveInput>): ChefDriveInput => ({ ...STILL, ...patch });

/** How a cell gets to its pose. */
type Timing =
  | { readonly kind: "state" } // the input held for the preset's t seconds
  | { readonly kind: "at"; readonly seconds: number } // the input held for a fixed time
  | { readonly kind: "gesture"; readonly gesture: ChefGesture; readonly at: number } // played after 0.6 s settling
  | { readonly kind: "phase"; readonly phase: number }; // a gait frozen at this phase of its cycle

interface Cell {
  readonly label: string;
  readonly input: ChefDriveInput;
  readonly timing: Timing;
  readonly yaw: number;
  readonly carry?: ModelKey;
  /** A station in front of the chef, at its working distance. */
  readonly station?: ModelKey;
  /** On the station's top. */
  readonly onStation?: ModelKey;
}

interface Section {
  readonly label: string;
  readonly cells: readonly Cell[];
  readonly width: number;
}

const STATE: Timing = { kind: "state" };
const PHASES = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875] as const;

const SECTIONS: readonly Section[] = [
  {
    label: "states at t",
    width: CELL,
    cells: [
      { label: "idle", input: STILL, timing: STATE, yaw: 0 },
      { label: "walk 2.0", input: drive({ speed: 2 }), timing: STATE, yaw: SIDE },
      { label: "run 4.2", input: drive({ speed: 4.2 }), timing: STATE, yaw: SIDE },
      { label: "dash", input: drive({ speed: 11, dashing: true }), timing: STATE, yaw: SIDE },
      {
        label: "carry walk",
        input: drive({ speed: 2, carrying: true }),
        timing: STATE,
        yaw: THREE_QUARTER,
        carry: "cookware:pot",
      },
      {
        label: "carry run",
        input: drive({ speed: 4.2, carrying: true }),
        timing: STATE,
        yaw: SIDE,
        carry: "container:plate",
      },
      { label: "offline", input: drive({ connected: false }), timing: STATE, yaw: 0 },
    ],
  },
  {
    label: "walk cycle",
    width: CELL,
    cells: PHASES.map((phase): Cell => ({
      label: `walk ${phase}`,
      input: drive({ speed: 2 }),
      timing: { kind: "phase", phase },
      yaw: SIDE,
    })),
  },
  {
    label: "run cycle",
    width: CELL,
    cells: PHASES.map((phase): Cell => ({
      label: `run ${phase}`,
      input: drive({ speed: 4.2 }),
      timing: { kind: "phase", phase },
      yaw: SIDE,
    })),
  },
  {
    label: "work",
    width: WORK_CELL,
    cells: [
      {
        label: "chop up",
        input: drive({ activity: "chop" }),
        timing: { kind: "at", seconds: 2 / POSES.chop.hz },
        yaw: SIDE,
        station: "station:board",
        onStation: "ingredient:carrot:raw",
      },
      {
        label: "chop hit",
        input: drive({ activity: "chop" }),
        timing: { kind: "at", seconds: (2 + POSES.chop.strike) / POSES.chop.hz },
        yaw: SIDE,
        station: "station:board",
        onStation: "ingredient:carrot:raw",
      },
      {
        label: "cook",
        input: drive({ activity: "cook" }),
        timing: STATE,
        yaw: SIDE,
        station: "station:stove",
        onStation: "cookware:pot",
      },
      {
        label: "wash",
        input: drive({ activity: "wash" }),
        timing: STATE,
        yaw: SIDE,
        station: "station:sink",
      },
      {
        label: "spray",
        input: drive({ activity: "spray", carrying: true }),
        timing: STATE,
        yaw: SIDE,
        carry: "item:extinguisher",
      },
    ],
  },
  {
    label: "gestures",
    width: CELL,
    cells: [
      {
        label: "pickUp 0.15",
        input: drive({ carrying: true }),
        timing: { kind: "gesture", gesture: "pickUp", at: 0.15 },
        yaw: SIDE,
        carry: "container:plate",
      },
      {
        label: "putDown 0.12",
        input: STILL,
        timing: { kind: "gesture", gesture: "putDown", at: 0.12 },
        yaw: SIDE,
      },
      {
        label: "throw 0.1",
        input: drive({ carrying: true }),
        timing: { kind: "gesture", gesture: "throw", at: 0.1 },
        yaw: SIDE,
        carry: "ingredient:carrot:raw",
      },
      {
        label: "throw 0.2",
        input: STILL,
        timing: { kind: "gesture", gesture: "throw", at: 0.2 },
        yaw: SIDE,
      },
      {
        label: "serve 0.2",
        input: drive({ carrying: true }),
        timing: { kind: "gesture", gesture: "serve", at: 0.2 },
        yaw: SIDE,
        carry: "dish:fried-rice",
      },
      {
        label: "catch 0.08",
        input: drive({ carrying: true }),
        timing: { kind: "gesture", gesture: "catch", at: 0.08 },
        yaw: THREE_QUARTER,
        carry: "ingredient:carrot:raw",
      },
    ],
  },
  {
    label: "carry",
    width: CELL,
    cells: [
      {
        label: "pot side",
        input: drive({ carrying: true }),
        timing: STATE,
        yaw: SIDE,
        carry: "cookware:pot",
      },
      {
        label: "pot front",
        input: drive({ carrying: true }),
        timing: STATE,
        yaw: 0,
        carry: "cookware:pot",
      },
      {
        label: "plate side",
        input: drive({ carrying: true }),
        timing: STATE,
        yaw: SIDE,
        carry: "container:plate",
      },
      {
        label: "plate front",
        input: drive({ carrying: true }),
        timing: STATE,
        yaw: 0,
        carry: "container:plate",
      },
      {
        label: "ramen back",
        input: drive({ carrying: true }),
        timing: STATE,
        yaw: Math.PI,
        carry: "dish:ramen",
      },
      {
        label: "pan 3/4",
        input: drive({ carrying: true }),
        timing: STATE,
        yaw: -THREE_QUARTER,
        carry: "cookware:pan",
      },
    ],
  },
];

function chefsOf(ctx: GalleryContext): readonly ChefId[] {
  const picked = (ctx.params.keys ?? []).flatMap((key) => {
    const parsed = parseModelKey(key);
    return parsed?.family === "chef" ? [parsed.chef] : [];
  });
  return picked.length > 0 ? picked : (["tomato", "taro"] as const satisfies readonly ChefId[]);
}

/** Runs the rig for `seconds` in 1/60 s frames, then one shorter frame for the rest. */
function hold(rig: ChefRig, input: ChefDriveInput, seconds: number): void {
  const frames = Math.floor(seconds / DT + 1e-9);
  for (let i = 0; i < frames; i += 1) rig.update(DT, input);
  const rest = seconds - frames * DT;
  if (rest > 1e-9) rig.update(rest, input);
}

function pose(rig: ChefRig, cell: Cell, t: number): void {
  rig.setFacing(cell.yaw, true);
  const { timing, input } = cell;
  switch (timing.kind) {
    case "state":
      hold(rig, input, t);
      return;
    case "at":
      hold(rig, input, timing.seconds);
      return;
    case "gesture":
      hold(rig, timing.gesture === "putDown" ? drive({ carrying: true }) : drive({}), 0.6);
      rig.play(timing.gesture);
      hold(rig, input, timing.at);
      return;
    case "phase": {
      // The gait starts at phase 0 and advances by distance / stride: walk two cycles and a bit, from rest.
      const stride = input.speed < 2.6 ? POSES.walk.stride : POSES.run.stride;
      hold(rig, input, ((2 + timing.phase) * stride) / input.speed);
      return;
    }
  }
}

async function build(ctx: GalleryContext): Promise<Box3> {
  const { kit, scene, params } = ctx;
  const chefs = chefsOf(ctx);
  const theme = params.theme;
  const content = new Group();
  scene.add(content);

  let z = 0;
  let maxWidth = 0;
  for (const section of SECTIONS) {
    for (const [c, chefId] of chefs.entries()) {
      ctx.addLabel(
        c === 0 ? `${section.label}: ${chefId}` : chefId,
        new Vector3(-section.width * 0.95, 0, z),
      );
      for (const [i, cell] of section.cells.entries()) {
        const x = i * section.width;
        const rig = createChef(kit, chefId, {
          slot: ((CHEF_IDS.indexOf(chefId) + c) % 4) as SlotIndex,
        });
        if (cell.carry !== undefined) rig.attach(await kit.registry.create(cell.carry, { theme }));
        pose(rig, cell, params.t);
        rig.root.position.set(x, 0, z);
        content.add(rig.root);
        if (cell.station !== undefined) {
          const station = await kit.registry.create(cell.station, { theme });
          station.position.set(
            x + Math.sin(cell.yaw) * STATION_DISTANCE,
            0,
            z + Math.cos(cell.yaw) * STATION_DISTANCE,
          );
          station.rotation.y = cell.yaw + Math.PI;
          content.add(station);
          if (cell.onStation !== undefined) {
            const item: Object3D = await kit.registry.create(cell.onStation, { theme });
            item.position.set(station.position.x, 0.66, station.position.z);
            content.add(item);
          }
          if (getModelMeta(station)?.blockout === true && i === 0 && c === 0) {
            ctx.addLabel("stations are blockouts", new Vector3(x + 0.8, 0, z - 0.6), {
              blockout: true,
            });
          }
        }
        if (c === chefs.length - 1) ctx.addLabel(cell.label, new Vector3(x, 0, z + CAPTION));
        maxWidth = Math.max(maxWidth, x + section.width);
      }
      z += ROW;
    }
  }

  const left = -CELL * 1.6;
  const width = maxWidth - left + 0.4;
  const depth = z + 0.6;
  const floor = new Mesh(
    new PlaneGeometry(width, depth),
    new MeshStandardMaterial({ color: THEMES[theme].floorA, roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(left + width / 2, 0, -0.8 + depth / 2);
  floor.receiveShadow = true;
  scene.add(floor);

  scene.updateMatrixWorld(true);
  return new Box3().setFromObject(content).union(new Box3().setFromObject(floor));
}

const p = (
  name: string,
  params: Parameters<typeof preset>[2],
  size?: Parameters<typeof preset>[3],
): GalleryPreset => preset(VIEW, name, params, size);

const GAME = { width: 1600, height: 1400 } as const;
const CLOSE = { width: 2000, height: 1900 } as const;

const PRESETS: readonly GalleryPreset[] = [
  p("chefs-anim", { px: 56, t: 0.3 }, GAME),
  p("chefs-anim-late", { px: 56, t: 0.9 }, GAME),
  p("rig-night", { px: 56, t: 0.3, theme: "night-market" }, GAME),
  p("rig-close", { keys: ["chef:tomato"], px: 150, t: 0.3 }, CLOSE),
  p("rig-close-night", { keys: ["chef:taro"], px: 150, t: 0.9, theme: "night-market" }, CLOSE),
];

export const view: GalleryView = { name: VIEW, presets: PRESETS, build };
