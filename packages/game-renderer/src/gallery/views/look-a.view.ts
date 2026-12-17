import {
  Box3,
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
} from "three";
import { createChef } from "../../animation/index";
import { createFxSystem } from "../../fx/index";
import { THEMES } from "../../style/palette";
import { DIMENSIONS } from "../../style/proportions";
import { preset } from "./preset";
import type { GalleryContext, GalleryPreset, GalleryView } from "./types";

const VIEW = "look-a";
const SPACING = 1.35;
const TOP = DIMENSIONS.counterTop;

/** Facing yaws of the four grid directions (model forward is +z, the camera looks from +z and above). */
const FACINGS = [
  { label: "down", yaw: 0 },
  { label: "right", yaw: Math.PI / 2 },
  { label: "up", yaw: Math.PI },
  { label: "left", yaw: -Math.PI / 2 },
] as const;

const CARRIED = ["container:plate", "ingredient:carrot:raw", "cookware:pot"] as const;

/**
 * With `keys`: the keys in a row, each on a counter. Without: three chefs (carrying a plate, a raw carrot and a pot)
 * in each of the four facings, through the real rig. Both at the game camera, for looking at readability at game scale.
 */
async function build(ctx: GalleryContext): Promise<Box3> {
  const { kit, scene, params } = ctx;
  const theme = THEMES[params.theme];
  const content = new Group();
  scene.add(content);
  const keys = params.onCounter ? null : params.keys;
  if (params.onCounter) return buildFire(ctx, content);
  if (params.family === "chef") return buildCounterCarry(ctx, content);
  const columns = keys === null ? CARRIED.length : keys.length;
  const rows = keys === null ? FACINGS.length : 1;
  const floor = new Mesh(
    new PlaneGeometry(columns * SPACING + 1.5, rows * SPACING + 1.5),
    new MeshStandardMaterial({ color: theme.floorA, roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  content.add(floor);
  const x0 = (-(columns - 1) / 2) * SPACING;
  const z0 = (-(rows - 1) / 2) * SPACING;

  if (keys === null) {
    for (const [r, facing] of FACINGS.entries()) {
      ctx.addLabel(facing.label, new Vector3(x0 - SPACING * 0.9, 0, z0 + r * SPACING));
      for (const [c, key] of CARRIED.entries()) {
        const chef = createChef(kit, "tomato", { slot: c as 0 | 1 | 2 });
        chef.root.position.set(x0 + c * SPACING, 0, z0 + r * SPACING);
        chef.setFacing(facing.yaw, true);
        chef.attach(await kit.registry.create(key));
        for (let i = 0; i < 90; i += 1)
          chef.update(1 / 60, {
            speed: 0,
            dashing: false,
            activity: "none",
            carrying: true,
            connected: true,
          });
        content.add(chef.root);
      }
    }
  } else {
    const counterGeometry = new BoxGeometry(0.9, TOP, 0.9);
    counterGeometry.translate(0, TOP / 2, 0);
    const counterMaterial = new MeshStandardMaterial({ color: theme.counterTop, roughness: 0.8 });
    for (const [c, key] of keys.entries()) {
      const x = x0 + c * SPACING;
      const counter = new Mesh(counterGeometry, counterMaterial);
      counter.position.set(x, 0, z0);
      counter.castShadow = true;
      counter.receiveShadow = true;
      content.add(counter);
      const item = await kit.registry.create(key, { theme: params.theme });
      item.position.set(x, TOP, z0);
      item.traverse((o) => {
        o.castShadow = true;
      });
      content.add(item);
      ctx.addLabel(key.replace("ingredient:", ""), new Vector3(x, 0, z0 + 0.7));
    }
    kit.own({
      update() {},
      dispose() {
        counterGeometry.dispose();
        counterMaterial.dispose();
      },
    });
  }
  scene.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(floor);
  bounds.max.y = 1.6;
  return bounds;
}

/** `onCounter`: a stove with a burning pan beside a stove with a smoking pot and a chef, at the game camera. */
async function buildFire(ctx: GalleryContext, content: Group): Promise<Box3> {
  const { kit, scene, params } = ctx;
  const theme = THEMES[params.theme];
  const floor = new Mesh(
    new PlaneGeometry(5.5, 3),
    new MeshStandardMaterial({ color: theme.floorA, roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  content.add(floor);
  const fx = createFxSystem(kit);
  scene.add(fx.root);
  const place = async (key: string, x: number, z: number, y = 0): Promise<Group> => {
    const model = await kit.registry.create(key, { theme: params.theme });
    model.position.set(x, y, z);
    model.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    content.add(model);
    return model as Group;
  };
  for (const [i, loop] of (["flames", "smoke", "frySpatter"] as const).entries()) {
    const x = (i - 1) * 1.7;
    await place("station:stove", x, -0.4);
    const pan = await place("cookware:pan", x, -0.4, DIMENSIONS.counterTop);
    fx.loop(loop, pan);
    ctx.addLabel(loop, new Vector3(x, 0, 0.5));
  }
  const chef = createChef(kit, "tomato", { slot: 0 });
  chef.root.position.set(-2.4, 0, 0.7);
  content.add(chef.root);
  for (let i = 0; i < 4 * 60; i += 1) kit.update(1 / 60, null);
  scene.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(floor);
  bounds.max.y = 1.6;
  return bounds;
}

/** `family=chef`: a chef pressed against a counter (its centre 0.28 from the face) in each of the four facings, carrying. */
async function buildCounterCarry(ctx: GalleryContext, content: Group): Promise<Box3> {
  const { kit, params } = ctx;
  const theme = THEMES[params.theme];
  const row = 2.3;
  const floor = new Mesh(
    new PlaneGeometry(CARRIED.length * 1.9 + 1.5, FACINGS.length * row + 1),
    new MeshStandardMaterial({ color: theme.floorA, roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  content.add(floor);
  const box = new BoxGeometry(0.96, DIMENSIONS.counterTop, 0.96);
  box.translate(0, DIMENSIONS.counterTop / 2, 0);
  const top = new MeshStandardMaterial({ color: theme.counterTop, roughness: 0.8 });
  for (const [r, facing] of FACINGS.entries()) {
    const z = (r - (FACINGS.length - 1) / 2) * row;
    ctx.addLabel(facing.label, new Vector3(-CARRIED.length * 0.95 - 0.4, 0, z));
    for (const [c, key] of CARRIED.entries()) {
      const x = (c - (CARRIED.length - 1) / 2) * 1.9;
      const counter = new Mesh(box, top);
      const dx = Math.sin(facing.yaw);
      const dz = Math.cos(facing.yaw);
      counter.position.set(x + dx * 0.76, 0, z + dz * 0.76);
      counter.castShadow = true;
      counter.receiveShadow = true;
      content.add(counter);
      const chef = createChef(kit, "tomato", { slot: c as 0 | 1 | 2 });
      chef.root.position.set(x, 0, z);
      chef.setFacing(facing.yaw, true);
      chef.attach(await kit.registry.create(key));
      for (let i = 0; i < 90; i += 1)
        chef.update(1 / 60, {
          speed: 0,
          dashing: false,
          activity: "none",
          carrying: true,
          connected: true,
        });
      content.add(chef.root);
    }
  }
  kit.own({
    update() {},
    dispose() {
      box.dispose();
      top.dispose();
    },
  });
  ctx.scene.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(floor);
  bounds.max.y = 1.6;
  return bounds;
}

const p = (
  name: string,
  params: Parameters<typeof preset>[2],
  size = { width: 900, height: 700 },
): GalleryPreset => preset(VIEW, name, params, size);

const LOOKS = (id: string, looks: readonly string[]): string[] =>
  looks.map((look) => `ingredient:${id}:${look}`);
const ROW_A = [
  ...LOOKS("carrot", ["raw", "chopped", "cooked", "burnt"]),
  ...LOOKS("rice", ["raw", "cooked", "burnt"]),
  ...LOOKS("rice-noodles", ["raw", "cooked", "burnt"]),
  ...LOOKS("wheat-noodles", ["raw", "cooked", "burnt"]),
];
const ROW_B = [
  ...LOOKS("pork", ["raw", "chopped", "cooked", "burnt"]),
  ...LOOKS("potato", ["raw", "chopped", "cooked", "burnt"]),
  ...LOOKS("chicken", ["raw", "chopped", "cooked", "burnt"]),
];
const GAME = { px: 65 } as const;
const WIDE = { width: 1280, height: 400 };

export const view: GalleryView = {
  name: VIEW,
  presets: [
    p("look-a-fire", { ...GAME, onCounter: true }),
    p("look-a-fire-night", { ...GAME, onCounter: true, theme: "night-market" }),
    p("look-a-fire-close", { px: 150, onCounter: true }),
    p("look-a-carry-counter", { family: "chef", px: 120 }, { width: 900, height: 1300 }),
    p("look-a-carry", GAME),
    p("look-a-carry-night", { ...GAME, theme: "night-market" }),
    p("look-a-carry-close", { px: 130 }, { width: 900, height: 1200 }),
    p("look-a-looks", { ...GAME, keys: ROW_A }, WIDE),
    p("look-a-looks-b", { ...GAME, keys: ROW_B }, WIDE),
    p("look-a-looks-night", { ...GAME, keys: ROW_A, theme: "night-market" }, WIDE),
    p("look-a-looks-close", { px: 230, keys: ROW_A.slice(4, 7) }, { width: 1000, height: 500 }),
    p(
      "look-a-looks-close-noodles",
      { px: 230, keys: ROW_A.slice(7) },
      { width: 1280, height: 500 },
    ),
    p(
      "look-a-looks-close-carrot",
      { px: 230, keys: ROW_A.slice(0, 4) },
      { width: 1280, height: 500 },
    ),
  ],
  build,
};
