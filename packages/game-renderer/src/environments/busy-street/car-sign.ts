import { Group, Mesh, type Object3D } from "three";
import { bakeParts, type PartSpec } from "../../geometry.js";
import { markDynamic } from "../../meta.js";
import type { ModelContext } from "../../registry.js";
import type { Vec3 } from "../../types.js";
import { meshOf, withMeta } from "./model.js";
import { COLORS } from "./palette.js";
import { ball, box, slab, tube } from "./shapes.js";

/** The yellow lamp box leans back, so that its face looks up at the game's camera. */
const BOX: { readonly at: Vec3; readonly tilt: number } = { at: [0, 1.22, 0], tilt: -0.6 };
const LAMP = { x: 0.135, radius: 0.092, front: 0.07 } as const;

/** (x, y, z) on the box's own axes, its face at +z. */
function onBox(x: number, y: number, z: number): Vec3 {
  const c = Math.cos(BOX.tilt);
  const s = Math.sin(BOX.tilt);
  return [BOX.at[0] + x, BOX.at[1] + y * c - z * s, BOX.at[2] + y * s + z * c];
}

const facing: Vec3 = [BOX.tilt, 0, 0];
const lying: Vec3 = [BOX.tilt + Math.PI / 2, 0, 0];

/** The post, the yellow box with two dark lenses, and a plate with a car on it. */
function postParts(): PartSpec[] {
  const plate = (w: number, h: number, x: number, y: number): PartSpec =>
    slab([w, h, 0.012], onBox(x, y - 0.27, 0.022), COLORS.signEdge, facing);
  return [
    tube([0.1, 0.13], 0.06, [0, 0.03, 0], COLORS.post, [0, 0, 0], 12),
    tube(0.032, 1.12, [0, 0.6, 0], COLORS.post, [0, 0, 0], 8),
    box([0.58, 0.27, 0.12], onBox(0, 0, -0.01), COLORS.signEdge, facing, 0.03),
    box([0.54, 0.23, 0.12], onBox(0, 0, 0.003), COLORS.signBox, facing, 0.03),
    ...[-LAMP.x, LAMP.x].flatMap((x) => [
      tube(LAMP.radius + 0.014, 0.03, onBox(x, 0, 0.062), COLORS.signEdge, lying, 14),
      {
        ...ball(LAMP.radius, onBox(x, 0, LAMP.front), COLORS.lampOff, [1, 1, 0.45], [12, 8]),
        rotation: facing,
      },
    ]),
    // The plate: a car seen from the side.
    box([0.36, 0.23, 0.03], onBox(0, -0.27, 0), COLORS.signCream, facing, 0.012),
    plate(0.25, 0.055, 0, -0.01),
    plate(0.14, 0.05, -0.015, 0.035),
    ...[-0.07, 0.07].map((x) =>
      tube(0.032, 0.014, onBox(x, -0.31, 0.022), COLORS.signEdge, lying, 10),
    ),
  ];
}

/**
 * A lit lamp, round the middle of its lens: a bright ball on a red disc with long rays, much larger than the lens. At
 * 48 pixels a tile it must be seen at once, against the yellow box as against the pavement.
 */
function litParts(): PartSpec[] {
  const rays = 8;
  const disc = 0.17;
  const reach = 0.31;
  return [
    tube(disc, 0.02, [0, 0, 0.045], COLORS.lampHalo, [Math.PI / 2, 0, 0], 16),
    ball(LAMP.radius * 1.35, [0, 0, 0.05], COLORS.lampOn, [1, 1, 0.4], [12, 8]),
    ball(LAMP.radius * 0.8, [0, 0, 0.085], COLORS.lampCore, [1, 1, 0.4], [10, 6]),
    ...Array.from({ length: rays }, (_, i): PartSpec => {
      const a = ((i + 0.5) / rays) * 2 * Math.PI;
      const r = (disc + reach) / 2;
      return slab(
        [reach - disc + 0.04, 0.045, 0.02],
        [Math.cos(a) * r, Math.sin(a) * r, 0.045],
        COLORS.lampHalo,
        [0, 0, a],
      );
    }),
  ];
}

/**
 * "prop:car-sign": the yellow lamp beside a lane's entry. Its children "lamp-a" and "lamp-b" are the two lights when
 * lit, both hidden at first: movers.ts draws them in turn.
 */
export function createCarSign(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const root = new Group();
  root.name = ctx.key;
  const post = new Mesh(
    kit.geometries.get("prop:car-sign|post", () => bakeParts(postParts())),
    kit.materials.matte,
  );
  post.name = "post";
  post.castShadow = true;
  post.receiveShadow = true;
  root.add(post);
  // The footprint is what stands there: the flash of a lamp, which is wider, is not part of it.
  withMeta(ctx, root, "prop");
  for (const [name, x] of [
    ["lamp-a", -LAMP.x],
    ["lamp-b", LAMP.x],
  ] as const) {
    const lamp = new Mesh(
      kit.geometries.get("prop:car-sign|lit", () => bakeParts(litParts())),
      kit.materials.unlit,
    );
    lamp.name = name;
    lamp.position.set(...onBox(x, 0, LAMP.front));
    lamp.rotation.x = BOX.tilt;
    lamp.visible = false;
    lamp.castShadow = false;
    markDynamic(lamp);
    root.add(lamp);
  }
  return root;
}

/** The meshes of a sign. */
export function signParts(sign: Object3D): Readonly<Record<"post" | "lampA" | "lampB", Mesh>> {
  return {
    post: meshOf(sign, "post"),
    lampA: meshOf(sign, "lamp-a"),
    lampB: meshOf(sign, "lamp-b"),
  };
}
