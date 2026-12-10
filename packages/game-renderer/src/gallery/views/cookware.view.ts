import {
  Box3,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
  type Object3D,
} from "three";
import { setCookwareLiquid, type LiquidKind } from "../../cookware/liquid";
import { setSteamerLid } from "../../cookware/steamer";
import { createStackMesh, setStackCounts } from "../../cookware/stacks";
import { bakeParts } from "../../geometry";
import { getModelMeta } from "../../meta";
import { FOOD, THEMES } from "../../style/palette";
import { DIMENSIONS } from "../../style/proportions";
import type { ModelKey } from "../../keys";
import { preset } from "./preset";
import type { GalleryContext, GalleryPreset, GalleryView } from "./types";

const VIEW = "cookware-detail";
const COLUMN = 1.25;
const ROW = 1.5;
const ROW_ON_COUNTER = 1.8;
const COUNTER_KEY = "station:counter";
const HOLD_KEY = "chef:tomato";

interface Column {
  readonly label: string;
  readonly key: ModelKey;
  readonly liquid: LiquidKind;
}

/** Each vessel empty, half full and full, with the liquid it would show. */
const COLUMNS: readonly Column[] = [
  { label: "pot water", key: "cookware:pot", liquid: "water" },
  { label: "pot broth", key: "cookware:pot", liquid: "broth" },
  { label: "pot curry", key: "cookware:pot", liquid: "curry" },
  { label: "pan oil", key: "cookware:pan", liquid: "oil" },
  { label: "steamer", key: "cookware:steamer", liquid: "water" },
  { label: "plate", key: "container:plate", liquid: "none" },
  { label: "bowl", key: "container:bowl", liquid: "none" },
  { label: "dirty plate", key: "container:plate:dirty", liquid: "none" },
  { label: "dirty bowl", key: "container:bowl:dirty", liquid: "none" },
];
const FILL_ROWS = ["empty", "half", "full"] as const;
const PLACEHOLDER_COLORS = [
  FOOD.carrot.raw,
  FOOD.bread.raw,
  FOOD.herbs.raw,
  FOOD.beef.raw,
] as const;
const PLACEHOLDER = { width: 0.3, height: 0.2 } as const;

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

function shade(object: Object3D): void {
  object.traverse((child) => {
    if (child instanceof Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

/** A box the size of the blockout ingredient, scaled by the vessel's contentScale, standing at a content anchor. */
function placeholder(ctx: GalleryContext, index: number, scale: number): Mesh {
  const color = PLACEHOLDER_COLORS[index % PLACEHOLDER_COLORS.length] ?? FOOD.carrot.raw;
  const geometry = ctx.kit.geometries.get(`gallery:placeholder:${color}`, () =>
    bakeParts([
      {
        shape: {
          kind: "roundedBox",
          size: [PLACEHOLDER.width, PLACEHOLDER.height, PLACEHOLDER.width],
          radius: 0.03,
          segments: 1,
        },
        color,
        position: [0, PLACEHOLDER.height / 2, 0],
      },
    ]),
  );
  const mesh = new Mesh(geometry, ctx.kit.materials.matte);
  mesh.scale.setScalar(scale);
  mesh.castShadow = true;
  return mesh;
}

async function counterTop(ctx: GalleryContext): Promise<number> {
  const sample = await ctx.kit.registry.create(COUNTER_KEY, { theme: ctx.params.theme });
  return getModelMeta(sample)?.anchors.top?.[1] ?? DIMENSIONS.counterTop;
}

async function putOnCounter(
  ctx: GalleryContext,
  content: Group,
  model: Object3D,
  x: number,
  z: number,
  top: number,
): Promise<void> {
  const counter = await ctx.kit.registry.create(COUNTER_KEY, { theme: ctx.params.theme });
  counter.position.set(x, 0, z);
  shade(counter);
  content.add(counter);
  model.position.set(x, top, z);
}

async function buildContents(ctx: GalleryContext, content: Group): Promise<void> {
  const rowSpacing = ctx.params.onCounter ? ROW_ON_COUNTER : ROW;
  const top = ctx.params.onCounter ? await counterTop(ctx) : 0;
  for (const [c, column] of COLUMNS.entries()) {
    for (const [r, fill] of FILL_ROWS.entries()) {
      const model = await ctx.kit.registry.create(column.key, { theme: ctx.params.theme });
      const meta = getModelMeta(model);
      const anchors = meta?.anchors.contents ?? [];
      const shown =
        fill === "empty" ? 0 : fill === "half" ? Math.ceil(anchors.length / 2) : anchors.length;
      anchors.slice(0, shown).forEach(([ax, ay, az], i) => {
        const piece = placeholder(ctx, i, meta?.anchors.contentScale ?? 1);
        piece.position.set(ax, ay, az);
        model.add(piece);
      });
      const wanted = shown > 0 ? column.liquid : "none";
      setCookwareLiquid(model, wanted);
      const x = (c - (COLUMNS.length - 1) / 2) * COLUMN;
      const z = (r - 1) * rowSpacing;
      if (ctx.params.onCounter) await putOnCounter(ctx, content, model, x, z, top);
      else model.position.set(x, 0, z);
      shade(model);
      content.add(model);
      if (r === 0) {
        ctx.addLabel(
          column.label,
          new Vector3(x, 0, -rowSpacing - (ctx.params.onCounter ? 1.1 : 0.62)),
          {
            blockout: meta?.blockout === true,
          },
        );
      }
    }
  }
  FILL_ROWS.forEach((label, r) => {
    ctx.addLabel(
      label,
      new Vector3(-(COLUMNS.length / 2 + 0.2) * COLUMN, 0, (r - 1) * rowSpacing),
      {},
    );
  });
}

interface StackCell {
  readonly label: string;
  readonly kind: "plate" | "bowl";
  readonly dirty: boolean;
  readonly count: number;
}
function cells(kind: "plate" | "bowl", dirty: boolean, counts: readonly number[]): StackCell[] {
  const name = `${dirty ? "dirty " : ""}${kind}s`;
  return counts.map((count) => ({ label: `${name} ${count}`, kind, dirty, count }));
}
const STACK_ROWS: readonly (readonly StackCell[])[] = [
  [...cells("plate", false, [1, 2, 3, 5, 10]), ...cells("bowl", false, [1, 3, 8])],
  [...cells("plate", true, [1, 2, 3, 10]), ...cells("bowl", true, [1, 4])],
];
const STACK_COLUMN = 0.95;
const STACK_ROW = 1.6;

/** The steamer with its lid open and closed, two contents each, on the floor and on a counter. */
async function buildLid(ctx: GalleryContext, content: Group): Promise<void> {
  const top = await counterTop(ctx);
  const cells = [
    { label: "lid open", open: true, counter: false },
    { label: "lid closed", open: false, counter: false },
    { label: "lid open on counter", open: true, counter: true },
    { label: "lid closed on counter", open: false, counter: true },
  ];
  for (const [i, cell] of cells.entries()) {
    const model = await ctx.kit.registry.create("cookware:steamer", { theme: ctx.params.theme });
    const meta = getModelMeta(model);
    meta?.anchors.contents?.forEach(([ax, ay, az], j) => {
      const piece = placeholder(ctx, j, meta.anchors.contentScale ?? 1);
      piece.position.set(ax, ay, az);
      model.add(piece);
    });
    setSteamerLid(model, cell.open);
    const x = (i - 1.5) * 1.5;
    if (cell.counter) await putOnCounter(ctx, content, model, x, 0, top);
    else model.position.set(x, 0, 0);
    shade(model);
    content.add(model);
    ctx.addLabel(cell.label, new Vector3(x, 0, 0.75), {});
  }
}

async function buildStacks(ctx: GalleryContext, content: Group): Promise<void> {
  const columns = Math.max(...STACK_ROWS.map((row) => row.length + 2));
  const place = (object: Object3D, label: string, c: number, r: number): void => {
    const x = (c - (columns - 1) / 2) * STACK_COLUMN;
    const z = (r - (STACK_ROWS.length - 1) / 2) * STACK_ROW;
    object.position.set(x, 0, z);
    content.add(object);
    ctx.addLabel(label, new Vector3(x, 0, z + 0.55), {});
  };
  for (const [r, row] of STACK_ROWS.entries()) {
    row.forEach((cell, c) => {
      const mesh = createStackMesh(
        ctx.kit,
        cell.kind,
        cell.dirty,
        cell.kind === "plate" ? 10 : 8,
        cell.kind === "plate" ? 0.03 : 0.06,
      );
      setStackCounts(mesh, { plates: cell.count, bowls: cell.count });
      place(mesh, cell.label, c, r);
    });
  }
  const mixed = [
    { label: "dirty stack (default)", plates: 3, bowls: 1 },
    { label: "dirty stack (full)", plates: 10, bowls: 8 },
  ];
  for (const [i, spec] of mixed.entries()) {
    const stack = await ctx.kit.registry.create("item:dirty-stack");
    setStackCounts(stack, { plates: spec.plates, bowls: spec.bowls });
    place(stack, spec.label, columns - 2 + i, 1);
  }
}

async function buildItems(ctx: GalleryContext, content: Group): Promise<void> {
  const top = await counterTop(ctx);
  const spacing = 1.6;
  const floorOne = await ctx.kit.registry.create("item:extinguisher");
  floorOne.position.set(-spacing * 1.5, 0, 0);
  const onCounter = await ctx.kit.registry.create("item:extinguisher");
  await putOnCounter(ctx, content, onCounter, -spacing * 0.5, 0, top);
  const chef = await ctx.kit.registry.create(HOLD_KEY);
  chef.position.set(spacing * 0.5, 0, 0);
  const held = await ctx.kit.registry.create("item:extinguisher");
  held.position.set(spacing * 0.5, DIMENSIONS.carryHeight, 0.42);
  const backView = await ctx.kit.registry.create("item:extinguisher");
  backView.rotation.y = Math.PI;
  backView.position.set(spacing * 1.5, 0, 0);
  const cells: [Object3D, string, number][] = [
    [floorOne, "on the floor", -spacing * 1.5],
    [onCounter, "on a counter", -spacing * 0.5],
    [chef, "held at carry height", spacing * 0.5],
    [held, "", spacing * 0.5],
    [backView, "turned around", spacing * 1.5],
  ];
  for (const [object, label, x] of cells) {
    shade(object);
    content.add(object);
    if (label !== "") {
      ctx.addLabel(label, new Vector3(x, 0, 0.9), {
        blockout: getModelMeta(object)?.blockout === true,
      });
    }
  }
}

async function build(ctx: GalleryContext): Promise<Box3> {
  const content = new Group();
  ctx.scene.add(content);
  const family = ctx.params.family;
  if (ctx.params.keys?.includes("cookware:steamer")) await buildLid(ctx, content);
  else if (family === "container") await buildStacks(ctx, content);
  else if (family === "item") await buildItems(ctx, content);
  else await buildContents(ctx, content);
  ctx.scene.updateMatrixWorld(true);
  const box = new Box3().setFromObject(content);
  const size = box.getSize(new Vector3());
  const floor = floorFor(ctx, size.x + 1.2, size.z + 1.2);
  floor.position.set((box.min.x + box.max.x) / 2, 0, (box.min.z + box.max.z) / 2);
  floor.updateMatrixWorld(true);
  return box.union(new Box3().setFromObject(floor));
}

const p = (name: string, params: Parameters<typeof preset>[2]): GalleryPreset =>
  preset(VIEW, name, params);

/** family picks the sheet: "cookware" shows vessels with contents, "container" the plate and bowl stacks, "item" the extinguisher. */
export const view: GalleryView = {
  name: VIEW,
  presets: [
    p("cookware-contents", { family: "cookware", px: 90 }),
    p("cookware-contents-night", { family: "cookware", px: 90, theme: "night-market" }),
    p("cookware-counter", { family: "cookware", px: 60, onCounter: true }),
    p("cookware-counter-night", {
      family: "cookware",
      px: 60,
      onCounter: true,
      theme: "night-market",
    }),
    preset(VIEW, "cookware-zoom", { family: "cookware", px: 200 }, { width: 2700, height: 1100 }),
    p("steamer-lid", { keys: ["cookware:steamer"], px: 200 }),
    p("steamer-lid-night", { keys: ["cookware:steamer"], px: 200, theme: "night-market" }),
    preset(VIEW, "stacks-zoom", { family: "container", px: 200 }, { width: 2700, height: 1100 }),
    p("stacks", { family: "container", px: 90 }),
    p("stacks-night", { family: "container", px: 90, theme: "night-market" }),
    p("extinguisher", { family: "item", px: 100 }),
    p("extinguisher-night", { family: "item", px: 100, theme: "night-market" }),
  ],
  build,
};
