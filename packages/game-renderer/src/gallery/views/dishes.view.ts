import {
  Box3,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
  type Object3D,
} from "three";
import { arrangeContents } from "../../dishes/arrange";
import { liquidFor, setCookwareLiquid } from "../../cookware/liquid";
import { dishFamilies } from "../../dishes/table";
import { createChef } from "../../animation/chef-rig";
import { layoutFromAscii } from "../../environments/ascii-layout";
import { LEVEL_FIXTURES } from "../../environments/fixtures";
import { buildLevel, tileToWorld } from "../../environments/level-builder";
import {
  CHEF_IDS,
  RECIPE_IDS,
  type CookwareId,
  type IngredientId,
  type IngredientState,
  type LevelTheme,
  type ModelKey,
  type SlotIndex,
  type StationType,
} from "../../keys";
import { getModelMeta } from "../../meta";
import { THEMES } from "../../style/palette";
import { DIMENSIONS } from "../../style/proportions";
import { preset } from "./preset";
import type { GalleryContext, GalleryView } from "./types";

const VIEW = "dish-sheets";
/** At game scale a caption would cover the dish: captions only when the sheet is zoomed in. */
const LABEL_MIN_PX = 100;
const COLUMNS = 4;
const SPACING = 1;
const COUNTER_KEY = "station:counter";

function shade(object: Object3D): void {
  object.traverse((child) => {
    if (child instanceof Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

function floorFor(ctx: GalleryContext, width: number, depth: number): Mesh {
  const floor = new Mesh(
    new PlaneGeometry(width, depth),
    new MeshStandardMaterial({ color: THEMES[ctx.params.theme].floorA, roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  ctx.scene.add(floor);
  return floor;
}

/** The cells of a sheet: the listed keys in rows of four, or every dish with one row per family. */
function sheetRows(keys: readonly ModelKey[] | null): (readonly ModelKey[])[] {
  if (keys === null) return dishFamilies().map(({ dishes }) => dishes.map((id) => `dish:${id}`));
  const rows: (readonly ModelKey[])[] = [];
  for (let i = 0; i < keys.length; i += COLUMNS) rows.push(keys.slice(i, i + COLUMNS));
  return rows;
}

/** Finished dishes in rows, on counters or the floor. */
async function buildDishes(ctx: GalleryContext, content: Group): Promise<void> {
  const rows = sheetRows(ctx.params.keys);
  const columns = Math.max(...rows.map((row) => row.length));
  const zoomed = ctx.params.px === null || ctx.params.px >= LABEL_MIN_PX;
  let top = 0;
  if (ctx.params.onCounter) {
    const sample = await ctx.kit.registry.create(COUNTER_KEY, { theme: ctx.params.theme });
    top = getModelMeta(sample)?.anchors.top?.[1] ?? DIMENSIONS.counterTop;
  }
  for (const [r, row] of rows.entries()) {
    for (const [c, key] of row.entries()) {
      const x = (c - (columns - 1) / 2) * (zoomed ? SPACING * 0.86 : SPACING);
      const z = (r - (rows.length - 1) / 2) * SPACING * 1.1;
      if (ctx.params.onCounter) {
        const counter = await ctx.kit.registry.create(COUNTER_KEY, { theme: ctx.params.theme });
        counter.position.set(x, 0, z);
        shade(counter);
        content.add(counter);
      }
      const dish = await ctx.kit.registry.create(key, { theme: ctx.params.theme });
      dish.position.set(x, top, z);
      shade(dish);
      content.add(dish);
      if (zoomed) {
        ctx.addLabel(key.replace("dish:", ""), new Vector3(x, top, z + 0.4), {
          blockout: getModelMeta(dish)?.blockout === true,
        });
      }
    }
  }
}

/** The stations in the order the dishes fill them: the free counters first, then whatever else has a top. */
const STATION_ORDER: readonly StationType[] = ["counter", "board", "serving-window", "crate"];

/** A real kitchen with a finished dish on its counters, boards and crates, framed by the game camera, a chef on each spawn. */
async function buildKitchen(ctx: GalleryContext, id: LevelTheme): Promise<Box3> {
  const fixture = LEVEL_FIXTURES[id];
  const layout = layoutFromAscii(id, fixture.rows, fixture.crates);
  const level = buildLevel(ctx.kit, layout);
  ctx.scene.add(level.root);
  const keys = ctx.params.keys ?? RECIPE_IDS.map((dish) => `dish:${dish}`);
  const places = STATION_ORDER.flatMap((type) => layout.stations.filter((s) => s.type === type));
  for (const [i, station] of places.entries()) {
    const key = keys[i];
    if (key === undefined) break;
    const dish = await ctx.kit.registry.create(key, { theme: id });
    level.itemAnchor(station.id, dish.position);
    shade(dish);
    level.root.add(dish);
  }
  for (const [y, row] of fixture.rows.entries()) {
    for (let x = 0; x < row.length; x += 1) {
      const slot = Number(row.charAt(x)) - 1;
      if (!(slot >= 0 && slot <= 3)) continue;
      const rig = createChef(ctx.kit, CHEF_IDS[slot] ?? "tomato", { slot: slot as SlotIndex });
      tileToWorld(x, y, rig.root.position);
      level.root.add(rig.root);
    }
  }
  ctx.scene.updateMatrixWorld(true);
  return level.bounds.clone();
}

interface Content {
  readonly id: IngredientId;
  readonly state: IngredientState;
}
/** What goes in, in order: a base first, then toppings (the sheet's "1, 2, 3 ..." take the first n). */
const CONTENTS: readonly Content[] = [
  { id: "rice", state: "cooked" },
  { id: "carrot", state: "chopped" },
  { id: "onion", state: "chopped" },
  { id: "beef", state: "chopped" },
  { id: "herbs", state: "chopped" },
  { id: "egg", state: "cooked" },
];
const SPILL = 2;

interface Holder {
  readonly label: string;
  readonly key: string;
  /** What the liquid row shows: a liquid ingredient in a plate or bowl, the vessel's own surface in cookware. */
  readonly liquid: Content | CookwareId;
}
const HOLDERS: readonly Holder[] = [
  { label: "plate", key: "container:plate", liquid: { id: "curry-block", state: "cooked" } },
  { label: "bowl", key: "container:bowl", liquid: { id: "soup-bones", state: "cooked" } },
  { label: "pot", key: "cookware:pot", liquid: "pot" },
  { label: "pan", key: "cookware:pan", liquid: "pan" },
  { label: "steamer", key: "cookware:steamer", liquid: "steamer" },
];

async function ingredient(ctx: GalleryContext, item: Content): Promise<Object3D> {
  const look = item.state === "cooked" && item.id === "egg" ? "cooked:boil" : item.state;
  return ctx.kit.registry.create(`ingredient:${item.id}:${look}`, { theme: ctx.params.theme });
}

/** Every container with 1, 2, 3 ... items, without a liquid and with one; the last columns hold more items than slots. */
async function buildArrangement(ctx: GalleryContext, content: Group): Promise<void> {
  const widest = Math.max(
    ...(await Promise.all(
      HOLDERS.map(
        async (h) =>
          getModelMeta(await ctx.kit.registry.create(h.key))?.anchors.contents?.length ?? 1,
      ),
    )),
  );
  const columns = widest + SPILL;
  let row = 0;
  for (const holder of HOLDERS) {
    for (const withLiquid of [false, true]) {
      const z = row * 1.15;
      row += 1;
      ctx.addLabel(
        `${holder.label}${withLiquid ? " + liquid" : ""}`,
        new Vector3(-(columns / 2 + 0.4) * SPACING, 0, z),
        {},
      );
      for (let n = 1; n <= columns; n += 1) {
        const x = (n - 1 - (columns - 1) / 2) * SPACING;
        const model = await ctx.kit.registry.create(holder.key, { theme: ctx.params.theme });
        model.position.set(x, 0, z);
        const items: Object3D[] = [];
        const contents: Content[] = [];
        if (withLiquid && typeof holder.liquid !== "string") {
          items.push(await ingredient(ctx, holder.liquid));
        }
        for (const item of CONTENTS.slice(0, n)) {
          items.push(await ingredient(ctx, item));
          contents.push(item);
        }
        arrangeContents(model, items);
        if (typeof holder.liquid === "string") {
          const kind = withLiquid
            ? liquidFor(
                holder.liquid,
                [
                  ...contents,
                  ...(holder.liquid === "pot"
                    ? [{ id: "soup-bones" as const, state: "cooked" as const }]
                    : []),
                ].map((c) => ({ ingredient: c.id, state: c.state })),
              )
            : "none";
          setCookwareLiquid(model, kind);
        }
        shade(model);
        content.add(model);
        if (row === 1) ctx.addLabel(String(n), new Vector3(x, 0, z - 0.55), {});
      }
    }
  }
}

async function build(ctx: GalleryContext): Promise<Box3> {
  if (ctx.params.level !== null) return buildKitchen(ctx, ctx.params.level);
  const content = new Group();
  ctx.scene.add(content);
  if (ctx.params.family === "container") await buildArrangement(ctx, content);
  else await buildDishes(ctx, content);
  ctx.scene.updateMatrixWorld(true);
  const box = new Box3().setFromObject(content);
  const size = box.getSize(new Vector3());
  const floor = floorFor(ctx, size.x + 1.2, size.z + 1.2);
  floor.position.set((box.min.x + box.max.x) / 2, 0, (box.min.z + box.max.z) / 2);
  floor.updateMatrixWorld(true);
  return box.union(new Box3().setFromObject(floor));
}

const all = { width: 860, height: 640 } as const;
const game = { width: 460, height: 340 } as const;
const window720 = { width: 1280, height: 720 } as const;

/** One large sheet per family. */
const FAMILY_PRESETS = dishFamilies().map(({ family, dishes }) =>
  preset(
    VIEW,
    `dishes-${family}`,
    { keys: dishes.map((id) => `dish:${id}`), px: 240 },
    { width: 940, height: Math.ceil(dishes.length / COLUMNS) * 216 + 130 },
  ),
);

/**
 * `family: "container"` selects the arrangement sheet, `level` a kitchen full of dishes; px 50 with `onCounter` is the
 * game scale. Without `keys` a sheet shows every dish, one row per family.
 */
export const view: GalleryView = {
  name: VIEW,
  presets: [
    ...FAMILY_PRESETS,
    preset(VIEW, "dishes-all", { px: 100 }, all),
    preset(VIEW, "dishes-all-night", { px: 100, theme: "night-market" }, all),
    preset(VIEW, "dishes-all-floating", { px: 100, theme: "floating-restaurant" }, all),
    preset(VIEW, "dishes-game-scale", { px: 50, onCounter: true }, game),
    preset(
      VIEW,
      "dishes-game-scale-night",
      { px: 50, onCounter: true, theme: "night-market" },
      game,
    ),
    preset(
      VIEW,
      "dishes-game-scale-floating",
      { px: 50, onCounter: true, theme: "floating-restaurant" },
      game,
    ),
    preset(VIEW, "dishes-kitchen", { level: "starter-kitchen", t: 1 }, window720),
    preset(
      VIEW,
      "dishes-kitchen-night",
      { level: "night-market", theme: "night-market", t: 1 },
      window720,
    ),
    preset(VIEW, "dishes-arrange", { family: "container", px: 100 }, { width: 1150, height: 1450 }),
  ],
  build,
};
