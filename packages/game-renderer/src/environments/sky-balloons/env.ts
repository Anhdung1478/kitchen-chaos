import { Group, Mesh, PlaneGeometry, type Object3D } from "three";
import { bakeParts, type PartSpec } from "../../geometry.js";
import { setModelMeta } from "../../meta.js";
import type { LightPool } from "../../overlays/light-pool.js";
import type { ModelContext } from "../../registry.js";
import type { LevelLayout } from "../../types.js";
import { fixtureLayoutOf } from "../fixtures.js";
import type { IsBurning } from "../lamps.js";
import { COLORS } from "./palette.js";

/** The light of this kitchen's lamps (overlays/light-pool.ts): none yet. */
export const skyBalloonsPools: (
  layout: LevelLayout,
  isBurning: IsBurning,
) => LightPool[] = () => [];

/** How far below the baskets the sky plane lies, and its size. */
export const SKY = { y: -6, size: 80 } as const;

/** Two block balloons high behind the kitchen, outside the grid, with a rope each. */
function balloons(width: number): PartSpec[] {
  return [COLORS.balloonA, COLORS.balloonB].flatMap((color, i): PartSpec[] => {
    const x = width * (i === 0 ? 0.25 : 0.75);
    return [
      {
        shape: { kind: "sphere", radius: 1.4, widthSegments: 12, heightSegments: 8 },
        color,
        position: [x, 2.6, -3],
      },
      {
        shape: { kind: "roundedBox", size: [0.06, 1.4, 0.06], radius: 0.01, segments: 1 },
        color: COLORS.rope,
        position: [x, 0.7, -3],
      },
    ];
  });
}

/** The sky under and behind the baskets, a placeholder: one flat plane far below and two balloons. */
export function createSkyBalloonsEnv(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const layout = ctx.variant.layout ?? fixtureLayoutOf("sky-balloons");
  const { width, height } = layout;
  const root = new Group();
  root.name = ctx.key;
  const sky = new Mesh(
    kit.geometries.get(`env:sky-balloons|${width}x${height}|sky`, () =>
      bakeParts([
        {
          shape: { kind: "geometry", geometry: new PlaneGeometry(SKY.size, SKY.size) },
          color: COLORS.sky,
          rotation: [-Math.PI / 2, 0, 0],
          position: [width / 2, SKY.y, height / 2],
        },
      ]),
    ),
    kit.materials.unlit,
  );
  sky.name = "env-sky";
  const above = new Mesh(
    kit.geometries.get(`env:sky-balloons|${width}|balloons`, () => bakeParts(balloons(width))),
    kit.materials.matte,
  );
  above.name = "env-balloons";
  root.add(sky, above);
  setModelMeta(root, {
    key: ctx.key,
    family: "env",
    blockout: false,
    anchors: {},
    footprint: [0, 0],
  });
  return root;
}
