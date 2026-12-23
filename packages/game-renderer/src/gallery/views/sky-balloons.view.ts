import { Box3, Vector3 } from "three";
import { createChef } from "../../animation/chef-rig";
import { layoutFromAscii } from "../../environments/ascii-layout";
import { LEVEL_FIXTURES } from "../../environments/fixtures";
import { buildLevel, tileToWorld } from "../../environments/level-builder";
import { fitPlank } from "../../environments/sky-balloons/plank";
import { CHEF_IDS, type IngredientId, type SlotIndex } from "../../keys";
import type { LevelLayout, PlankPose } from "../../types";
import { preset } from "./preset";
import type { GalleryContext, GalleryView } from "./types";

/**
 * The Sky Balloons. Without `keys` it shows a stage of the chapter with its planks turning and a chef on each start;
 * the time `t` chooses the stage: 0 to 12 the first, 12 to 24 the second and so on. With
 * `keys=prop:turning-plank` it shows the plank by itself: both lengths, walkable, about to turn and closed. With
 * `keys=env:sky-balloons` it frames the first balloon and its basket.
 */
const VIEW = "sky-balloons";
/** Seconds of `t` for each stage. */
export const STAGE_SECONDS = 12;

type Way = "E" | "S" | "W" | "N";
const ANGLE: Readonly<Record<Way, number>> = {
  E: 0,
  S: Math.PI / 2,
  W: Math.PI,
  N: -Math.PI / 2,
};

export interface GalleryStage {
  readonly id: string;
  readonly rows: readonly string[];
  readonly crates: Readonly<Record<string, IngredientId>>;
  /** Seconds between two turns. */
  readonly rest: number;
  readonly planks: readonly {
    readonly pivot: { readonly x: number; readonly y: number };
    readonly length: 2 | 3;
    readonly directions: readonly [Way, Way];
  }[];
}

const FIRST = LEVEL_FIXTURES["sky-balloons"];

/** Chapter 5 as its stages are in the content package, which the renderer may not import (compared in the view's test). */
export const STAGES: readonly GalleryStage[] = [
  {
    id: "above-the-clouds",
    rows: FIRST.rows,
    crates: FIRST.crates,
    rest: 5,
    planks: [
      { pivot: { x: 6, y: 4 }, length: 3, directions: ["S", "E"] },
      { pivot: { x: 10, y: 4 }, length: 3, directions: ["E", "S"] },
      { pivot: { x: 7, y: 8 }, length: 3, directions: ["E", "N"] },
    ],
  },
  {
    id: "first-flight",
    rows: [
      "~~~~~~~~~~~~~~~~",
      "~Cneg#~~~#UUMC#~",
      "~h...C~~~C....W~",
      "~s.1..+++..2..P~",
      "~p...C~~~C....O~",
      "~l...C~~~C....K~",
      "~u.3.B~~~C..4.D~",
      "~C...B~~~#....T~",
      "~#CCC#~~~#CXCC#~",
      "~~~~~~~~~~~~~~~~",
    ],
    crates: {
      n: "soup-bones",
      e: "egg",
      g: "wheat-noodles",
      h: "chicken",
      s: "shrimp",
      p: "rice-paper",
      l: "lettuce",
      u: "cucumber",
    },
    rest: 8,
    planks: [{ pivot: { x: 6, y: 3 }, length: 3, directions: ["E", "S"] }],
  },
  {
    id: "two-planks",
    rows: [
      "~~~~~~~~~~~~~~~~~",
      "~Crkc#~~~#UUUFC#~",
      "~h....+++......F~",
      "~t.1.C~~~C..2..G~",
      "~y...C~~~C.....X~",
      "~e...B~~~C.CC..O~",
      "~u...B~~~C.CC..P~",
      "~C.3.C~~~C..4..K~",
      "~C....+++......D~",
      "~#CCC#~~~#CCCTC#~",
      "~~~~~~~~~~~~~~~~~",
    ],
    crates: {
      r: "rice",
      k: "pork",
      c: "carrot",
      h: "chicken",
      t: "potato",
      y: "curry-block",
      e: "egg",
      u: "cucumber",
    },
    rest: 7,
    planks: [
      { pivot: { x: 6, y: 2 }, length: 3, directions: ["E", "S"] },
      { pivot: { x: 8, y: 8 }, length: 3, directions: ["N", "W"] },
    ],
  },
  {
    id: "three-baskets",
    rows: [
      "~~~~~~~~~~~~~~~~~",
      "~Cfhj#~~~#UUnvM#~",
      "~p...B~~~C.....X~",
      "~l.1.B~~~C.2...G~",
      "~C....+++......G~",
      "~CksC#+~~~~~~+~~~",
      "~~~~~~+~~~~~~+~~~",
      "~~~K....3.4....O~",
      "~~~D...........T~",
      "~~~#CCWCCCCPCCC#~",
      "~~~~~~~~~~~~~~~~~",
    ],
    crates: {
      n: "soup-bones",
      v: "rice-noodles",
      f: "beef",
      h: "chicken",
      j: "herbs",
      p: "rice-paper",
      k: "pork",
      s: "shrimp",
      l: "lettuce",
    },
    rest: 6,
    planks: [
      { pivot: { x: 6, y: 4 }, length: 3, directions: ["E", "S"] },
      { pivot: { x: 13, y: 5 }, length: 2, directions: ["E", "S"] },
    ],
  },
  {
    id: "paper-windmill",
    rows: [
      "~~~~~~~~~~~~~~~",
      "~#rt~~UUC~~CC#~",
      "~y..~~...~~..P~",
      "~h..++.2.++..C~",
      "~c..~~...~~..O~",
      "~B.1~~...~~4.C~",
      "~B..~~.3.~~..K~",
      "~e..++...++..D~",
      "~C..~~...~~..T~",
      "~#ku~~FGX~~CC#~",
      "~~~~~~~~~~~~~~~",
    ],
    crates: {
      r: "rice",
      t: "potato",
      y: "curry-block",
      h: "chicken",
      c: "carrot",
      e: "egg",
      k: "pork",
      u: "cucumber",
    },
    rest: 5,
    planks: [
      { pivot: { x: 5, y: 3 }, length: 2, directions: ["W", "S"] },
      { pivot: { x: 5, y: 7 }, length: 2, directions: ["N", "W"] },
      { pivot: { x: 9, y: 3 }, length: 2, directions: ["S", "E"] },
      { pivot: { x: 9, y: 7 }, length: 2, directions: ["E", "N"] },
    ],
  },
];

/** As a stage does it: a rest, then a turn of a quarter the short way round, the lamps blinking before it. */
const TURN = 0.8;
const WARNING = 1.5;
const STEP: Readonly<Record<Way, readonly [number, number]>> = {
  E: [1, 0],
  S: [0, 1],
  W: [-1, 0],
  N: [0, -1],
};

/** Whether a plank joins two baskets in this direction: all its tiles are plank tiles and floor lies behind the last. */
function joins(layout: LevelLayout, plank: GalleryStage["planks"][number], way: Way): boolean {
  const [dx, dy] = STEP[way];
  const tile = (i: number): string | undefined =>
    layout.tiles[(plank.pivot.y + i * dy) * layout.width + plank.pivot.x + i * dx];
  for (let i = 0; i < plank.length; i += 1) if (tile(i) !== "plank") return false;
  return tile(plank.length) === "floor";
}

function posesAt(layout: LevelLayout, stage: GalleryStage, time: number): PlankPose[] {
  const k = Math.floor(time / (stage.rest + TURN));
  const into = time - k * (stage.rest + TURN);
  const turned = Math.max(0, into - stage.rest) / TURN;
  return stage.planks.map((plank) => {
    const from = plank.directions[k % 2 === 0 ? 0 : 1];
    const to = plank.directions[k % 2 === 0 ? 1 : 0];
    let by = ANGLE[to] - ANGLE[from];
    if (by > Math.PI) by -= 2 * Math.PI;
    if (by < -Math.PI) by += 2 * Math.PI;
    const joined = turned === 0 && joins(layout, plank, from);
    return {
      angle: ANGLE[from] + by * turned,
      joined,
      warning: joined && into > stage.rest - WARNING,
    };
  });
}

function addChef(ctx: GalleryContext, slot: SlotIndex, x: number, z: number): void {
  const rig = createChef(ctx.kit, CHEF_IDS[slot] ?? "tomato", { slot });
  rig.root.position.set(x, 0, z);
  ctx.scene.add(rig.root);
}

function buildStage(ctx: GalleryContext): Box3 {
  const index = Math.min(Math.floor(ctx.params.t / STAGE_SECONDS), STAGES.length - 1);
  const stage = STAGES[index] as GalleryStage;
  const layout = layoutFromAscii("sky-balloons", stage.rows, stage.crates, {
    planks: stage.planks,
  });
  const level = buildLevel(ctx.kit, layout);
  ctx.scene.add(level.root);
  stage.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      const start = Number(row.charAt(x));
      if (!(start >= 1 && start <= 4)) continue;
      const at = tileToWorld(x, y);
      addChef(ctx, (start - 1) as SlotIndex, at.x, at.z);
    }
  });
  const move = (): void => {
    level.setPlanks(posesAt(layout, stage, ctx.kit.time.value - index * STAGE_SECONDS));
  };
  move();
  ctx.kit.own({ update: move, dispose: () => undefined });
  if (ctx.params.keys?.includes("env:sky-balloons") !== true) return level.bounds.clone();
  // The left balloon and the basket it carries.
  return new Box3(new Vector3(-2.6, 0, 1), new Vector3(6, 0.35, 11));
}

function buildPlanks(ctx: GalleryContext): Box3 {
  const states = [
    ["walkable", { stop: false, lamp: false }],
    ["about to turn", { stop: false, lamp: true }],
    ["closed", { stop: true, lamp: true }],
  ] as const;
  states.forEach(([text, shown], row) => {
    ([3, 2] as const).forEach((length, column) => {
      const model = ctx.kit.registry.createSync("prop:turning-plank", { theme: "sky-balloons" });
      const plank = fitPlank(ctx.kit, model, length);
      model.position.set(column * 4 + 0.5, 0, row * 2 + 0.5);
      plank.stop.visible = shown.stop;
      plank.lamp.visible = shown.lamp;
      ctx.scene.add(model);
      ctx.addLabel(
        `${text}, ${length} tiles`,
        new Vector3(column * 4 + length / 2, 0, row * 2 + 1.3),
      );
    });
  });
  addChef(ctx, 0, 1.6, 0.5);
  const counter = ctx.kit.registry.createSync("station:counter", { theme: "sky-balloons" });
  counter.position.set(-0.5, 0, 0.5);
  counter.rotation.y = Math.PI / 2;
  ctx.scene.add(counter);
  return new Box3(new Vector3(-1, 0, 0), new Vector3(6, 0.4, 5.4));
}

function build(ctx: GalleryContext): Promise<Box3> {
  const bounds = ctx.params.keys?.includes("prop:turning-plank")
    ? buildPlanks(ctx)
    : buildStage(ctx);
  ctx.scene.updateMatrixWorld(true);
  return Promise.resolve(bounds);
}

const params = { theme: "sky-balloons", quality: "high" } as const;

export const view: GalleryView = {
  name: VIEW,
  presets: [
    preset(VIEW, "sky-balloons-kitchen", { ...params, t: 1 }),
    preset(VIEW, "sky-balloons-low", { ...params, quality: "low", t: 1 }),
    // 5-5 again: the lamps blink, then half a turn, then the other rest.
    preset(VIEW, "sky-balloons-warning", { ...params, t: 4.1 }),
    // The smallest a tile gets in a match, at the two ends of one rock of the planks about to turn.
    preset(
      VIEW,
      "sky-balloons-rock-one",
      { ...params, t: 4.1, px: 48 },
      { width: 1280, height: 720 },
    ),
    preset(
      VIEW,
      "sky-balloons-rock-other",
      { ...params, t: 4.212, px: 48 },
      { width: 1280, height: 720 },
    ),
    preset(VIEW, "sky-balloons-turning", { ...params, t: 5.4 }),
    preset(VIEW, "sky-balloons-turned", { ...params, t: 8 }),
    preset(VIEW, "sky-balloons-first-flight", { ...params, t: STAGE_SECONDS + 1 }),
    preset(VIEW, "sky-balloons-two-planks", { ...params, t: 2 * STAGE_SECONDS + 1 }),
    preset(VIEW, "sky-balloons-three-baskets", { ...params, t: 3 * STAGE_SECONDS + 1 }),
    preset(VIEW, "sky-balloons-paper-windmill", { ...params, t: 4 * STAGE_SECONDS + 1 }),
    preset(
      VIEW,
      "sky-balloons-game-scale",
      { ...params, t: 1, px: 52 },
      { width: 1280, height: 720 },
    ),
    preset(VIEW, "sky-balloons-balloon", { ...params, keys: ["env:sky-balloons"], t: 1 }),
    preset(VIEW, "sky-balloons-planks", { ...params, keys: ["prop:turning-plank"], t: 1 }),
  ],
  build,
};
