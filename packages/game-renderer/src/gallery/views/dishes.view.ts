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
import { RECIPE_IDS, type CookwareId, type IngredientId, type IngredientState } from "../../keys";
import { getModelMeta } from "../../meta";
import { THEMES } from "../../style/palette";
import { DIMENSIONS } from "../../style/proportions";
import { preset } from "./preset";
import type { GalleryContext, GalleryView } from "./types";

const VIEW = "dish-sheets";
/** At game scale a caption would cover the dish: captions only when the sheet is zoomed in. */
const LABEL_MIN_PX = 100;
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

/** The six finished dishes (or the listed keys), one row at game scale, three columns when zoomed in, on counters or the floor. */
async function buildDishes(ctx: GalleryContext, content: Group): Promise<void> {
  const keys = ctx.params.keys ?? RECIPE_IDS.map((id) => `dish:${id}`);
  const zoomed = ctx.params.px === null || ctx.params.px > LABEL_MIN_PX;
  const columns = zoomed ? Math.min(3, keys.length) : keys.length;
  const rows = Math.ceil(keys.length / columns);
  let top = 0;
  if (ctx.params.onCounter) {
    const sample = await ctx.kit.registry.create(COUNTER_KEY, { theme: ctx.params.theme });
    top = getModelMeta(sample)?.anchors.top?.[1] ?? DIMENSIONS.counterTop;
  }
  for (const [i, key] of keys.entries()) {
    const x = ((i % columns) - (columns - 1) / 2) * SPACING;
    const z = (Math.floor(i / columns) - (rows - 1) / 2) * SPACING * 1.1;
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
      ctx.addLabel(key, new Vector3(x, top, z + 0.5), {
        blockout: getModelMeta(dish)?.blockout === true,
      });
    }
  }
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

const game = { width: 420, height: 200 } as const;
const close = { width: 1000, height: 760 } as const;

/** `family: "container"` selects the arrangement sheet; px 50 with `onCounter` is the game scale. */
export const view: GalleryView = {
  name: VIEW,
  presets: [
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
    preset(VIEW, "dishes-close", { px: 230 }, close),
    preset(VIEW, "dishes-close-night", { px: 230, theme: "night-market" }, close),
    preset(VIEW, "dishes-close-floating", { px: 230, theme: "floating-restaurant" }, close),
    preset(VIEW, "dishes-arrange", { family: "container", px: 100 }, { width: 1150, height: 1450 }),
  ],
  build,
};
