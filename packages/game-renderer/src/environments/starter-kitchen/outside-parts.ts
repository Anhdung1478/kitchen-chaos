import { Euler, Quaternion, Vector3 } from "three";
import type { PartSpec } from "../../geometry.js";
import { FOOD, PALETTE, THEMES } from "../../style/palette.js";
import type { LevelLayout } from "../../types.js";

/** Pots in front of the front wall stay below this height. */
export const FRONT_MAX_Y = 0.35;

const POT_PROFILE: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.1, 0],
  [0.15, 0.22],
  [0.17, 0.22],
  [0.17, 0.27],
  [0, 0.27],
];

/** A terracotta pot with five leaf capsules; `scale` shrinks the whole plant. */
function plant(x: number, z: number, scale: number): PartSpec[] {
  const parts: PartSpec[] = [
    {
      shape: { kind: "lathe", points: POT_PROFILE, segments: 12 },
      color: FOOD.carrot.groove,
      scale,
      position: [x, 0, z],
    },
  ];
  const tilt = 0.55;
  const up = new Vector3(0, 1, 0);
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2 + 0.4;
    const dir = new Vector3(
      Math.sin(tilt) * Math.cos(a),
      Math.cos(tilt),
      Math.sin(tilt) * Math.sin(a),
    );
    const euler = new Euler().setFromQuaternion(new Quaternion().setFromUnitVectors(up, dir));
    const length = i % 2 === 0 ? 0.34 : 0.26;
    const reach = 0.03 + length / 2 + 0.035;
    parts.push({
      shape: { kind: "capsule", radius: 0.035, length, capSegments: 3, radialSegments: 6 },
      color: FOOD.carrot.leaf,
      scale,
      rotation: [euler.x, euler.y, euler.z],
      position: [
        x + dir.x * reach * scale,
        (0.27 + dir.y * reach) * scale,
        z + dir.z * reach * scale,
      ],
    });
  }
  return parts;
}

function crate(x: number, y: number, z: number, yaw: number): PartSpec[] {
  const wood = THEMES["starter-kitchen"].crateWood;
  const posts = ([-1, 1] as const).flatMap((sx) =>
    ([-1, 1] as const).map((sz): PartSpec => ({
      shape: { kind: "roundedBox", size: [0.07, 0.5, 0.07], radius: 0.01, segments: 1 },
      color: PALETTE.woodDark,
      rotation: [0, yaw, 0],
      position: [
        x + sx * 0.235 * Math.cos(yaw) + sz * 0.235 * Math.sin(yaw),
        y,
        z - sx * 0.235 * Math.sin(yaw) + sz * 0.235 * Math.cos(yaw),
      ],
    })),
  );
  return [
    {
      shape: { kind: "roundedBox", size: [0.46, 0.46, 0.46], radius: 0.02, segments: 1 },
      color: wood,
      rotation: [0, yaw, 0],
      position: [x, y, z],
    },
    ...posts,
  ];
}

/** Everything outside the grid, one group of matte parts per prop so each baked mesh keeps a tight box. */
export function outsideProps(layout: LevelLayout): readonly { name: string; parts: PartSpec[] }[] {
  const { width, height } = layout;
  const out = 0.55;
  const zc = height * 0.55;
  const bucket: readonly (readonly [number, number])[] = [
    [0, 0],
    [0.14, 0],
    [0.19, 0.3],
    [0.17, 0.3],
    [0.13, 0.05],
    [0, 0.05],
  ];
  const bx = width + 0.6;
  const bz = height * 0.4;
  return [
    { name: "env-plant-back-left", parts: plant(-out, -out, 1) },
    { name: "env-plant-back-right", parts: plant(width + out, -out, 1) },
    { name: "env-plant-front-left", parts: plant(-out, height + out, 0.4) },
    { name: "env-plant-front-right", parts: plant(width + out, height + out, 0.4) },
    {
      name: "env-crates",
      parts: [
        ...crate(-0.7, 0.23, zc - 0.27, 0.06),
        ...crate(-0.7, 0.23, zc + 0.27, -0.05),
        ...crate(-0.7, 0.69, zc, 0.1),
      ],
    },
    {
      name: "env-mop-bucket",
      parts: [
        {
          shape: { kind: "lathe", points: bucket, segments: 14 },
          color: THEMES["starter-kitchen"].accentB,
          position: [bx, 0, bz],
        },
        {
          shape: { kind: "capsule", radius: 0.02, length: 0.9, capSegments: 3, radialSegments: 6 },
          color: PALETTE.wood,
          rotation: [0.25, 0, 0.18],
          position: [bx + 0.1, 0.62, bz + 0.05],
        },
        {
          shape: { kind: "sphere", radius: 0.1, widthSegments: 10, heightSegments: 6 },
          color: PALETTE.white,
          scale: [1, 0.6, 1],
          position: [bx - 0.01, 0.3, bz - 0.04],
        },
      ],
    },
  ];
}
