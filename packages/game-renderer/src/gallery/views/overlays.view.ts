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
import type { LevelId, ModelKey, SlotIndex } from "../../keys";
import { getModelMeta } from "../../meta";
import { createContactShadow } from "../../overlays/contact-shadow";
import { createTargetHighlight } from "../../overlays/highlight";
import { createOverlayLayer } from "../../overlays/overlay-layer";
import type { RingKind } from "../../overlays/rings";
import { THEMES } from "../../style/palette";
import { preset } from "./preset";
import type { GalleryContext, GalleryPreset, GalleryView } from "./types";

const VIEW = "overlays";
const SPACING = 1.5;
const ROW_SPACING = 2.1;
/** The outline colour shown per theme: the weakest ones sit on the lightest floors. */
const THEME_SLOT: Readonly<Record<LevelId, SlotIndex>> = {
  "starter-kitchen": 3,
  "night-market": 0,
  "floating-restaurant": 2,
  "test-kitchen": 1,
};

type Scene = "rings" | "warning" | "highlight" | "shadows";

interface Kit {
  readonly ctx: GalleryContext;
  readonly content: Group;
  place(key: ModelKey, x: number, z: number, y?: number): Promise<Object3D>;
}

function shade(object: Object3D): void {
  object.traverse((child) => {
    if (child instanceof Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

function makeKit(ctx: GalleryContext): Kit {
  const content = new Group();
  ctx.scene.add(content);
  const variant = { theme: ctx.params.theme };
  return {
    ctx,
    content,
    async place(key, x, z, y = 0) {
      const model = await ctx.kit.registry.create(key, variant);
      model.position.set(x, y, z);
      shade(model);
      content.add(model);
      const blockout = getModelMeta(model)?.blockout === true;
      void blockout;
      return model;
    },
  };
}

function addFloor(ctx: GalleryContext, width: number, depth: number): Mesh {
  const theme = THEMES[ctx.params.theme];
  const floor = new Group();
  const a = new MeshStandardMaterial({ color: theme.floorA, roughness: 1 });
  const b = new MeshStandardMaterial({ color: theme.floorB, roughness: 1 });
  const geometry = new PlaneGeometry(1, 1);
  for (let ix = 0; ix < Math.ceil(width); ix += 1) {
    for (let iz = 0; iz < Math.ceil(depth); iz += 1) {
      const tile = new Mesh(geometry, (ix + iz) % 2 === 0 ? a : b);
      tile.rotation.x = -Math.PI / 2;
      tile.position.set(ix - width / 2 + 0.5, 0, iz - depth / 2 + 0.5);
      tile.receiveShadow = true;
      floor.add(tile);
    }
  }
  ctx.scene.add(floor);
  // The caller needs a mesh for the bounds only.
  const bounds = new Mesh(new PlaneGeometry(width, depth));
  bounds.rotation.x = -Math.PI / 2;
  bounds.visible = false;
  ctx.scene.add(bounds);
  return bounds;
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

async function buildRings(kit: Kit): Promise<Box3> {
  const { ctx } = kit;
  const overlays = createOverlayLayer(ctx.kit);
  ctx.scene.add(overlays.root);
  const rows: readonly { kind: RingKind; station: ModelKey; label: string }[] = [
    { kind: "chop", station: "station:counter", label: "chop on counter" },
    { kind: "cook", station: "station:stove", label: "cook on stove" },
    { kind: "wash", station: "station:sink", label: "wash at sink" },
    { kind: "burn", station: "station:stove", label: "burn (flashing)" },
  ];
  const fractions = [0, 0.25, 0.5, 0.75, 1];
  addFloor(ctx, fractions.length * SPACING + 1.5, rows.length * ROW_SPACING + 1);
  for (const [r, row] of rows.entries()) {
    const z = (r - (rows.length - 1) / 2) * ROW_SPACING;
    ctx.addLabel(row.label, new Vector3(-(fractions.length * SPACING) / 2 - 0.2, 0, z + 0.7));
    for (const [c, share] of fractions.entries()) {
      const x = (c - (fractions.length - 1) / 2) * SPACING;
      const model = await kit.place(row.station, x, z);
      overlays.setRing(`${r}-${c}`, ringAnchor(model), { kind: row.kind, progress: share });
      ctx.addLabel(`${Math.round(share * 100)}%`, new Vector3(x, 0, z + 0.7));
    }
  }
  ctx.scene.updateMatrixWorld(true);
  return new Box3().setFromObject(kit.content).expandByPoint(new Vector3(0, 1.8, 0));
}

async function buildWarning(kit: Kit): Promise<Box3> {
  const { ctx } = kit;
  const overlays = createOverlayLayer(ctx.kit);
  ctx.scene.add(overlays.root);
  addFloor(ctx, 7, 4);
  const stoves = [-1.6, 0, 1.6];
  for (const [i, x] of stoves.entries()) {
    const stove = await kit.place("station:stove", x, 0);
    const pot = await kit.place("cookware:pot", x, 0, topOf(stove));
    void pot;
    const at = ringAnchor(stove);
    if (i === 0) overlays.setRing("a", at, { kind: "cook", progress: 0.6 });
    if (i === 1) {
      overlays.setRing("b", at, { kind: "burn", progress: 0.75 });
      overlays.setWarning("b", at);
    }
    if (i === 2) overlays.setWarning("c", at);
  }
  ctx.addLabel("cooking", new Vector3(-1.6, 0, 0.75));
  ctx.addLabel("burn ring and badge", new Vector3(0, 0, 0.75));
  ctx.addLabel("badge only", new Vector3(1.6, 0, 0.75));
  ctx.scene.updateMatrixWorld(true);
  return new Box3().setFromObject(kit.content).expandByPoint(new Vector3(0, 2.1, 0));
}

function tallObject(): Group {
  const group = new Group();
  const material = new MeshStandardMaterial({ color: 0x8a5bd6, roughness: 0.8 });
  const body = new Mesh(new RoundedBoxGeometry(0.5, 1.2, 0.5, 2, 0.05), material);
  body.position.y = 0.6;
  const cap = new Mesh(new RoundedBoxGeometry(0.7, 0.2, 0.7, 2, 0.05), material);
  cap.position.y = 1.3;
  group.add(body, cap);
  shade(group);
  return group;
}

async function buildHighlight(kit: Kit): Promise<Box3> {
  const { ctx } = kit;
  const slot = THEME_SLOT[ctx.params.theme];
  addFloor(ctx, 8, 4);
  const targets: Object3D[] = [];
  const counter = await kit.place("station:counter", -2.6, 0);
  targets.push(counter);
  const board = await kit.place("station:board", -1.2, 0);
  void board;
  const carrotOnCounter = await kit.place("ingredient:carrot:raw", 0.2, 0, topOf(counter));
  const carrot = await kit.place("ingredient:carrot:raw", 1.4, 0.5);
  targets.push(carrot);
  void carrotOnCounter;
  const tall = tallObject();
  tall.position.set(2.8, 0, 0);
  kit.content.add(tall);
  targets.push(tall);
  for (const target of targets) {
    const highlight = createTargetHighlight(ctx.kit);
    highlight.setSlot(slot);
    ctx.scene.add(highlight.root);
    highlight.setTarget(target);
  }
  ctx.addLabel("station", new Vector3(-2.6, 0, 0.75));
  ctx.addLabel("item", new Vector3(1.4, 0, 0.8));
  ctx.addLabel("tall object", new Vector3(2.8, 0, 0.75));
  ctx.scene.updateMatrixWorld(true);
  return new Box3().setFromObject(kit.content);
}

async function buildShadows(kit: Kit): Promise<Box3> {
  const { ctx } = kit;
  addFloor(ctx, 7, 3.5);
  const items: readonly { key: ModelKey; radius: number; x: number }[] = [
    { key: "ingredient:carrot:raw", radius: 0.16, x: -2.2 },
    { key: "container:plate", radius: 0.3, x: -0.7 },
    { key: "cookware:pot", radius: 0.42, x: 1 },
    { key: "chef:tomato", radius: 0.38, x: 2.5 },
  ];
  for (const item of items) {
    await kit.place(item.key, item.x, 0);
    const shadow = createContactShadow(ctx.kit, item.radius);
    shadow.position.x = item.x;
    kit.content.add(shadow);
    ctx.addLabel(`radius ${item.radius}`, new Vector3(item.x, 0, 0.8));
  }
  ctx.scene.updateMatrixWorld(true);
  return new Box3().setFromObject(kit.content);
}

const BUILDERS: Readonly<Record<Scene, (kit: Kit) => Promise<Box3>>> = {
  rings: buildRings,
  warning: buildWarning,
  highlight: buildHighlight,
  shadows: buildShadows,
};

/**
 * The query has no key for "which scene", so the scene rides on `family`, the one enumerated parameter this view
 * does not otherwise need: station = rings over stations, cookware = the warning on pots, item = the highlight,
 * chef = contact shadows under things that stand on the floor.
 */
const SCENE_OF_FAMILY: Readonly<Partial<Record<GalleryContext["params"]["family"], Scene>>> = {
  station: "rings",
  cookware: "warning",
  item: "highlight",
  chef: "shadows",
};

function sceneOf(ctx: GalleryContext): Scene {
  return SCENE_OF_FAMILY[ctx.params.family] ?? "rings";
}

async function build(ctx: GalleryContext): Promise<Box3> {
  const kit = makeKit(ctx);
  return BUILDERS[sceneOf(ctx)](kit);
}

const FAMILY_OF_SCENE: Readonly<Record<Scene, "station" | "cookware" | "item" | "chef">> = {
  rings: "station",
  warning: "cookware",
  highlight: "item",
  shadows: "chef",
};

const p = (name: string, scene: Scene, params: Parameters<typeof preset>[2]): GalleryPreset =>
  preset(VIEW, name, { px: 50, ...params, family: FAMILY_OF_SCENE[scene] });

export const view: GalleryView = {
  name: VIEW,
  presets: [
    p("overlays", "rings", { t: 0.3 }),
    p("overlays-rings-close", "rings", { t: 0.3, px: 110 }),
    p("overlays-rings-night", "rings", { t: 0.3, theme: "night-market" }),
    p("overlays-warning-a", "warning", { t: 0.25, px: 90 }),
    p("overlays-warning-b", "warning", { t: 0.42, px: 90 }),
    p("overlays-warning-night", "warning", { t: 0.42, px: 90, theme: "night-market" }),
    p("overlays-highlight", "highlight", { t: 0.3 }),
    p("overlays-highlight-night", "highlight", { t: 0.3, theme: "night-market" }),
    p("overlays-highlight-floating", "highlight", { t: 0.3, theme: "floating-restaurant" }),
    p("overlays-highlight-close", "highlight", { t: 0.3, px: 120 }),
    p("overlays-shadows", "shadows", { t: 0.3 }),
    p("overlays-shadows-close", "shadows", { t: 0.3, px: 120 }),
    p("overlays-shadows-night", "shadows", { t: 0.3, theme: "night-market" }),
  ],
  build,
};
