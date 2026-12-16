// The blockout chef: a capsule in the chef's colour with a nose that shows its facing, standing in
// a floor ring of its slot colour. The renderer's chef rig replaces it in a later scene task.
import { DIMENSIONS } from "@kc/game-renderer";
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
import { CHEF_COLORS, slotColor } from "../ui/theme";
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
const NOSE_COLOUR = "#3B2A1E";
const FALLBACK_CHEF_COLOUR = "#C9CED6";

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
