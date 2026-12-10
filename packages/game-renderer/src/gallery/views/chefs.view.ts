import { Box3, Group, Mesh, MeshStandardMaterial, PlaneGeometry, Vector3 } from "three";
import { buildChefModel, type ChefModel, type ChefTool } from "../../chefs/index";
import { CHEF_IDS, parseModelKey, type ChefId, type SlotIndex } from "../../keys";
import { THEMES } from "../../style/palette";
import { DIMENSIONS } from "../../style/proportions";
import { preset } from "./preset";
import type { GalleryContext, GalleryPreset, GalleryView } from "./types";

const VIEW = "chef-sheet";
const COLUMN_SPACING = 1.1;
const ROW_SPACING = 1.35;

interface Row {
  readonly label: string;
  readonly yaw: number;
  readonly tool?: ChefTool;
  readonly carry?: boolean;
}

/** One row per pose; the gallery camera is the game camera, so the chef turns instead. */
const ROWS: readonly Row[] = [
  { label: "front", yaw: 0 },
  { label: "back", yaw: Math.PI },
  { label: "facing right", yaw: Math.PI / 2 },
  { label: "away, left", yaw: (-3 * Math.PI) / 4 },
  { label: "knife", yaw: Math.PI / 4, tool: "knife" },
  { label: "ladle", yaw: Math.PI / 4, tool: "ladle" },
  { label: "brush", yaw: Math.PI / 4, tool: "brush" },
  { label: "carry, side", yaw: Math.PI / 2, carry: true },
  { label: "carry, front", yaw: 0, carry: true },
];

/** Held in the carry rows, one per column, at the rig's carry scale: the biggest things a chef carries. */
const CARRIED = [
  "cookware:pot",
  "container:plate",
  "dish:fried-rice",
  "ingredient:carrot:raw",
  "dish:ramen",
  "ingredient:lettuce:raw",
] as const;

const CARRY_PITCH = (-75 * Math.PI) / 180;
const TOOL_PITCH = (-70 * Math.PI) / 180;

function chefsOf(ctx: GalleryContext): readonly ChefId[] {
  const picked = (ctx.params.keys ?? []).flatMap((key) => {
    const parsed = parseModelKey(key);
    return parsed?.family === "chef" ? [parsed.chef] : [];
  });
  return picked.length > 0 ? picked : CHEF_IDS;
}

function pose(chef: ChefModel, row: Row): void {
  chef.yaw.rotation.y = row.yaw;
  if (row.tool !== undefined) {
    chef.bones.armR.rotation.x = TOOL_PITCH;
    chef.tools[row.tool].visible = true;
  }
  if (row.carry === true) {
    chef.bones.armL.rotation.x = CARRY_PITCH;
    chef.bones.armR.rotation.x = CARRY_PITCH;
  }
}

async function build(ctx: GalleryContext): Promise<Box3> {
  const { kit, scene, params } = ctx;
  const chefs = chefsOf(ctx);
  const content = new Group();
  scene.add(content);
  const left = (-(chefs.length - 1) / 2) * COLUMN_SPACING;
  const top = (-(ROWS.length - 1) / 2) * ROW_SPACING;

  for (const [r, row] of ROWS.entries()) {
    const z = top + r * ROW_SPACING;
    ctx.addLabel(row.label, new Vector3(left - COLUMN_SPACING * 0.95, 0, z));
    for (const [c, id] of chefs.entries()) {
      const chef = buildChefModel(kit, id);
      const slot = (c % 4) as SlotIndex;
      chef.setRing(slot, !(row.label === "back" && c === chefs.length - 1));
      pose(chef, row);
      if (row.carry === true) {
        const item = await kit.registry.create(CARRIED[c % CARRIED.length] ?? "dish:ramen");
        item.scale.setScalar(DIMENSIONS.carryScale);
        chef.bones.carry.add(item);
      }
      chef.root.position.set(left + c * COLUMN_SPACING, 0, z);
      content.add(chef.root);
    }
  }
  const bottom = top + (ROWS.length - 1) * ROW_SPACING + 0.75;
  for (const [c, id] of chefs.entries()) {
    ctx.addLabel(id, new Vector3(left + c * COLUMN_SPACING, 0, bottom));
  }

  const width = chefs.length * COLUMN_SPACING + 2.4;
  const depth = ROWS.length * ROW_SPACING + 1.2;
  const floor = new Mesh(
    new PlaneGeometry(width, depth),
    new MeshStandardMaterial({ color: THEMES[params.theme].floorA, roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(-0.6, 0, 0.3);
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

const CLOSE = { width: 1000, height: 2000 } as const;

const PRESETS: readonly GalleryPreset[] = [
  p("chef-sheet", { px: 70 }),
  p("chef-sheet-night", { px: 70, theme: "night-market" }),
  p(
    "chef-sheet-close-a",
    { keys: ["chef:tomato", "chef:basil", "chef:blueberry"], px: 160 },
    CLOSE,
  ),
  p("chef-sheet-close-b", { keys: ["chef:mango", "chef:taro", "chef:peach"], px: 160 }, CLOSE),
  p(
    "chef-sheet-detail",
    { keys: ["chef:tomato", "chef:peach"], px: 240 },
    { width: 1200, height: 3100 },
  ),
];

export const view: GalleryView = { name: VIEW, presets: PRESETS, build };
