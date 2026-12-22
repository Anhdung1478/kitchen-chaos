import type { BufferGeometry } from "three";
import { bakeParts, buildShape, deform, type PartSpec } from "../geometry";
import { leafOutline, placeGroup } from "../ingredients/helpers";
import { carrotCoin } from "../ingredients/produce/carrot";
import { drumstick, meatLump } from "../ingredients/proteins/chicken";
import { shrimpModel } from "../ingredients/proteins/shrimp";
import type { RendererKit } from "../kit";
import { FOOD } from "../style/palette";
import type { Vec3 } from "../types";
import { rad } from "./compose";

/**
 * Pieces of food the dishes share. Bold and few: a dish is told from its neighbours at 50 pixels.
 */

/** Boiled chicken for a bowl or a curry: a small drumstick, its white bone up, over three lumps of meat. */
export function servedChicken(kit: RendererKit): BufferGeometry {
  return kit.geometries.get("dish-part:chicken", () => {
    const [skin, pale] = [FOOD.chicken.servedShade, FOOD.chicken.served];
    return bakeParts([
      meatLump(41, [-0.095, 0.045, 0.045], 0, skin, pale),
      meatLump(42, [0.005, 0.045, 0.1], 70, skin, pale),
      meatLump(43, [0.1, 0.045, 0.045], 150, skin, pale),
      ...placeGroup(
        drumstick(0.6, 0.07, skin, pale),
        [0, rad(24), rad(-66)],
        [-0.08, 0.085, -0.01],
      ),
    ]);
  });
}

/** A steamed shrimp as a topping: a lighter model with wider bands, without antennae and eyes. */
export function servedShrimp(kit: RendererKit): BufferGeometry {
  return kit.geometries.get("dish-part:shrimp", () => {
    const { build, shade } = shrimpModel(true, { rings: 24, face: false });
    const baked = bakeParts(build().parts);
    const shaded = shade(baked);
    baked.dispose();
    return shaded;
  });
}

/** Cubes of boiled potato for a curry, a clear yellow with a strip of brown skin: larger and fewer than the ingredient's. */
export function potatoCubes(size: number, places: readonly SlicePlace[]): PartSpec[] {
  return places.flatMap(({ position, rotation }) =>
    placeGroup(
      [
        {
          shape: { kind: "roundedBox", size: [size, size, size], radius: size * 0.2 },
          color: FOOD.potato.served,
        },
        {
          shape: { kind: "roundedBox", size: [0.012, size * 0.62, size * 0.62], radius: 0.004 },
          color: FOOD.potato.cookedSkin,
          position: [size / 2, 0, 0],
        },
      ],
      [...(rotation ?? [0, 0, 0])],
      position,
    ),
  );
}

/** Boiled carrot coins for a curry in a shallow arc, their cut faces a bright orange. */
export function servedCarrot(kit: RendererKit): BufferGeometry {
  return kit.geometries.get("dish-part:carrot", () => {
    const { cooked: side, served: flesh, cookedCore: core } = FOOD.carrot;
    const coins = [
      [-0.135, -0.01, 14],
      [-0.05, 0.05, 10],
      [0.055, 0.05, 16],
      [0.135, -0.015, 12],
    ] as const;
    return bakeParts(
      coins.flatMap(([x, z, lean]) =>
        placeGroup(
          carrotCoin(0.062, { side, flesh, core }),
          [rad(lean), 0, 0],
          [x, 0.062 * Math.sin(rad(lean)), z],
        ),
      ),
    );
  });
}

export interface SlicePlace {
  readonly position: Vec3;
  /** XYZ radians; without it the slice lies flat. */
  readonly rotation?: Vec3;
}

/** A round slice of cucumber: dark skin, pale flesh on both faces, a ring of seeds drawn as one disc. */
export function cucumberSlice(radius: number, { position, rotation }: SlicePlace): PartSpec[] {
  const height = radius * 0.4;
  return placeGroup(
    [
      {
        shape: {
          kind: "cylinder",
          radiusTop: radius,
          radiusBottom: radius,
          height,
          radialSegments: 14,
        },
        color: FOOD.cucumber.raw,
        capColor: FOOD.cucumber.raw,
      },
      {
        shape: {
          kind: "cylinder",
          radiusTop: radius * 0.8,
          radiusBottom: radius * 0.8,
          height: height + 0.004,
          radialSegments: 12,
        },
        color: FOOD.cucumber.flesh,
      },
      {
        shape: {
          kind: "cylinder",
          radiusTop: radius * 0.4,
          radiusBottom: radius * 0.4,
          height: height + 0.007,
          radialSegments: 8,
        },
        color: FOOD.cucumber.seeds,
      },
    ],
    [...(rotation ?? [0, 0, 0])],
    position,
  );
}

/** A slice of grilled pork: a pink slab, its white fat along the front edge (+z), two grill marks across the top. */
export function porkSlice(
  size: { readonly width: number; readonly depth: number },
  { position, rotation }: SlicePlace,
): PartSpec[] {
  const { width, depth } = size;
  const height = 0.026;
  const parts: PartSpec[] = [
    {
      shape: { kind: "roundedBox", size: [width, height, depth], radius: 0.011 },
      color: FOOD.pork.served,
    },
    {
      shape: {
        kind: "capsule",
        radius: height * 0.56,
        length: width - height * 1.4,
        capSegments: 2,
        radialSegments: 6,
      },
      color: FOOD.pork.servedFat,
      position: [0, 0, depth / 2 - 0.004],
      rotation: [0, 0, Math.PI / 2],
    },
  ];
  for (const x of [-0.24, 0.2]) {
    parts.push({
      shape: { kind: "roundedBox", size: [0.015, 0.004, depth * 0.6], radius: 0.001 },
      color: FOOD.pork.grillMark,
      position: [x * width, height / 2 + 0.001, -depth * 0.04],
      rotation: [0, 0.35, 0],
    });
  }
  return placeGroup(parts, [...(rotation ?? [0, 0, 0])], position);
}

/**
 * The frill of a lettuce leaf: a flat strip along x whose far edge (+z) is wavy, ripples up and down and is greener.
 * `width` is how far it reaches from z 0.
 */
export function lettuceFrill(length: number, width: number, waves: number): PartSpec {
  const steps = waves * 4;
  const outer: [number, number][] = [];
  const inner: [number, number][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = (t - 0.5) * length;
    // Rounded at both ends, wavy between them.
    const end = Math.sqrt(Math.max(0.12, Math.sin(Math.PI * Math.min(1, Math.max(0, t)))));
    outer.push([x, width * end * (0.88 + 0.12 * Math.sin(t * waves * Math.PI * 2))]);
    inner.push([x, 0]);
  }
  const strip = buildShape({
    kind: "extrude",
    outline: [...inner, ...outer.reverse()],
    depth: 0.008,
  });
  const ruffled = deform(strip, ([x, y, z]): Vec3 => {
    const t = x / length + 0.5;
    const reach = Math.max(0, y / width);
    return [x, y, z + 0.17 * width * reach * Math.sin(t * waves * Math.PI * 2 + 1.4)];
  });
  return {
    shape: { kind: "geometry", geometry: ruffled },
    color: FOOD.lettuce.raw,
    gradient: { axis: "y", from: FOOD.lettuce.inner, to: FOOD.lettuce.raw },
    rotation: [Math.PI / 2, 0, 0],
  };
}

/** A lettuce leaf lying along +x from the origin. */
export function lettuceLeaf(length: number, width: number, green: boolean): PartSpec {
  return {
    shape: { kind: "extrude", outline: leafOutline(length, width, 4), depth: 0.006 },
    color: green ? FOOD.lettuce.raw : FOOD.lettuce.inner,
    position: [length / 2, 0, 0],
    rotation: [-Math.PI / 2, 0, 0],
  };
}

/** A shred of raw carrot lying flat, turned by `yaw` degrees. */
export function carrotShred(position: Vec3, yaw: number, length = 0.085): PartSpec {
  return {
    shape: { kind: "capsule", radius: 0.012, length, capSegments: 1, radialSegments: 5 },
    color: FOOD.carrot.raw,
    position,
    rotation: [0, rad(yaw), Math.PI / 2],
  };
}
