import {
  Box3,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
  type Object3D,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { IngredientLook, ModelKey, SlotIndex } from "../../keys";
import { getModelMeta } from "../../meta";
import { createContactShadow } from "../../overlays/contact-shadow";
import { createTargetHighlight } from "../../overlays/highlight";
import { createOverlayLayer } from "../../overlays/overlay-layer";
import type { RingKind } from "../../overlays/rings";
import { CHEF_STYLES, THEMES } from "../../style/palette";
import { preset } from "./preset";
import type { GalleryContext, GalleryPreset, GalleryView } from "./types";

const VIEW = "overlays";
const SPACING = 1.5;
const ROW_SPACING = 2.1;

type Scene = "rings" | "warning" | "highlight" | "models" | "shadows";

/**
 * The query has no key for "which scene", so the scene rides on `family`, the one enumerated parameter this view does
 * not otherwise need: station = rings over stations, cookware = the warning on pots, item = the highlight on simple
 * things, container = the highlight on real models (plate, pot, chef), chef = contact shadows.
 */
const SCENE_OF_FAMILY: Readonly<Partial<Record<GalleryContext["params"]["family"], Scene>>> = {
  station: "rings",
  cookware: "warning",
  item: "highlight",
  container: "models",
  chef: "shadows",
};
const FAMILY_OF_SCENE: Readonly<
  Record<Scene, "station" | "cookware" | "item" | "container" | "chef">
> = {
  rings: "station",
  warning: "cookware",
  highlight: "item",
  models: "container",
  shadows: "chef",
};

/**
 * The outline colour is a player slot, picked through `looks` (the only list parameter left): raw = slot 0 (coral),
 * chopped = 1 (sky), cooked = 2 (lime), burnt = 3 (sun).
 */
const LOOK_OF_SLOT: readonly IngredientLook[] = ["raw", "chopped", "cooked", "burnt"];

function slotOf(ctx: GalleryContext): SlotIndex {
  const first = ctx.params.looks === "all" ? undefined : ctx.params.looks[0];
  const index = first === undefined ? 0 : LOOK_OF_SLOT.indexOf(first);
  return (index < 0 ? 0 : index) as SlotIndex;
}

interface Stage {
  readonly ctx: GalleryContext;
  readonly content: Group;
  /** Creates the model, puts it in the scene and captions it when `label` is given. */
  place(key: ModelKey, x: number, z: number, y?: number, label?: string): Promise<Object3D>;
  /** Adds the floor and returns its bounds. */
  floor(width: number, depth: number): Box3;
}

function shade(object: Object3D): void {
  object.traverse((child) => {
    if (child instanceof Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

function makeStage(ctx: GalleryContext): Stage {
  const content = new Group();
  ctx.scene.add(content);
  const variant = { theme: ctx.params.theme };
  return {
    ctx,
    content,
    async place(key, x, z, y = 0, label) {
      const model = await ctx.kit.registry.create(key, variant);
      model.position.set(x, y, z);
      shade(model);
      content.add(model);
      if (label !== undefined) {
        ctx.addLabel(label, new Vector3(x, 0, z + 0.75), {
          blockout: getModelMeta(model)?.blockout === true,
        });
      }
      return model;
    },
    floor(width, depth) {
      const theme = THEMES[ctx.params.theme];
      const tiles = new Group();
      const a = new MeshStandardMaterial({ color: theme.floorA, roughness: 1 });
      const b = new MeshStandardMaterial({ color: theme.floorB, roughness: 1 });
      const geometry = new PlaneGeometry(1, 1);
      for (let ix = 0; ix < Math.ceil(width); ix += 1) {
        for (let iz = 0; iz < Math.ceil(depth); iz += 1) {
          const tile = new Mesh(geometry, (ix + iz) % 2 === 0 ? a : b);
          tile.rotation.x = -Math.PI / 2;
          tile.position.set(ix - width / 2 + 0.5, 0, iz - depth / 2 + 0.5);
          tile.receiveShadow = true;
          tiles.add(tile);
        }
      }
      ctx.scene.add(tiles);
      tiles.updateMatrixWorld(true);
      return new Box3().setFromObject(tiles);
    },
  };
}

function ringAnchor(model: Object3D): Vector3 {
  const anchor = getModelMeta(model)?.anchors.ring ?? [0, 1.15, 0];
  return new Vector3(
    model.position.x + anchor[0],
    model.position.y + anchor[1],
    model.position.z + anchor[2],
  );
}

function topOf(model: Object3D): number {
  return getModelMeta(model)?.anchors.top?.[1] ?? 0.62;
}

async function buildRings(stage: Stage): Promise<Box3> {
  const { ctx } = stage;
  const overlays = createOverlayLayer(ctx.kit);
  ctx.scene.add(overlays.root);
  const rows: readonly { kind: RingKind; station: ModelKey; label: string }[] = [
    { kind: "chop", station: "station:counter", label: "chop on counter" },
    { kind: "cook", station: "station:stove", label: "cook on stove" },
    { kind: "wash", station: "station:sink", label: "wash at sink" },
    { kind: "burn", station: "station:stove", label: "burn (flashing)" },
  ];
  const fractions = [0, 0.25, 0.5, 0.75, 1];
  const bounds = stage.floor(fractions.length * SPACING + 1.5, rows.length * ROW_SPACING + 1);
  for (const [r, row] of rows.entries()) {
    const z = (r - (rows.length - 1) / 2) * ROW_SPACING;
    ctx.addLabel(row.label, new Vector3(-(fractions.length * SPACING) / 2 - 0.2, 0, z + 0.7));
    for (const [c, share] of fractions.entries()) {
      const x = (c - (fractions.length - 1) / 2) * SPACING;
      const model = await stage.place(row.station, x, z, 0, `${Math.round(share * 100)}%`);
      overlays.setRing(`${r}-${c}`, ringAnchor(model), { kind: row.kind, progress: share });
    }
  }
  ctx.scene.updateMatrixWorld(true);
  return bounds
    .union(new Box3().setFromObject(stage.content))
    .expandByPoint(new Vector3(0, 1.8, 0));
}

async function buildWarning(stage: Stage): Promise<Box3> {
  const { ctx } = stage;
  const overlays = createOverlayLayer(ctx.kit);
  ctx.scene.add(overlays.root);
  const bounds = stage.floor(7, 4);
  const captions = ["cooking", "burn ring and badge", "badge only"];
  for (const [i, x] of [-1.6, 0, 1.6].entries()) {
    const stove = await stage.place("station:stove", x, 0, 0, captions[i]);
    await stage.place("cookware:pot", x, 0, topOf(stove));
    const at = ringAnchor(stove);
    if (i === 0) overlays.setRing("a", at, { kind: "cook", progress: 0.6 });
    if (i === 1) {
      overlays.setRing("b", at, { kind: "burn", progress: 0.75 });
      overlays.setWarning("b", at);
    }
    if (i === 2) overlays.setWarning("c", at);
  }
  ctx.scene.updateMatrixWorld(true);
  return bounds
    .union(new Box3().setFromObject(stage.content))
    .expandByPoint(new Vector3(0, 2.1, 0));
}

function tallObject(): Group {
  const group = new Group();
  const material = new MeshStandardMaterial({ color: CHEF_STYLES.taro.uniform, roughness: 0.8 });
  const body = new Mesh(new RoundedBoxGeometry(0.5, 1.2, 0.5, 2, 0.05), material);
  body.position.y = 0.6;
  const cap = new Mesh(new RoundedBoxGeometry(0.7, 0.2, 0.7, 2, 0.05), material);
  cap.position.y = 1.3;
  group.add(body, cap);
  shade(group);
  return group;
}

function highlightAll(ctx: GalleryContext, targets: readonly Object3D[]): void {
  const slot = slotOf(ctx);
  for (const target of targets) {
    const highlight = createTargetHighlight(ctx.kit);
    highlight.setSlot(slot);
    ctx.scene.add(highlight.root);
    highlight.setTarget(target);
  }
}

async function buildHighlight(stage: Stage): Promise<Box3> {
  const { ctx } = stage;
  const bounds = stage.floor(8, 4);
  const counter = await stage.place("station:counter", -2.6, 0, 0, "station");
  await stage.place("station:board", -1.2, 0);
  await stage.place("ingredient:carrot:raw", 0.2, 0, topOf(counter));
  const carrot = await stage.place("ingredient:carrot:raw", 1.4, 0.5, 0, "item");
  const tall = tallObject();
  tall.position.set(2.8, 0, 0);
  stage.content.add(tall);
  ctx.addLabel("tall object", new Vector3(2.8, 0, 0.75));
  highlightAll(ctx, [counter, carrot, tall]);
  ctx.scene.updateMatrixWorld(true);
  return bounds.union(new Box3().setFromObject(stage.content));
}

/** The real models a player aims at: a flat plate, a pot with a lid-less opening, a chef. */
async function buildModels(stage: Stage): Promise<Box3> {
  const { ctx } = stage;
  const bounds = stage.floor(7, 3.5);
  const plate = await stage.place("container:plate", -2, 0, 0, "plate");
  const pot = await stage.place("cookware:pot", -0.5, 0, 0, "pot");
  const chef = await stage.place("chef:tomato", 1, 0, 0, "chef");
  const board = await stage.place("station:board", 2.5, 0, 0, "board");
  highlightAll(ctx, [plate, pot, chef, board]);
  ctx.scene.updateMatrixWorld(true);
  return bounds.union(new Box3().setFromObject(stage.content));
}

async function buildShadows(stage: Stage): Promise<Box3> {
  const { ctx } = stage;
  const bounds = stage.floor(7, 3.5);
  const items: readonly { key: ModelKey; radius: number; x: number }[] = [
    { key: "ingredient:carrot:raw", radius: 0.16, x: -2.2 },
    { key: "container:plate", radius: 0.3, x: -0.7 },
    { key: "cookware:pot", radius: 0.42, x: 1 },
    { key: "chef:tomato", radius: 0.38, x: 2.5 },
  ];
  for (const item of items) {
    await stage.place(item.key, item.x, 0, 0, `radius ${item.radius}`);
    const shadow = createContactShadow(ctx.kit, item.radius);
    shadow.position.x = item.x;
    stage.content.add(shadow);
  }
  ctx.scene.updateMatrixWorld(true);
  return bounds.union(new Box3().setFromObject(stage.content));
}

const BUILDERS: Readonly<Record<Scene, (stage: Stage) => Promise<Box3>>> = {
  rings: buildRings,
  warning: buildWarning,
  highlight: buildHighlight,
  models: buildModels,
  shadows: buildShadows,
};

async function build(ctx: GalleryContext): Promise<Box3> {
  const scene = SCENE_OF_FAMILY[ctx.params.family] ?? "rings";
  return BUILDERS[scene](makeStage(ctx));
}

const p = (name: string, scene: Scene, params: Parameters<typeof preset>[2]): GalleryPreset =>
  preset(VIEW, name, { px: 50, ...params, family: FAMILY_OF_SCENE[scene] });

const THEME_SHORT = {
  "starter-kitchen": "starter",
  "night-market": "night",
  "floating-restaurant": "floating",
} as const;
const SLOT_NAME = ["coral", "sky", "lime", "sun"] as const;

/** Every slot colour on every theme the outline is judged on. */
const HIGHLIGHT_PRESETS: readonly GalleryPreset[] = (
  Object.keys(THEME_SHORT) as (keyof typeof THEME_SHORT)[]
).flatMap((theme) =>
  SLOT_NAME.map((slot, index) =>
    p(`overlays-highlight-${THEME_SHORT[theme]}-${slot}`, "highlight", {
      t: 0.3,
      theme,
      looks: [LOOK_OF_SLOT[index] as IngredientLook],
    }),
  ),
);

export const view: GalleryView = {
  name: VIEW,
  presets: [
    p("overlays", "rings", { t: 0.3 }),
    p("overlays-rings-close", "rings", { t: 0.3, px: 110 }),
    p("overlays-rings-night", "rings", { t: 0.3, theme: "night-market" }),
    p("overlays-warning-a", "warning", { t: 0.25, px: 90 }),
    p("overlays-warning-b", "warning", { t: 0.42, px: 90 }),
    p("overlays-warning-night", "warning", { t: 0.42, px: 90, theme: "night-market" }),
    ...HIGHLIGHT_PRESETS,
    p("overlays-highlight-close", "highlight", { t: 0.3, px: 120, looks: ["burnt"] }),
    p("overlays-models-starter", "models", { t: 0.3, looks: ["burnt"] }),
    p("overlays-models-close", "models", { t: 0.3, px: 120, looks: ["burnt"] }),
    p("overlays-models-night", "models", { t: 0.3, theme: "night-market" }),
    p("overlays-shadows", "shadows", { t: 0.3 }),
    p("overlays-shadows-close", "shadows", { t: 0.3, px: 120 }),
    p("overlays-shadows-night", "shadows", { t: 0.3, theme: "night-market" }),
  ],
  build,
};
