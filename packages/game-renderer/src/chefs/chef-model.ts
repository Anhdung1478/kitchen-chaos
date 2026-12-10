import { Group, Mesh, Object3D, type BufferGeometry, type Material } from "three";
import { SLOT_COLORS, type ChefId, type SlotIndex } from "../keys";
import type { RendererKit } from "../kit";
import { setModelMeta } from "../meta";
import { PALETTE, SLOT_COLOR_HEX } from "../style/palette";
import { DEFAULT_ANCHORS } from "../style/proportions";
import type { Vec3 } from "../types";
import { eyeParts, faceParts } from "./faces";
import { hatCrown, hatParts } from "./hats";
import {
  armGeometry,
  bakeInBoneSpace,
  CHEF_JOINTS,
  handOffset,
  headGeometry,
  legGeometry,
  ringGeometry,
  toolGeometry,
  torsoParts,
  type ChefTool,
  type Side,
} from "./parts";

export type { ChefTool } from "./parts";

export type ChefBone =
  "body" | "head" | "armL" | "armR" | "legL" | "legR" | "handL" | "handR" | "carry";

export const CHEF_BONES: readonly ChefBone[] = [
  "body",
  "head",
  "armL",
  "armR",
  "legL",
  "legR",
  "handL",
  "handR",
  "carry",
];
export const CHEF_TOOLS: readonly ChefTool[] = ["knife", "ladle", "brush"];

/**
 * A chef: `root` (at the feet; the caller positions it) → `yaw` (rotation y) → bones. Every bone is an Object3D whose
 * origin is its joint, with identity rotation and unit scale at rest. Forward is +z, up is +y, the chef's left is +x.
 * Geometry and materials are shared through the kit's caches: change only transforms, visibility and which cached
 * geometry the ring uses, never a geometry or material itself.
 */
export interface ChefModel {
  readonly chefId: ChefId;
  readonly root: Group;
  readonly yaw: Group;
  /**
   * Bones, each at its joint with identity rotation at rest. Axes: +z forward, +y up, +x the chef's left.
   * - armL, armR, legL, legR (both sides): a negative `rotation.x` swings the limb forward; -90 degrees points an arm
   *   straight ahead. The arms use `rotation.order = "YXZ"`, so `rotation.y` is a turn about the body's vertical axis
   *   applied after the pitch: on a pitched arm, a negative `rotation.y` on armL and a positive one on armR turn the
   *   hand inward. The legs keep the default "XYZ".
   * - body, head: a positive `rotation.x` tilts the top forward.
   * - handL, handR: the ends of the arms; the tools hang from handR. carry: a held item's bottom centre.
   */
  readonly bones: Readonly<Record<ChefBone, Object3D>>;
  /** A separate mesh so it can blink: its origin is on the eye line, so scale.y squashes the eyes in place. */
  readonly eyes: Mesh;
  readonly ring: Mesh;
  /** Parented to handR, hidden by default. */
  readonly tools: Readonly<Record<ChefTool, Mesh>>;
  /** The ground ring in the slot's colour, grey when disconnected; null hides it. */
  setRing(slot: SlotIndex | null, connected: boolean): void;
}

const FOOTPRINT: readonly [number, number] = [0.4, 0.4];

function bone(name: ChefBone, position: Vec3): Object3D {
  const b = new Object3D();
  b.name = `bone:${name}`;
  b.position.set(...position);
  return b;
}

function shadedMesh(name: string, geometry: BufferGeometry, material: Material): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

type RingColor = keyof typeof SLOT_COLOR_HEX | "ash";

function ringColor(slot: SlotIndex, connected: boolean): RingColor {
  return connected ? SLOT_COLORS[slot] : "ash";
}

/** Builds one chef from the kit's shared geometry and materials. Bones, meshes and the ring state are per instance. */
export function buildChefModel(kit: RendererKit, chefId: ChefId): ChefModel {
  const { geometries, materials } = kit;
  const J = CHEF_JOINTS;
  const geometry = (bonePart: string, build: () => BufferGeometry): BufferGeometry =>
    geometries.get(`chef:${chefId}:${bonePart}`, build);
  const ring = (color: RingColor): BufferGeometry =>
    geometries.get(`chef:ring:${color}`, () =>
      ringGeometry(color === "ash" ? PALETTE.ash : SLOT_COLOR_HEX[color]),
    );
  // Resolved once, so setRing only swaps references.
  const rings: Readonly<Record<RingColor, BufferGeometry>> = {
    coral: ring("coral"),
    sky: ring("sky"),
    lime: ring("lime"),
    sun: ring("sun"),
    ash: ring("ash"),
  };

  const root = new Group();
  root.name = `chef:${chefId}`;
  const yaw = new Group();
  yaw.name = "yaw";
  root.add(yaw);

  const body = bone("body", [0, J.hips, 0]);
  yaw.add(body);
  body.add(
    shadedMesh(
      "chef-body",
      geometry("body", () => bakeInBoneSpace(torsoParts(chefId), [0, J.hips, 0])),
      materials.matte,
    ),
  );

  const head = bone("head", [0, J.neck - J.hips, 0]);
  body.add(head);
  head.add(
    shadedMesh(
      "chef-head",
      geometry("head", () =>
        headGeometry(chefId, [...faceParts(chefId), ...hatParts(chefId)], hatCrown(chefId)),
      ),
      materials.matte,
    ),
  );
  const eyes = shadedMesh(
    "chef-eyes",
    geometry("eyes", () => bakeInBoneSpace(eyeParts(chefId), [0, J.eyes, 0])),
    materials.matte,
  );
  eyes.position.set(0, J.eyes - J.neck, 0);
  head.add(eyes);

  const arm = (side: Side): { arm: Object3D; hand: Object3D } => {
    const name = side === 1 ? "armL" : "armR";
    const a = bone(name, [side * J.shoulder.x, J.shoulder.y - J.hips, 0]);
    a.add(
      shadedMesh(
        `chef-${name}`,
        geometry(name, () => armGeometry(chefId, side)),
        materials.matte,
      ),
    );
    a.rotation.order = "YXZ";
    const hand = bone(side === 1 ? "handL" : "handR", handOffset(side));
    a.add(hand);
    body.add(a);
    return { arm: a, hand };
  };
  const left = arm(1);
  const right = arm(-1);

  const carry = bone("carry", [J.carry[0], J.carry[1] - J.hips, J.carry[2]]);
  body.add(carry);

  const legs = geometries.get("chef:legs", legGeometry);
  const leg = (side: Side): Object3D => {
    const name = side === 1 ? "legL" : "legR";
    const l = bone(name, [side * J.hip.x, J.hip.y, 0]);
    l.add(shadedMesh(`chef-${name}`, legs, materials.matte));
    yaw.add(l);
    return l;
  };
  const legL = leg(1);
  const legR = leg(-1);

  const ringMesh = new Mesh(rings.coral, materials.unlit);
  ringMesh.name = "chef-ring";
  ringMesh.castShadow = false;
  ringMesh.receiveShadow = false;
  ringMesh.visible = false;
  root.add(ringMesh);

  const tool = (name: ChefTool): Mesh => {
    const g = geometries.get(`chef:tool:${name}`, () => toolGeometry(name));
    const mesh = shadedMesh(
      `chef-tool-${name}`,
      g,
      name === "brush" ? materials.matte : materials.satin,
    );
    mesh.visible = false;
    right.hand.add(mesh);
    return mesh;
  };
  const tools = { knife: tool("knife"), ladle: tool("ladle"), brush: tool("brush") };

  setModelMeta(root, {
    key: `chef:${chefId}`,
    family: "chef",
    blockout: false,
    anchors: DEFAULT_ANCHORS.chef,
    footprint: FOOTPRINT,
  });

  return {
    chefId,
    root,
    yaw,
    bones: {
      body,
      head,
      armL: left.arm,
      armR: right.arm,
      legL,
      legR,
      handL: left.hand,
      handR: right.hand,
      carry,
    },
    eyes,
    ring: ringMesh,
    tools,
    setRing(slot, connected) {
      if (slot === null) {
        ringMesh.visible = false;
        return;
      }
      ringMesh.geometry = rings[ringColor(slot, connected)];
      ringMesh.visible = true;
    },
  };
}
