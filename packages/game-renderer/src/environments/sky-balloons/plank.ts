import { Group, Mesh, type BufferGeometry, type Material, type Object3D } from "three";
import { bakeParts, type PartSpec } from "../../geometry.js";
import type { RendererKit } from "../../kit.js";
import { markDynamic, setModelMeta } from "../../meta.js";
import type { ModelContext } from "../../registry.js";
import { boxFaces } from "../../stations/shared.js";
import type { LevelLayout, PlankLayout, Vec3 } from "../../types.js";
import { COLORS } from "./palette.js";

type Length = PlankLayout["length"];

/**
 * The turning plank. Its origin is the centre of the pivot tile at the height of the floor, and it points along +x: the
 * board lies from x -0.5 to `length` - 0.5 and from z -0.5 to 0.5, so that it covers its tiles exactly.
 */
export const PLANK = {
  thickness: 0.1,
  boardsPerTile: 4,
  gap: 0.012,
  /** The rope rails stand along the tiles after the pivot tile: one can step on the pivot tile from three sides. */
  rail: { z: 0.45, height: 0.42, sag: 0.06, end: 0.56 },
  stop: { at: 0.45, heights: [0.2, 0.4], bar: 0.07, stripe: 0.15 },
  /**
   * The lamp stands on an arm of the hub over the open sky beside the pivot tile, where no chef can walk, and does not
   * turn: this far from the pivot, just further than the corners of the turning board reach. It is low, so that at the
   * front it does not hide who is on the plank.
   */
  lamp: { out: 0.76, y: 0.32, arm: -0.42, radius: 0.095 },
} as const;

const box = (
  from: Vec3,
  to: Vec3,
  color: number,
  faces: readonly ("px" | "nx" | "py" | "ny" | "pz" | "nz")[] = ["px", "nx", "py", "pz", "nz"],
): PartSpec => ({ shape: { kind: "geometry", geometry: boxFaces(from, to, faces) }, color });

const post = (x: number, z: number, height: number, color: number): PartSpec => ({
  shape: {
    kind: "cylinder",
    radiusTop: 0.032,
    radiusBottom: 0.038,
    height,
    radialSegments: 6,
  },
  color,
  position: [x, height / 2, z],
});

/** The board with its rope rails, and the iron pivot under and in it. */
function deckParts(length: Length): PartSpec[] {
  const { thickness, boardsPerTile, gap, rail } = PLANK;
  const end = length - 0.5;
  const parts: PartSpec[] = [
    // Seen in the gaps between the boards.
    box([-0.488, -thickness, -0.488], [end - 0.012, -0.012, 0.488], COLORS.boardGap),
  ];
  const count = length * boardsPerTile;
  for (let i = 0; i < count; i += 1) {
    const x = -0.5 + i / boardsPerTile;
    parts.push(
      box(
        [i === 0 ? x : x + gap / 2, -thickness + 0.02, -0.5],
        [i === count - 1 ? end : x + 1 / boardsPerTile - gap / 2, 0, 0.5],
        i % 2 === 0 ? COLORS.board : COLORS.boardAlt,
      ),
    );
  }
  // The pivot: an iron plate in the board, with its hub under it.
  parts.push(
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.27,
        radiusBottom: 0.27,
        height: 0.02,
        radialSegments: 16,
      },
      color: COLORS.iron,
      position: [0, -0.005, 0],
    },
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.1,
        radiusBottom: 0.1,
        height: 0.02,
        radialSegments: 10,
      },
      color: COLORS.ironLight,
      position: [0, 0, 0],
    },
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.24,
        radiusBottom: 0.12,
        height: 0.6,
        radialSegments: 10,
      },
      color: COLORS.iron,
      position: [0, -thickness - 0.3, 0],
    },
  );
  // Rope rails, one span for each tile after the pivot tile.
  const last = end - (rail.end - 0.5);
  const spans = length - 1;
  for (const z of [-rail.z, rail.z]) {
    for (let i = 0; i <= spans; i += 1) {
      parts.push(post(rail.end + ((last - rail.end) * i) / spans, z, rail.height, COLORS.boardAlt));
    }
    for (let i = 0; i < spans; i += 1) {
      const x0 = rail.end + ((last - rail.end) * i) / spans;
      const x1 = rail.end + ((last - rail.end) * (i + 1)) / spans;
      const y = rail.height - 0.03;
      parts.push({
        shape: {
          kind: "tube",
          points: [
            [x0, y, z],
            [(x0 + x1) / 2, y - rail.sag, z],
            [x1, y, z],
          ],
          radius: 0.025,
          tubularSegments: 6,
          radialSegments: 5,
        },
        color: COLORS.rope,
      });
    }
  }
  return parts;
}

/** The unlit lamp on its post, its origin in the middle of the lamp; the arm to the hub leads along -x. */
function postParts(): PartSpec[] {
  const { out, y, arm, radius } = PLANK.lamp;
  const height = y - arm;
  return [
    {
      shape: { kind: "roundedBox", size: [out, 0.08, 0.1], radius: 0.02, segments: 1 },
      color: COLORS.iron,
      position: [-out / 2 + 0.05, arm - y, 0],
    },
    {
      shape: {
        kind: "cylinder",
        radiusTop: 0.032,
        radiusBottom: 0.045,
        height,
        radialSegments: 6,
      },
      color: COLORS.iron,
      position: [0, -height / 2, 0],
    },
    {
      shape: { kind: "sphere", radius, widthSegments: 8, heightSegments: 6 },
      color: COLORS.lampGlass,
    },
  ];
}

/**
 * The side of a plank's pivot tile where its lamp stands, as a step in tiles: over open sky, and not where the plank
 * comes to lie. A layout does not name a plank's directions, so where opposite sides are open this takes the west one,
 * or the one nearer the grid's edge, where a plank has less room (movers.test.ts holds it against every stage).
 */
export function lampSide(
  layout: LevelLayout,
  { pivot: { x, y } }: PlankLayout,
): readonly [number, number] {
  const northFirst = y < layout.height / 2;
  const sides = [
    [-1, 0],
    [0, northFirst ? -1 : 1],
    [0, northFirst ? 1 : -1],
    [1, 0],
  ] as const;
  const open = sides.find(([dx, dy]) => {
    const [cx, cy] = [x + dx, y + dy];
    if (cx < 0 || cy < 0 || cx >= layout.width || cy >= layout.height) return true;
    return layout.tiles[cy * layout.width + cx] === "water";
  });
  return open ?? sides[0];
}

/** A red and white bar from (x0, z0) to (x1, z1), along x or z, its stripes `stripe` long. */
function bar(x0: number, z0: number, x1: number, z1: number, y: number): PartSpec[] {
  const { bar: thick, stripe } = PLANK.stop;
  const alongX = x0 !== x1;
  const span = alongX ? x1 - x0 : z1 - z0;
  const count = Math.max(1, Math.round(span / stripe));
  const h = thick / 2;
  return Array.from({ length: count }, (_, i): PartSpec => {
    const a = (span * i) / count;
    const b = (span * (i + 1)) / count;
    const color = i % 2 === 0 ? COLORS.stop : COLORS.stopAlt;
    return alongX
      ? box([x0 + a, y - h, z0 - h], [x0 + b, y + h, z0 + h], color)
      : box([x0 - h, y - h, z0 + a], [x0 + h, y + h, z0 + b], color);
  });
}

/** What closes the plank: bars across its far end and round the pivot tile. */
function stopParts(length: Length): PartSpec[] {
  const { at, heights } = PLANK.stop;
  const far = length - 0.5 - (0.5 - at);
  const [low, high] = heights;
  return [
    ...[low, high].flatMap((y) => [...bar(far, -at, far, at, y), ...bar(-at, -at, -at, at, y)]),
    ...bar(-at, -at, PLANK.rail.end, -at, high),
    ...bar(-at, at, PLANK.rail.end, at, high),
    post(-at, at, high + 0.05, COLORS.stop),
    post(-at, -at, high + 0.05, COLORS.stop),
  ];
}

/** The lit lamp: a bright ball with a crown of rays, so that it is larger than the unlit one, not only brighter. */
function lampParts(): PartSpec[] {
  const { radius } = PLANK.lamp;
  const tilt = Math.PI / 3;
  const out = radius * 2.1;
  return [
    {
      shape: { kind: "sphere", radius: radius * 1.35, widthSegments: 10, heightSegments: 8 },
      color: COLORS.lamp,
    },
    ...[0, 1, 2, 3, 4, 5].map((i): PartSpec => {
      const a = (i / 6) * Math.PI * 2;
      return {
        // Points along (sin a, cos a), a little upwards.
        shape: {
          kind: "cylinder",
          radiusTop: 0,
          radiusBottom: 0.035,
          height: 0.11,
          radialSegments: 5,
        },
        color: COLORS.flameCore,
        rotation: [Math.cos(a) * tilt, 0, -Math.sin(a) * tilt],
        position: [
          Math.sin(a) * out * Math.sin(tilt),
          out * Math.cos(tilt),
          Math.cos(a) * out * Math.sin(tilt),
        ],
      };
    }),
  ];
}

const deckGeometry = (kit: RendererKit, length: Length): BufferGeometry =>
  kit.geometries.get(`prop:turning-plank|deck|${length}`, () => bakeParts(deckParts(length)));
const stopGeometry = (kit: RendererKit, length: Length): BufferGeometry =>
  kit.geometries.get(`prop:turning-plank|stop|${length}`, () => bakeParts(stopParts(length)));

/**
 * "prop:turning-plank", three tiles long until `fitPlank` gives it its length. Its children: "deck" (the board, rails
 * and pivot), "stop" (the bars that close it: shown while it joins nothing), "post" (the lamp's post and unlit lamp)
 * and "lamp" (its light). The last two do not turn with the board: a level takes them out (movers.ts).
 */
export function createTurningPlank(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const root = new Group();
  root.name = ctx.key;
  const add = (name: string, geometry: BufferGeometry, material: Material): Mesh => {
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = name !== "lamp";
    mesh.receiveShadow = name !== "lamp";
    markDynamic(mesh);
    root.add(mesh);
    return mesh;
  };
  add("deck", deckGeometry(kit, 3), kit.materials.matte);
  add("stop", stopGeometry(kit, 3), kit.materials.matte);
  const { out, y } = PLANK.lamp;
  const post = add(
    "post",
    kit.geometries.get("prop:turning-plank|post", () => bakeParts(postParts())),
    kit.materials.matte,
  );
  post.position.set(0, y, -out);
  // Its arm leads back to the hub.
  post.rotation.y = Math.PI / 2;
  add(
    "lamp",
    kit.geometries.get("prop:turning-plank|lamp", () => bakeParts(lampParts())),
    kit.materials.unlit,
  ).position.set(0, y, -out);
  setModelMeta(root, {
    key: ctx.key,
    family: "prop",
    blockout: false,
    anchors: {},
    footprint: [2.5, 0.98],
  });
  return root;
}

/** The moving parts of one plank. */
export interface PlankParts {
  readonly root: Object3D;
  readonly stop: Object3D;
  readonly lamp: Object3D;
  readonly post: Object3D;
}

/** Makes a plank model `length` tiles long: done once, when the level is built. */
export function fitPlank(kit: RendererKit, root: Object3D, length: Length): PlankParts {
  const part = (name: string): Mesh => {
    const mesh = root.getObjectByName(name);
    if (!(mesh instanceof Mesh)) throw new Error(`fitPlank: no "${name}" in ${root.name}`);
    return mesh as Mesh;
  };
  const stop = part("stop");
  part("deck").geometry = deckGeometry(kit, length);
  stop.geometry = stopGeometry(kit, length);
  // The turn first, then the rocking about the plank's own length.
  root.rotation.order = "YXZ";
  return { root, stop, lamp: part("lamp"), post: part("post") };
}
