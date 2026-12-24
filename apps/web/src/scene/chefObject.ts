// The match's chefs: createChefObject wraps the renderer's ChefRig (the game uses it); the blockout
// chef, a capsule in the chef's colour with a nose and a ring of its slot colour, stays for tests.
import {
  CHEF_IDS,
  createChef,
  DIMENSIONS,
  type ChefActivity,
  type ChefAnimEvent,
  type ChefId,
  type ChefRig,
  type RendererKit,
  type SlotIndex,
} from "@kc/game-renderer";
import {
  BoxGeometry,
  CapsuleGeometry,
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  RingGeometry,
} from "three";
import type { ChefFrame, RenderFrame } from "../game/runtime";
import { PLAYER_FLAG } from "../net/protocol";
import { CHEF_COLORS, CHEF_FALLBACK_COLOR, INK_800, slotColor } from "../ui/theme";
import { disposeObjectTree } from "./blockout";
import { facingToRotationY, gridToWorld } from "./coords";

export interface ChefObject {
  root: Object3D;
  carryAnchor: Object3D;
  setFrame(c: ChefFrame, dt: number): void;
  dispose(): void;
}

const RADIUS = 0.28;
const LENGTH = DIMENSIONS.chefHeight - 2 * RADIUS;
const BOB_HZ = 2;
const BOB_AMPLITUDE = 0.04;
const DASH_STRETCH = 1.15;
const NOSE_COLOUR = INK_800;
const FALLBACK_CHEF_COLOUR = CHEF_FALLBACK_COLOR;

/** The same lightness in grey (linear channels), for a disconnected chef. */
function greyOf(c: Color): Color {
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return new Color(l, l, l);
}

export function createBlockoutChef(chefId: string, slot: number): ChefObject {
  const root = new Group();
  root.name = `chef:${slot}`;

  const ring = new Mesh(
    new RingGeometry(0.36, 0.46, 32),
    new MeshStandardMaterial({ color: new Color(slotColor(slot)), roughness: 0.6 }),
  );
  ring.name = "ring";
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.01;
  ring.receiveShadow = true;
  root.add(ring);

  const pivot = new Group();
  pivot.name = "bodyPivot";
  root.add(pivot);

  const baseColour = new Color(CHEF_COLORS[chefId] ?? FALLBACK_CHEF_COLOUR);
  const greyColour = greyOf(baseColour);
  const bodyMaterial = new MeshStandardMaterial({ color: baseColour.clone(), roughness: 0.7 });
  const body = new Mesh(new CapsuleGeometry(RADIUS, LENGTH, 6, 16), bodyMaterial);
  body.name = "body";
  body.position.y = DIMENSIONS.chefHeight / 2;
  body.castShadow = true;
  pivot.add(body);

  const nose = new Mesh(
    new BoxGeometry(0.14, 0.1, 0.12),
    new MeshStandardMaterial({ color: new Color(NOSE_COLOUR) }),
  );
  nose.name = "nose";
  nose.position.set(0, DIMENSIONS.chefHeight * 0.7, RADIUS);
  pivot.add(nose);

  const carryAnchor = new Object3D();
  carryAnchor.name = "carryAnchor";
  carryAnchor.position.set(0, DIMENSIONS.carryHeight, RADIUS + 0.14);
  pivot.add(carryAnchor);

  let bobTime = 0;
  let greyed = false;

  return {
    root,
    carryAnchor,
    setFrame(c, dt) {
      gridToWorld(c.x, c.y, 0, root.position);
      root.rotation.y = facingToRotationY(c.facing);
      const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
      if ((c.flags & PLAYER_FLAG.moving) !== 0) {
        bobTime += step;
        pivot.position.y = BOB_AMPLITUDE * Math.sin(2 * Math.PI * BOB_HZ * bobTime);
      } else {
        bobTime = 0;
        pivot.position.y = 0;
      }
      pivot.scale.z = (c.flags & PLAYER_FLAG.dashing) !== 0 ? DASH_STRETCH : 1;
      const wantGrey = !c.connected;
      if (wantGrey !== greyed) {
        greyed = wantGrey;
        bodyMaterial.color.copy(wantGrey ? greyColour : baseColour);
      }
    },
    dispose() {
      root.removeFromParent();
      disposeObjectTree(root);
    },
  };
}

/** Shows and poses every chef in the frame (by slot); hides the ones the frame does not list. */
export function applyChefFrames(
  chefs: ReadonlyMap<number, ChefObject>,
  frame: RenderFrame | null,
  dt: number,
): void {
  for (const chef of chefs.values()) chef.root.visible = false;
  if (frame === null) return;
  for (const c of frame.chefs) {
    const chef = chefs.get(c.slot);
    if (chef === undefined) continue;
    chef.root.visible = true;
    chef.setFrame(c, dt);
  }
}

/** How fast the speed fed to the rig follows the measured one (1/s): its gait thresholds have no hysteresis. */
export const SPEED_SMOOTHING_RATE = 10;

/**
 * How much larger than its model a chef is drawn in a match, so that its face is seen from above.
 * Drawing only: where it stands, what it reaches and what it collides with are the simulation's.
 * What it carries grows with it (a dish comes out at its size on a counter); the ground ring does not.
 */
export const MATCH_CHEF_SCALE = 1.18;

/** A chef drawn by the renderer's rig. */
export interface RigChefObject {
  readonly rig: ChefRig;
  readonly root: Object3D;
  /** Places, turns and animates the chef from its frame; returns the rig's events (a reused array). */
  drive(
    c: ChefFrame,
    dt: number,
    activity: ChefActivity,
    carrying: boolean,
  ): readonly ChefAnimEvent[];
  dispose(): void;
}

function chefIdOf(id: string): ChefId {
  return (CHEF_IDS as readonly string[]).includes(id) ? (id as ChefId) : "tomato";
}

function slotIndexOf(slot: number): SlotIndex | null {
  return slot === 0 || slot === 1 || slot === 2 || slot === 3 ? slot : null;
}

export function createChefObject(kit: RendererKit, chefId: string, slot: number): RigChefObject {
  const rig = createChef(kit, chefIdOf(chefId), { slot: slotIndexOf(slot) });
  rig.root.name = `chef:${slot}`;
  // About the feet: the root's origin is between them. The ring is a child of the root and is drawn
  // as large as before.
  rig.root.scale.setScalar(MATCH_CHEF_SCALE);
  rig.root.getObjectByName("chef-ring")?.scale.setScalar(1 / MATCH_CHEF_SCALE);
  // One input object, rewritten every frame: the per-frame path allocates nothing.
  const input = {
    speed: 0,
    dashing: false,
    activity: "none" as ChefActivity,
    carrying: false,
    connected: true,
  };
  let speed = 0;
  let posed = false;
  return {
    rig,
    root: rig.root,
    drive(c, dt, activity, carrying) {
      const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
      const measured = Number.isFinite(c.speed) && c.speed > 0 ? c.speed : 0;
      speed += (measured - speed) * (1 - Math.exp(-SPEED_SMOOTHING_RATE * step));
      gridToWorld(c.x, c.y, 0, rig.root.position);
      rig.setFacing(facingToRotationY(c.facing), !posed);
      posed = true;
      input.speed = speed;
      input.dashing = (c.flags & PLAYER_FLAG.dashing) !== 0;
      input.activity = activity;
      input.carrying = carrying;
      input.connected = c.connected;
      return rig.update(step, input);
    },
    dispose() {
      rig.dispose();
    },
  };
}
