import { Group, Mesh, type Object3D } from "three";
import { bakeParts, type PartSpec } from "../../geometry.js";
import { VEHICLE_IDS, WALKER_LOOKS, type VehicleId, type WalkerLook } from "../../keys.js";
import { markDynamic, setModelMeta } from "../../meta.js";
import type { ModelContext, ModelRegistry } from "../../registry.js";
import { createBusyStreetEnv } from "./env.js";
import { COLORS } from "./palette.js";

/*
 * Plain block models, until the walkers, vehicles and sign are built. A walker and a vehicle face +z and stand on y 0.
 */

/** game-content's VEHICLES: length along the lane (the model's z) and width. */
const VEHICLE_SIZE: Readonly<Record<VehicleId, { length: number; width: number }>> = {
  van: { length: 1.9, width: 0.9 },
  scooter: { length: 1.3, width: 0.7 },
};

const box = (
  size: readonly [number, number, number],
  color: number,
  position: readonly [number, number, number],
): PartSpec => ({
  shape: { kind: "roundedBox", size, radius: 0.02, segments: 1 },
  color,
  position,
});

function meshOf(ctx: ModelContext, id: string, parts: () => PartSpec[]): Mesh {
  const mesh = new Mesh(
    ctx.kit.geometries.get(id, () => bakeParts(parts())),
    ctx.kit.materials.matte,
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function walker(ctx: ModelContext, look: WalkerLook): Object3D {
  const mesh = meshOf(ctx, `walker:${look}`, () => [
    box([0.44, 0.75, 0.32], COLORS[look], [0, 0.42, 0]),
    box([0.3, 0.3, 0.3], COLORS.walkerHead, [0, 0.95, 0]),
    // The nose tells which way the walker goes.
    box([0.08, 0.08, 0.08], COLORS[look], [0, 0.92, 0.18]),
  ]);
  mesh.name = "walker";
  setModelMeta(mesh, {
    key: ctx.key,
    family: "walker",
    blockout: false,
    anchors: {},
    footprint: [0.22, 0.22],
  });
  return mesh;
}

function vehicle(ctx: ModelContext, id: VehicleId): Object3D {
  const { length, width } = VEHICLE_SIZE[id];
  const tall = id === "van" ? 0.75 : 0.45;
  const mesh = meshOf(ctx, `vehicle:${id}`, () => [
    box([width, tall, length], COLORS[id], [0, 0.2 + tall / 2, 0]),
    box([width * 0.8, 0.25, 0.1], COLORS.glass, [0, tall, length / 2 - 0.02]),
    ...[-1, 1].flatMap((sx) =>
      [-1, 1].map((sz) =>
        box([0.12, 0.3, 0.3], COLORS.wheel, [sx * (width / 2 - 0.06), 0.15, sz * (length / 3)]),
      ),
    ),
  ]);
  mesh.name = "vehicle";
  setModelMeta(mesh, {
    key: ctx.key,
    family: "vehicle",
    blockout: false,
    anchors: {},
    footprint: [width / 2, length / 2],
  });
  return mesh;
}

/** A post with two lamps, "lamp-a" and "lamp-b": movers.ts lights them in turn. */
function carSign(ctx: ModelContext): Object3D {
  const root = new Group();
  root.name = ctx.key;
  root.add(
    meshOf(ctx, "prop:car-sign|post", () => [
      box([0.07, 1.1, 0.07], COLORS.post, [0, 0.55, 0]),
      box([0.08, 0.14, 0.4], COLORS.post, [0, 1.15, 0]),
    ]),
  );
  for (const [name, z] of [
    ["lamp-a", -0.11],
    ["lamp-b", 0.11],
  ] as const) {
    const lamp = new Mesh(
      ctx.kit.geometries.get("prop:car-sign|lamp", () =>
        bakeParts([
          {
            shape: { kind: "sphere", radius: 0.09, widthSegments: 8, heightSegments: 6 },
            color: COLORS.lamp,
          },
        ]),
      ),
      ctx.kit.materials.unlit,
    );
    lamp.name = name;
    lamp.position.set(0, 1.28, z);
    markDynamic(lamp);
    root.add(lamp);
  }
  setModelMeta(root, {
    key: ctx.key,
    family: "prop",
    blockout: false,
    anchors: {},
    footprint: [0.1, 0.2],
  });
  return root;
}

/** "env:busy-street" (fresh for each layout), "walker:*", "vehicle:*" and "prop:car-sign". */
export function registerBusyStreet(registry: ModelRegistry): void {
  registry.register("env:busy-street", createBusyStreetEnv, { replace: true, mode: "fresh" });
  const options = { replace: true, mode: "template" } as const;
  for (const look of WALKER_LOOKS) {
    registry.register(`walker:${look}`, (ctx) => walker(ctx, look), options);
  }
  for (const id of VEHICLE_IDS) {
    registry.register(`vehicle:${id}`, (ctx) => vehicle(ctx, id), options);
  }
  registry.register("prop:car-sign", carSign, options);
}
