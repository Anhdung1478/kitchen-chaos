import { Box3, Group, Mesh, Vector3, type Object3D } from "three";
import { createChef } from "../../animation/chef-rig";
import { setStackCounts } from "../../cookware/stacks";
import { dressBowls } from "../../dishes/bowls";
import { layoutFromAscii } from "../../environments/ascii-layout";
import { facingYaw } from "../../environments/facing";
import { LEVEL_FIXTURES } from "../../environments/fixtures";
import { buildLevel, tileToWorld } from "../../environments/level-builder";
import { joinedSide } from "../../environments/washing";
import {
  CHEF_IDS,
  type LevelTheme,
  type ModelKey,
  type SlotIndex,
  type StationType,
} from "../../keys";
import { getModelMeta } from "../../meta";
import { floorGeometry } from "../../stations/tiles";
import { DIMENSIONS } from "../../style/proportions";
import type { Facing, LevelLayout, LevelStationLayout } from "../../types";
import { preset } from "./preset";
import type { GalleryContext, GalleryPreset, GalleryView } from "./types";

/**
 * Everything about washing dishes. The `family` parameter picks the sheet:
 * - container: every pile of dishes in the game, a row each, growing from left to right;
 * - dish: the same with the dark bowls of a kitchen that serves ramen;
 * - station: the sink and its dish rack joined on each side, with 0, 1, 3 and all the dishes the rack can hold;
 * - env: a whole kitchen with a dish rack beside its sink, framed as in the game.
 */
const VIEW = "washing";

/** A sink and its rack: the way each faces, and the cell of the sink seen from the rack. */
interface Pair {
  readonly label: string;
  readonly rack: Facing;
  readonly sink: Facing;
  readonly step: readonly [number, number];
}
const PAIRS: readonly Pair[] = [
  { label: "sink right", rack: 0, sink: 0, step: [1, 0] },
  { label: "sink left, seen from behind", rack: 2, sink: 2, step: [-1, 0] },
  { label: "sink above", rack: 3, sink: 3, step: [0, -1] },
  { label: "sink below", rack: 1, sink: 1, step: [0, 1] },
  { label: "round a corner", rack: 0, sink: 3, step: [0, -1] },
];
const RACK_COUNTS: readonly Counts[] = [
  { plates: 0, bowls: 0 },
  { plates: 1, bowls: 1 },
  { plates: 3, bowls: 3 },
  { plates: 10, bowls: 8 },
];
/** The cell in front of a station that faces so. */
const AHEAD: Readonly<Record<Facing, readonly [number, number]>> = {
  0: [0, 1],
  1: [1, 0],
  2: [0, -1],
  3: [-1, 0],
};

/** Each pair as a little level, so that the level builder joins the two, with a chef at every full rack. */
function pairLayout(theme: LevelTheme): LevelLayout {
  const [width, height] = [4 * RACK_COUNTS.length, 4 * PAIRS.length];
  const stations = PAIRS.flatMap((pair, r) =>
    RACK_COUNTS.flatMap((_, c): LevelStationLayout[] => {
      const [x, y] = [4 * c + 1, 4 * r + 1 + (pair.step[1] < 0 ? 1 : 0)];
      const id = 2 * (r * RACK_COUNTS.length + c);
      return [
        { id: id + 1, type: "dish-rack", x, y, facing: pair.rack },
        {
          id: id + 2,
          type: "sink",
          x: x + pair.step[0],
          y: y + pair.step[1],
          facing: pair.sink,
        },
      ];
    }),
  );
  return { theme, width, height, tiles: Array(width * height).fill("floor"), stations };
}

async function buildPairs(ctx: GalleryContext, content: Group): Promise<void> {
  const theme = ctx.params.theme;
  const layout = pairLayout(theme);
  const tiles = [false, true].map((odd) => floorGeometry(ctx.kit, theme, odd));
  for (let i = 0; i < layout.tiles.length; i += 1) {
    const [x, y] = [i % layout.width, Math.floor(i / layout.width)];
    const mesh = new Mesh(tiles[(x + y) % 2], ctx.kit.materials.matte);
    mesh.position.set(x, 0, y);
    mesh.receiveShadow = true;
    content.add(mesh);
  }
  for (const s of layout.stations) {
    const joined = joinedSide(layout, s, s.facing ?? 0);
    const model = await ctx.kit.registry.create(`station:${s.type}`, {
      theme,
      ...(joined !== undefined ? { joined } : {}),
    });
    model.position.set(s.x, 0, s.y);
    model.rotation.y = facingYaw(s.facing ?? 0);
    const column = Math.floor(s.x / 4);
    const counts = RACK_COUNTS[column] ?? { plates: 0, bowls: 0 };
    setStackCounts(model, counts);
    content.add(model);
    if (s.type !== "dish-rack" || column !== RACK_COUNTS.length - 1) continue;
    const [dx, dy] = AHEAD[s.facing ?? 0];
    const chef = await ctx.kit.registry.create("chef:basil");
    chef.position.set(s.x + dx * 0.85, 0, s.y + dy * 0.85);
    chef.rotation.y = facingYaw(s.facing ?? 0) + Math.PI;
    content.add(chef);
  }
  PAIRS.forEach((pair, r) => ctx.addLabel(pair.label, new Vector3(0.6, 0, 4 * r + 3)));
}

/** A kitchen of each kind with a counter beside its sink made the rack. */
const KITCHENS: Partial<Record<LevelTheme, readonly [row: number, from: string, to: string]>> = {
  "starter-kitchen": [8, "#CPCKCDCXCCCC#", "#CPRKDCCXCCCC#"],
  "night-market": [6, "#C.3........4.C#", "#R.3........4.C#"],
  "floating-restaurant": [2, "#t......C......C#", "#t......C......R#"],
};

function buildKitchen(ctx: GalleryContext): Box3 {
  const theme = ctx.params.theme;
  const fixture = LEVEL_FIXTURES[theme];
  const [at, from, to] = KITCHENS[theme] ?? [-1, "", ""];
  const rows = fixture.rows.map((row, y) => (y === at ? row.replace(from, to) : row));
  const layout = layoutFromAscii(theme, rows, fixture.crates);
  const level = buildLevel(ctx.kit, layout);
  ctx.scene.add(level.root);
  level.setGangplank(1, false);
  const counts: Partial<Record<StationType, Counts>> = {
    sink: { plates: 2, bowls: 1 },
    "dish-rack": { plates: 3, bowls: 2 },
    "dirty-return": { plates: 2, bowls: 1 },
    "plate-stack": { plates: 4, bowls: 0 },
    "bowl-stack": { plates: 0, bowls: 3 },
  };
  for (const s of layout.stations) {
    const shown = counts[s.type];
    if (shown !== undefined) setStackCounts(level.station(s.id), shown);
  }
  rows.forEach((row, y) => {
    for (const [x, symbol] of [...row].entries()) {
      const slot = "1234".indexOf(symbol);
      if (slot < 0) continue;
      const rig = createChef(ctx.kit, CHEF_IDS[slot] ?? "tomato", { slot: slot as SlotIndex });
      tileToWorld(x, y, rig.root.position);
      level.root.add(rig.root);
    }
  });
  return level.bounds.clone();
}

/** What a pile holds. */
interface Counts {
  readonly plates: number;
  readonly bowls: number;
}

/** A floor of real tiles under the content, checkered. */
function tileFloor(ctx: GalleryContext, content: Group, box: Box3): void {
  const tiles = [false, true].map((odd) => floorGeometry(ctx.kit, ctx.params.theme, odd));
  for (let x = Math.floor(box.min.x); x <= Math.ceil(box.max.x); x += 1) {
    for (let z = Math.floor(box.min.z); z <= Math.ceil(box.max.z); z += 1) {
      const mesh = new Mesh(tiles[Math.abs(x + z) % 2], ctx.kit.materials.matte);
      mesh.position.set(x, 0, z);
      mesh.receiveShadow = true;
      content.add(mesh);
    }
  }
}

const PILE_ROWS: readonly {
  readonly key: ModelKey;
  readonly label: string;
  readonly counts: readonly Counts[];
}[] = [
  {
    key: "station:plate-stack",
    label: "clean plates",
    counts: [1, 2, 3, 5, 10].map((plates) => ({ plates, bowls: 0 })),
  },
  {
    key: "station:bowl-stack",
    label: "clean bowls",
    counts: [1, 2, 3, 5, 8].map((bowls) => ({ plates: 0, bowls })),
  },
  {
    key: "station:dirty-return",
    label: "dirty return",
    counts: [
      { plates: 1, bowls: 0 },
      { plates: 2, bowls: 1 },
      { plates: 3, bowls: 2 },
      { plates: 5, bowls: 3 },
      { plates: 10, bowls: 8 },
    ],
  },
  {
    key: "station:sink",
    label: "sink",
    counts: [
      { plates: 1, bowls: 0 },
      { plates: 2, bowls: 1 },
      { plates: 3, bowls: 2 },
      { plates: 4, bowls: 3 },
      { plates: 6, bowls: 4 },
    ],
  },
  {
    key: "item:dirty-stack",
    label: "carried",
    counts: [
      { plates: 1, bowls: 0 },
      { plates: 2, bowls: 1 },
      { plates: 3, bowls: 2 },
      { plates: 5, bowls: 3 },
      { plates: 10, bowls: 8 },
    ],
  },
];

async function buildPiles(ctx: GalleryContext, content: Group): Promise<void> {
  const theme = ctx.params.theme;
  for (const [r, row] of PILE_ROWS.entries()) {
    const z = (r - (PILE_ROWS.length - 1) / 2) * 2;
    for (const [c, counts] of row.counts.entries()) {
      const x = c * 2 - 4;
      let model: Object3D = await ctx.kit.registry.create(row.key, { theme });
      setStackCounts(model, counts);
      if (ctx.params.family === "dish") dressBowls(model, ctx.kit, ["ramen"]);
      if (getModelMeta(model)?.family === "item") {
        const pile = model;
        model = await ctx.kit.registry.create("station:counter", { theme });
        pile.position.y = DIMENSIONS.counterTop;
        model.add(pile);
      }
      model.position.set(x, 0, z);
      content.add(model);
    }
    ctx.addLabel(row.label, new Vector3(-5.2, 0, z));
  }
}

async function build(ctx: GalleryContext): Promise<Box3> {
  if (ctx.params.family === "env") return buildKitchen(ctx);
  const content = new Group();
  ctx.scene.add(content);
  if (ctx.params.family === "station") {
    await buildPairs(ctx, content);
    ctx.scene.updateMatrixWorld(true);
    return new Box3().setFromObject(content);
  }
  await buildPiles(ctx, content);
  ctx.scene.updateMatrixWorld(true);
  const box = new Box3().setFromObject(content);
  tileFloor(ctx, content, box);
  ctx.scene.updateMatrixWorld(true);
  return new Box3().setFromObject(content);
}

const p = (
  name: string,
  params: Parameters<typeof preset>[2],
  size?: Parameters<typeof preset>[3],
): GalleryPreset => preset(VIEW, name, params, size);

export const view: GalleryView = {
  name: VIEW,
  presets: [
    p("dish-rack", { family: "station", px: 95 }, { width: 1600, height: 1750 }),
    p(
      "dish-rack-night",
      { family: "station", px: 95, theme: "night-market" },
      { width: 1600, height: 1750 },
    ),
    p("dish-rack-zoom", { family: "station", px: 180 }, { width: 3000, height: 3200 }),
    p("washing-kitchen", { family: "env", t: 1 }, { width: 1280, height: 720 }),
    p(
      "washing-kitchen-night",
      { family: "env", t: 1, theme: "night-market" },
      { width: 1280, height: 720 },
    ),
    p(
      "washing-kitchen-floating",
      { family: "env", t: 1, theme: "floating-restaurant" },
      { width: 1280, height: 720 },
    ),
    p("piles", { family: "container", px: 150 }, { width: 1700, height: 1500 }),
    p("piles-ramen", { family: "dish", px: 90 }, { width: 1020, height: 900 }),
    p("piles-game", { family: "container", px: 70 }, { width: 800, height: 700 }),
    p(
      "piles-night",
      { family: "container", px: 150, theme: "night-market" },
      { width: 1700, height: 1500 },
    ),
    p(
      "piles-game-night",
      { family: "container", px: 70, theme: "night-market" },
      { width: 800, height: 700 },
    ),
  ],
  build,
};
