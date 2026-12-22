import { Box3, type Group, type Object3D } from "three";
import { buildChefModel, CHEF_TOOLS, type ChefModel, type ChefTool } from "../chefs/chef-model";
import { CHEF_JOINTS } from "../chefs/parts";
import { CHEF_IDS, type ChefId, type SlotIndex } from "../keys";
import type { RendererKit } from "../kit";
import { getModelMeta } from "../meta";
import { createPrng } from "../prng";
import { DIMENSIONS } from "../style/proportions";
import {
  copyPoseState,
  createPose,
  createPoseState,
  DEG,
  GESTURE_DURATIONS,
  LOCOMOTION_SPEEDS,
  POSE_CHANNELS,
  POSES,
  poseStatesDiffer,
  THROW_RELEASE_AT,
  writeTargetPose,
  type ChefActivity,
  type ChefGesture,
  type ChefLocomotion,
  type PoseChannel,
} from "./poses";

export type { ChefActivity, ChefGesture, ChefLocomotion } from "./poses";

export type ChefAnimEvent =
  | { readonly type: "footstep"; readonly foot: "L" | "R" }
  | { readonly type: "chopHit" }
  | { readonly type: "throwRelease" };

export interface ChefDriveInput {
  /** World units per second of the rendered position (predicted or interpolated). */
  readonly speed: number;
  /** PlayerSnap flags: dashing. */
  readonly dashing: boolean;
  /** flags chopping → "chop", washing → "wash", spraying → "spray"; "cook" decided by the caller. */
  readonly activity: ChefActivity;
  /** The chef holds an item. */
  readonly carrying: boolean;
  /** flags: connected. */
  readonly connected: boolean;
}

export interface ChefRig {
  readonly chefId: ChefId;
  /** Origin between the feet; the caller sets root.position; the rig owns the yaw. */
  readonly root: Group;
  /** A carried item's bottom centre sits here (counter top + clearance, 0.54 in front of the chef). Never scaled by the rig. */
  readonly carryAnchor: Object3D;
  readonly locomotion: ChefLocomotion;
  readonly activity: ChefActivity;
  readonly gesture: ChefGesture | null;
  /** Ground ring colour; null hides the ring. */
  setSlot(slot: SlotIndex | null): void;
  /** Smoothed at 18 rad/s by the shortest way round unless immediate. */
  setFacing(yaw: number, immediate?: boolean): void;
  /** A new gesture replaces a running one (blending from where the old one had got to). */
  play(gesture: ChefGesture): void;
  /**
   * Parents item to carryAnchor (rotation 0, scale DIMENSIONS.carryScale (an ingredient: DIMENSIONS.carryScaleIngredient), position 0, except that an item
   * shallower than the largest is moved back towards the chef until its near side meets the hands); returns the previous item,
   * detached, with position 0, rotation 0 and scale 1. Seating is measured once at attach: call attach(item) again
   * after the item's contents change.
   */
  attach(item: Object3D | null): Object3D | null;
  /** Advances the animation; the returned array is reused by the next call. */
  update(dt: number, input: ChefDriveInput): readonly ChefAnimEvent[];
  /** Hides the tools, detaches the carried item without disposing it, and removes root from its parent. */
  dispose(): void;
}

/** dt is clamped to this, so a stalled frame cannot fling the pose. */
export const RIG_MAX_DT = 0.1;
/** Speeds above this (a reconciliation jump, a teleport) count as this for the stride: faster than any dash. */
export const RIG_MAX_SPEED = 12;
/**
 * Blending: whenever the target pose changes state (gait, activity, carry, gesture, connection), every channel eases
 * from where it was as `angle += (target - angle) * (1 - exp(-BLEND_RATE * dt))`. The ease applies to the jump
 * between the two targets, not to the moving target itself, so the gait and work cycles keep their full swing.
 */
export const BLEND_RATE = 14;
/** A gesture starting (or replacing another) blends in faster than that: gestures are short and must read. */
export const GESTURE_BLEND_RATE = 20;
/** Shortest-way facing turn, radians per second. */
export const TURN_RATE = 18;
/** Never more than this many gait cycles in one frame: at most one footstep per frame. */
const MAX_PHASE_STEP = 0.45;
/** The dash spring is integrated in substeps no longer than this, so it is stable for any dt. */
const SPRING_STEP = 1 / 240;
const BLINK = { every: 3.2, spread: 1.2, length: 0.12, shut: 0.1 } as const;

const FOOTSTEP_L: ChefAnimEvent = Object.freeze({ type: "footstep", foot: "L" });
const FOOTSTEP_R: ChefAnimEvent = Object.freeze({ type: "footstep", foot: "R" });
const CHOP_HIT: ChefAnimEvent = Object.freeze({ type: "chopHit" });
const THROW_RELEASE: ChefAnimEvent = Object.freeze({ type: "throwRelease" });

const TOOL_FOR: Readonly<Record<ChefActivity, ChefTool | null>> = {
  none: null,
  chop: "knife",
  cook: "ladle",
  wash: "brush",
  spray: null,
};
/** A work tool shows once the right arm and wrist are within this of the work pose: never from a lowered arm. */
const TOOL_SHOW_WITHIN = 15 * DEG;
/** How far in front of the chef the carry pose's hands are (floor space z): a carried item's near side sits there. */
export const CARRY_HANDS_Z = 0.256;

const CHANNEL_COUNT = POSE_CHANNELS.length;
const channel = (i: number): PoseChannel => POSE_CHANNELS[i] as PoseChannel;

const rigs = new WeakMap<Object3D, ChefRig>();
/** Scratch for attach: the bounds of an item being seated. */
const itemBounds = new Box3();

/** Yaw whose model-forward (+z) points along grid direction (dx, dy): atan2(dx, dy). */
export function yawFromGridDirection(dx: number, dy: number): number {
  return Math.atan2(dx, dy);
}

/** For objects made by registry.create("chef:<id>") (or createChef's root). */
export function getChefRig(object: Object3D): ChefRig | null {
  return rigs.get(object) ?? null;
}

/** The same angle in [-pi, pi). */
function wrapAngle(a: number): number {
  return a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));
}

function isActivity(value: unknown): value is ChefActivity {
  return (
    value === "none" ||
    value === "chop" ||
    value === "cook" ||
    value === "wash" ||
    value === "spray"
  );
}

/**
 * The shoe's sole, in leg space (origin at the hip): the centres of its rounded back and front edges and their radius
 * (the shoe in parts.ts is a box 0.16 long from z -0.06 to 0.10, its bottom on the floor, edges rounded by 0.03).
 */
const SOLE = { y: 0.03 - CHEF_JOINTS.hip.y, back: -0.03, front: 0.07, radius: 0.03 } as const;

/** Height above the floor of the lowest point of a leg's shoe when the leg is pitched by `pitch`. */
function soleHeight(pitch: number): number {
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  const back = SOLE.y * c - SOLE.back * s;
  const front = SOLE.y * c - SOLE.front * s;
  return CHEF_JOINTS.hip.y + Math.min(back, front) - SOLE.radius;
}

export function createChef(
  kit: RendererKit,
  chefId: ChefId,
  options?: { readonly slot?: SlotIndex | null },
): ChefRig {
  const model: ChefModel = buildChefModel(kit, chefId);
  const { bones, eyes, yaw, tools } = model;

  // The ring: setRing is called only when the slot or the connection changes.
  let slot: SlotIndex | null = options?.slot ?? null;
  let connected = true;
  model.setRing(slot, connected);

  // Continuous clocks.
  let time = 0;
  let phase = 0;
  // The discrete state choosing the target pose: now, and as it was at the end of the last update.
  const state = createPoseState();
  const previous = createPoseState();
  let gesture: ChefGesture | null = null;
  let gestureTime = 0;

  // Poses: the target, the previous state's target (only on a change), the blend offset, the output, scratch.
  const target = createPose();
  const before = createPose();
  const offset = createPose();
  const gestureOffset = createPose();
  const out = createPose();
  const scratch = createPose();

  // Dash stretch spring: 0 at rest, 1 fully stretched.
  let stretch = 0;
  let stretchVelocity = 0;

  let facing = 0;
  let facingTarget = 0;

  const random = createPrng(Math.max(CHEF_IDS.indexOf(chefId), 0));
  const nextBlinkDelay = (): number => BLINK.every + (random() * 2 - 1) * BLINK.spread;
  let blinkIn = nextBlinkDelay();
  let blinkLeft = 0;

  let shownTool: ChefTool | null = null;
  let carried: Object3D | null = null;
  let disposed = false;
  const events: ChefAnimEvent[] = [];

  const showTool = (tool: ChefTool | null): void => {
    if (tool === shownTool) return;
    for (let i = 0; i < CHEF_TOOLS.length; i += 1) {
      const name = CHEF_TOOLS[i] as ChefTool;
      tools[name].visible = name === tool;
    }
    shownTool = tool;
  };

  const resetTransform = (item: Object3D, scale: number): void => {
    item.position.set(0, 0, 0);
    item.rotation.set(0, 0, 0);
    item.scale.setScalar(scale);
  };

  /** Parents a carried item at carry scale, its near side no further out than the hands. */
  const seat = (item: Object3D): void => {
    item.removeFromParent();
    const family = getModelMeta(item)?.family;
    resetTransform(
      item,
      family === "ingredient" || family === "filled-bread"
        ? DIMENSIONS.carryScaleIngredient
        : DIMENSIONS.carryScale,
    );
    item.updateMatrixWorld(true);
    itemBounds.setFromObject(item, true);
    const nearSide = CHEF_JOINTS.carry[2] + itemBounds.min.z;
    if (!itemBounds.isEmpty() && nearSide > CARRY_HANDS_Z)
      item.position.z = CARRY_HANDS_Z - nearSide;
    bones.carry.add(item);
  };

  const detach = (): Object3D | null => {
    const item = carried;
    carried = null;
    if (item !== null) {
      // Only take the item back if it is still in the hands; the scene may have moved it elsewhere.
      if (item.parent === bones.carry) {
        item.removeFromParent();
        resetTransform(item, 1);
        item.updateMatrix();
      }
    }
    return item;
  };

  const apply = (): void => {
    // Swinging legs lift a heel or lower a toe: the whole chef moves by that much so the lower shoe stays on the
    // floor, and the body moves back by it so the bob is measured from the floor.
    const ground = Math.min(soleHeight(out.legL), soleHeight(out.legR));
    bones.legL.rotation.x = out.legL;
    bones.legR.rotation.x = out.legR;
    bones.armL.rotation.set(out.armLx, out.armLy, out.armLz);
    bones.armR.rotation.set(out.armRx, out.armRy, out.armRz);
    bones.handR.rotation.x = out.wristR;
    bones.body.rotation.set(out.bodyX, out.bodyYaw, out.bodyZ);
    bones.head.rotation.set(out.headX, 0, out.headZ);
    yaw.position.y = out.hop - ground;
    bones.body.position.y = CHEF_JOINTS.hips + out.bodyY + ground;
    const [sx, sy, sz] = POSES.dash.scale;
    bones.body.scale.set(1 + (sx - 1) * stretch, 1 + (sy - 1) * stretch, 1 + (sz - 1) * stretch);
    yaw.rotation.y = facing;
  };

  const stepSpring = (dt: number, goal: number): void => {
    if (dt <= 0) return;
    const omega = Math.PI * 2 * POSES.dash.springHz;
    const zeta = POSES.dash.springDamping;
    const steps = Math.ceil(dt / SPRING_STEP);
    const h = dt / steps;
    for (let i = 0; i < steps; i += 1) {
      const a = omega * omega * (goal - stretch) - 2 * zeta * omega * stretchVelocity;
      stretchVelocity += a * h;
      stretch += stretchVelocity * h;
    }
  };

  const rig: ChefRig = {
    chefId,
    root: model.root,
    carryAnchor: bones.carry,
    get locomotion() {
      return state.locomotion;
    },
    get activity() {
      return state.activity;
    },
    get gesture() {
      return gesture;
    },
    setSlot(next) {
      if (next === slot) return;
      slot = next;
      model.setRing(slot, connected);
    },
    setFacing(yawTarget, immediate = false) {
      if (!Number.isFinite(yawTarget)) return;
      facingTarget = wrapAngle(yawTarget);
      if (immediate) {
        facing = facingTarget;
        yaw.rotation.y = facing;
      }
    },
    play(next) {
      if (disposed || !Object.hasOwn(GESTURE_DURATIONS, next)) return;
      gesture = next;
      gestureTime = 0;
    },
    attach(item) {
      if (item !== null && item === carried) {
        seat(item);
        return null;
      }
      const previousItem = detach();
      if (item !== null && !disposed) {
        seat(item);
        carried = item;
      }
      return previousItem;
    },
    update(rawDt, input) {
      events.length = 0;
      if (disposed) return events;
      const dt = Number.isFinite(rawDt) && rawDt > 0 ? Math.min(rawDt, RIG_MAX_DT) : 0;
      const speed =
        Number.isFinite(input.speed) && input.speed > 0 ? Math.min(input.speed, RIG_MAX_SPEED) : 0;
      const live = input.connected !== false;
      if (live !== connected) {
        connected = live;
        model.setRing(slot, connected);
      }

      // The previous state, its clocks run on to now: what the pose would be had nothing changed.
      previous.activityClock += dt;
      if (previous.gesture !== null) previous.gestureTime += dt;

      state.connected = live;
      state.carrying = input.carrying === true;
      state.locomotion = !live
        ? "idle"
        : input.dashing === true
          ? "dash"
          : speed < LOCOMOTION_SPEEDS.idleBelow
            ? "idle"
            : speed < LOCOMOTION_SPEEDS.walkBelow
              ? "walk"
              : "run";
      const activity: ChefActivity = live && isActivity(input.activity) ? input.activity : "none";
      const chopBefore = activity === state.activity ? state.activityClock * POSES.chop.hz : 0;
      state.activityClock = activity === state.activity ? state.activityClock + dt : dt;
      state.activity = activity;
      time += dt;

      // Gait: distance-driven, so the feet do not slide when the speed changes.
      if (state.locomotion === "walk" || state.locomotion === "run") {
        const stride = state.locomotion === "walk" ? POSES.walk.stride : POSES.run.stride;
        const from = phase;
        phase += Math.min((speed * dt) / stride, MAX_PHASE_STEP);
        if (live) {
          if (from < 0.25 && phase >= 0.25) events.push(FOOTSTEP_L);
          else if (from < 0.75 && phase >= 0.75) events.push(FOOTSTEP_R);
          else if (phase >= 1.25) events.push(FOOTSTEP_L);
        }
        phase -= Math.floor(phase);
      }

      if (live && activity === "chop") {
        const strike = POSES.chop.strike;
        const after = state.activityClock * POSES.chop.hz;
        if (Math.floor(after - strike) > Math.floor(chopBefore - strike)) events.push(CHOP_HIT);
      }

      if (gesture !== null) {
        const from = gestureTime;
        gestureTime += dt;
        if (
          live &&
          gesture === "throw" &&
          from < THROW_RELEASE_AT &&
          gestureTime >= THROW_RELEASE_AT
        ) {
          events.push(THROW_RELEASE);
        }
        if (gestureTime >= GESTURE_DURATIONS[gesture]) {
          gesture = null;
          gestureTime = 0;
        }
      }
      state.gesture = gesture;
      state.gestureTime = gestureTime;

      // Blend: a change of state adds the jump between the two targets to the offset, which decays.
      writeTargetPose(target, state, phase, time, scratch);
      if (poseStatesDiffer(previous, state)) {
        writeTargetPose(before, previous, phase, time, scratch);
        const started =
          state.gesture !== null &&
          (state.gesture !== previous.gesture || state.gestureTime < previous.gestureTime);
        const into = started ? gestureOffset : offset;
        for (let i = 0; i < CHANNEL_COUNT; i += 1) {
          const c = channel(i);
          into[c] += before[c] - target[c];
        }
      }
      const keep = Math.exp(-BLEND_RATE * dt);
      const keepGesture = Math.exp(-GESTURE_BLEND_RATE * dt);
      for (let i = 0; i < CHANNEL_COUNT; i += 1) {
        const c = channel(i);
        offset[c] *= keep;
        gestureOffset[c] *= keepGesture;
        out[c] = target[c] + offset[c] + gestureOffset[c];
      }
      copyPoseState(previous, state);

      stepSpring(dt, state.locomotion === "dash" ? 1 : 0);
      const turn = wrapAngle(facingTarget - facing);
      const maxTurn = TURN_RATE * dt;
      facing = wrapAngle(facing + Math.max(-maxTurn, Math.min(maxTurn, turn)));
      apply();

      if (blinkLeft > 0) {
        blinkLeft -= dt;
      } else {
        blinkIn -= dt;
        if (blinkIn <= 0) {
          blinkLeft = BLINK.length;
          blinkIn = nextBlinkDelay();
        }
      }
      eyes.scale.y = blinkLeft > 0 ? BLINK.shut : 1;

      const tool = TOOL_FOR[activity];
      const atWork =
        gesture === null &&
        Math.abs(offset.armRx + gestureOffset.armRx) < TOOL_SHOW_WITHIN &&
        Math.abs(offset.armRy + gestureOffset.armRy) < TOOL_SHOW_WITHIN &&
        Math.abs(offset.wristR + gestureOffset.wristR) < TOOL_SHOW_WITHIN;
      showTool(tool !== null && atWork ? tool : null);
      return events;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      showTool(null);
      detach();
      model.root.removeFromParent();
      rigs.delete(model.root);
    },
  };

  // The rest pose, so a rig that is never updated stands naturally.
  writeTargetPose(out, state, phase, time, scratch);
  apply();
  rigs.set(model.root, rig);
  return rig;
}
