/**
 * The chef's poses as data and pure functions: each layer writes its target angles into a Pose for a given time or
 * gait phase. Angles in the tables are degrees; a Pose holds radians (and units for the positional channels).
 *
 * Sign rule (the chef model's): for arms and legs on both sides a NEGATIVE pitch (rotation.x) swings the limb forward
 * (-90 points an arm straight ahead); for the body and the head a POSITIVE pitch tilts the top forward. Arm yaw
 * (rotation.y, order "YXZ") is stored as the bone value: inward is negative on armL and positive on armR. Arm roll
 * (rotation.z, applied first) is outward when positive on armL and negative on armR. The wrist (handR.rotation.x)
 * turns only the tools: positive turns a tool's tip back and down. The torso twist (body rotation.y) turns the chest
 * to the chef's left when positive (the right shoulder comes forward).
 */

export type ChefLocomotion = "idle" | "walk" | "run" | "dash";
export type ChefActivity = "none" | "chop" | "cook" | "wash" | "spray";
export type ChefGesture = "pickUp" | "putDown" | "throw" | "serve" | "catch";

export const CHEF_LOCOMOTIONS: readonly ChefLocomotion[] = ["idle", "walk", "run", "dash"];
export const CHEF_ACTIVITIES: readonly ChefActivity[] = ["none", "chop", "cook", "wash", "spray"];
export const CHEF_GESTURES: readonly ChefGesture[] = [
  "pickUp",
  "putDown",
  "throw",
  "serve",
  "catch",
];

export const DEG = Math.PI / 180;

/** Every channel the rig drives. */
export const POSE_CHANNELS = [
  "legL",
  "legR",
  "armLx",
  "armLy",
  "armLz",
  "armRx",
  "armRy",
  "armRz",
  "wristR",
  "bodyX",
  "bodyYaw",
  "bodyZ",
  "bodyY",
  "headX",
  "headZ",
  "hop",
] as const;
export type PoseChannel = (typeof POSE_CHANNELS)[number];

/**
 * Radians, except `bodyY` (the body's bob above its rest height, in world units, measured from the floor so the rig
 * can keep the feet planted) and `hop` (the whole chef lifted off the floor, world units).
 */
export type Pose = Record<PoseChannel, number>;
/** 1 where a layer drives the channel, 0 where it leaves the layer below it alone. */
export type PoseMask = Readonly<Record<PoseChannel, 0 | 1>>;

export function createPose(): Pose {
  return {
    legL: 0,
    legR: 0,
    armLx: 0,
    armLy: 0,
    armLz: 0,
    armRx: 0,
    armRy: 0,
    armRz: 0,
    wristR: 0,
    bodyX: 0,
    bodyYaw: 0,
    bodyZ: 0,
    bodyY: 0,
    headX: 0,
    headZ: 0,
    hop: 0,
  };
}

function mask(channels: readonly PoseChannel[]): PoseMask {
  const m = {} as Record<PoseChannel, 0 | 1>;
  for (const c of POSE_CHANNELS) m[c] = channels.includes(c) ? 1 : 0;
  return m;
}

const CHANNEL_COUNT = POSE_CHANNELS.length;
const channel = (i: number): PoseChannel => POSE_CHANNELS[i] as PoseChannel;

export function copyPose(out: Pose, from: Pose): Pose {
  for (let i = 0; i < CHANNEL_COUNT; i += 1) {
    const c = channel(i);
    out[c] = from[c];
  }
  return out;
}

export function zeroPose(out: Pose): void {
  for (let i = 0; i < CHANNEL_COUNT; i += 1) out[channel(i)] = 0;
}

/** out[c] += (layer[c] - out[c]) * weight, on the channels the mask names. */
export function blendPose(out: Pose, layer: Pose, weight: number, m: PoseMask): void {
  if (weight <= 0) return;
  for (let i = 0; i < CHANNEL_COUNT; i += 1) {
    const c = channel(i);
    if (m[c] === 1) out[c] += (layer[c] - out[c]) * weight;
  }
}

/** Speeds (world units per second) that choose the locomotion. */
export const LOCOMOTION_SPEEDS = { idleBelow: 0.15, walkBelow: 2.6 } as const;

/**
 * The pose table as implemented (degrees, units, hertz). Where it differs from the plan's table, the plan's number
 * did not fit the model's sign rule or could not put a tool on the work (see the report).
 */
export const POSES = {
  idle: { armSway: 3, swayHz: 0.8, bob: 0.02, bobHz: 1.6, headRoll: 2, headRollHz: 0.5 },
  walk: { stride: 0.7, leg: 28, arm: 22, bob: 0.035, roll: 4, lean: 4, head: 0 },
  run: { stride: 1.1, leg: 40, arm: 35, armInward: 8, bob: 0.05, roll: 6, lean: 14, head: -6 },
  /** Legs tucked back and arms swept back are positive under the sign rule. */
  dash: {
    leg: 35,
    arm: 50,
    lean: 18,
    head: -8,
    scale: [0.88, 0.9, 1.25] as const,
    /** The stretch follows a damped spring: about 0.12 s to come back after the dash, one small overshoot. */
    springHz: 6.4,
    springDamping: 0.45,
  },
  carry: { arm: -100, inward: 12, bob: 4 },
  /**
   * The counter top (0.62) is above the shoulder (0.56), so the knife reaches the board only with the arm raised: the
   * stroke runs from high above (-150) down to just above the board (-112). The wrist cocks the blade up at the top
   * (it then points at the sky, which reads as raised from the game camera) and holds it level with the board at the
   * hit.
   */
  chop: {
    up: -150,
    down: -112,
    hz: 4,
    /** Fraction of the cycle spent striking down; the rest lifts the knife. chopHit fires at the end of the strike. */
    strike: 0.3,
    wristUp: 5,
    wristDown: 47,
    roll: 8,
    left: -105,
    leftInward: 10,
    bob: 0.01,
  },
  /** The wrist follows the stir's pitch, so the ladle keeps pointing forward and down at the pot all round. */
  cook: { arm: -130, yaw: 15, pitch: 10, hz: 2, wrist: 80, roll: 6 },
  /** Raised so the brush works over the counter's front edge instead of inside it. */
  wash: { arm: -135, swing: 10, hz: 5, inward: 10, wrist: 85, lean: 8 },
  spray: { arm: -80, jitter: 2, hz: 12, inward: 12, lean: -4 },
  disconnected: { head: 20 },
} as const;

/** Gestures: their length in seconds. */
export const GESTURE_DURATIONS: Readonly<Record<ChefGesture, number>> = {
  pickUp: 0.28,
  putDown: 0.24,
  throw: 0.32,
  serve: 0.35,
  catch: 0.2,
};

/** Seconds into the throw at which the item leaves the hand. */
export const THROW_RELEASE_AT = 0.16;

/** [seconds, value] keys; values are degrees for angles and units for `hop`. Eased in-out between keys. */
type Keys = readonly (readonly [number, number])[];

/**
 * A gesture's keys per channel it drives: it overrides those channels from its first frame to its last, and the
 * rig's blending eases the chef into it and, once it is over, back out of it.
 */
export interface GestureDef {
  readonly keys: Partial<Readonly<Record<PoseChannel, Keys>>>;
}

const C = POSES.carry;

export const GESTURES: Readonly<Record<ChefGesture, GestureDef>> = {
  /** Lean in and reach down to the item, then come up into the carry pose. */
  pickUp: {
    keys: {
      bodyX: [
        [0.04, 20],
        [0.12, 20],
        [0.26, 0],
      ],
      headX: [
        [0.04, 10],
        [0.12, 10],
        [0.26, 0],
      ],
      armLx: [
        [0.04, -60],
        [0.12, -60],
        [0.26, C.arm],
      ],
      armRx: [
        [0.04, -60],
        [0.12, -60],
        [0.26, C.arm],
      ],
      armLy: [
        [0.12, 0],
        [0.26, -C.inward],
      ],
      armRy: [
        [0.12, 0],
        [0.26, C.inward],
      ],
      armLz: [[0, 0]],
      armRz: [[0, 0]],
    },
  },
  /** The reverse: from the carry pose, lean in and reach down, then let go and straighten up. */
  putDown: {
    keys: {
      bodyX: [
        [0, 0],
        [0.12, 20],
        [0.24, 8],
      ],
      headX: [
        [0, 0],
        [0.12, 10],
        [0.24, 4],
      ],
      armLx: [
        [0, C.arm],
        [0.12, -60],
        [0.24, -30],
      ],
      armRx: [
        [0, C.arm],
        [0.12, -60],
        [0.24, -30],
      ],
      armLy: [
        [0, -C.inward],
        [0.12, 0],
      ],
      armRy: [
        [0, C.inward],
        [0.12, 0],
      ],
      armLz: [[0, 0]],
      armRz: [[0, 0]],
    },
  },
  /**
   * The right arm winds back to +60 (behind the shoulder) by 0.12 s, flings forward and up to -110 by 0.2 s (the item
   * leaves at THROW_RELEASE_AT), then comes back down.
   */
  throw: {
    keys: {
      armRx: [
        [0, 30],
        [0.12, 60],
        [0.2, -110],
        [0.32, -50],
      ],
      armRy: [[0, 0]],
      armRz: [[0, 0]],
      bodyX: [
        [0, -3],
        [0.12, -6],
        [0.2, 10],
        [0.32, 3],
      ],
      bodyZ: [
        [0, 3],
        [0.12, 6],
        [0.2, -4],
        [0.32, 0],
      ],
      // The chest turns the throwing shoulder back for the wind-up and through to the front for the fling.
      bodyYaw: [
        [0, -15],
        [0.12, -30],
        [0.2, 22],
        [0.32, 5],
      ],
    },
  },
  /** Both arms push straight ahead, a lean and a little hop. */
  serve: {
    keys: {
      armLx: [
        [0, -80],
        [0.1, -90],
      ],
      armRx: [
        [0, -80],
        [0.1, -90],
      ],
      armLy: [[0, -4]],
      armRy: [[0, 4]],
      armLz: [[0, 0]],
      armRz: [[0, 0]],
      bodyX: [
        [0, 4],
        [0.1, 10],
        [0.35, 6],
      ],
      hop: [
        [0, 0],
        [0.12, 0.06],
        [0.24, 0],
      ],
    },
  },
  /** The arms snap to the carry pose while the body recoils back. */
  catch: {
    keys: {
      armLx: [[0, C.arm]],
      armRx: [[0, C.arm]],
      armLy: [[0, -C.inward]],
      armRy: [[0, C.inward]],
      armLz: [[0, 0]],
      armRz: [[0, 0]],
      bodyX: [
        [0, -8],
        [0.08, -8],
        [0.2, 0],
      ],
    },
  },
};

function keysMask(gesture: ChefGesture): PoseMask {
  return mask(Object.keys(GESTURES[gesture].keys) as PoseChannel[]);
}

export const GESTURE_MASKS: Readonly<Record<ChefGesture, PoseMask>> = {
  pickUp: keysMask("pickUp"),
  putDown: keysMask("putDown"),
  throw: keysMask("throw"),
  serve: keysMask("serve"),
  catch: keysMask("catch"),
};

export const ALL_CHANNELS: PoseMask = mask(POSE_CHANNELS);
export const CARRY_MASK: PoseMask = mask(["armLx", "armLy", "armLz", "armRx", "armRy", "armRz"]);
export const ACTIVITY_MASKS: Readonly<Record<Exclude<ChefActivity, "none">, PoseMask>> = {
  chop: mask(["armRx", "armRy", "armRz", "wristR", "armLx", "armLy", "armLz", "bodyY"]),
  cook: mask(["armRx", "armRy", "armRz", "wristR"]),
  wash: mask(["armLx", "armLy", "armLz", "armRx", "armRy", "armRz", "wristR", "bodyX"]),
  spray: mask(["armLx", "armLy", "armLz", "armRx", "armRy", "armRz", "bodyX"]),
};

/** Smoothstep: 0 → 1 with zero slope at both ends. */
export function easeInOut(x: number): number {
  const t = x <= 0 ? 0 : x >= 1 ? 1 : x;
  return t * t * (3 - 2 * t);
}

const TAU = Math.PI * 2;

/** The locomotion layer: every channel. `phase` is the gait phase in cycles, `time` the rig's clock in seconds. */
export function writeLocomotion(
  out: Pose,
  locomotion: ChefLocomotion,
  phase: number,
  time: number,
): void {
  zeroPose(out);
  switch (locomotion) {
    case "idle": {
      const p = POSES.idle;
      const sway = p.armSway * DEG * Math.sin(TAU * p.swayHz * time);
      out.armLx = sway;
      out.armRx = -sway;
      out.bodyY = p.bob * Math.sin(TAU * p.bobHz * time);
      out.headZ = p.headRoll * DEG * Math.sin(TAU * p.headRollHz * time);
      return;
    }
    case "walk":
    case "run": {
      const p = locomotion === "walk" ? POSES.walk : POSES.run;
      const s = Math.sin(TAU * phase);
      // The left leg is furthest forward at phase 0.25, the right at 0.75: the footsteps fire there.
      out.legL = -p.leg * DEG * s;
      out.legR = p.leg * DEG * s;
      out.armLx = p.arm * DEG * s;
      out.armRx = -p.arm * DEG * s;
      if (locomotion === "run") {
        out.armLy = -POSES.run.armInward * DEG;
        out.armRy = POSES.run.armInward * DEG;
      }
      out.bodyY = p.bob * Math.abs(s);
      out.bodyZ = p.roll * DEG * s;
      out.bodyX = p.lean * DEG;
      out.headX = p.head * DEG;
      return;
    }
    case "dash": {
      const p = POSES.dash;
      out.legL = p.leg * DEG;
      out.legR = p.leg * DEG;
      out.armLx = p.arm * DEG;
      out.armRx = p.arm * DEG;
      out.bodyX = p.lean * DEG;
      out.headX = p.head * DEG;
      return;
    }
  }
}

/** The rhythm the carry pose's arms bob to, in [-1, 1]: each step while moving, the idle bob while standing. */
export function carryBeat(locomotion: ChefLocomotion, phase: number, time: number): number {
  switch (locomotion) {
    case "idle":
      return Math.sin(TAU * POSES.idle.bobHz * time);
    case "walk":
    case "run":
      return Math.sin(2 * TAU * phase);
    case "dash":
      return 0;
  }
}

/** The carry layer (arms only): both arms forward under the item, turned in to its rim. */
export function writeCarry(out: Pose, beat: number): void {
  const p = POSES.carry;
  const pitch = (p.arm + p.bob * beat) * DEG;
  out.armLx = pitch;
  out.armRx = pitch;
  out.armLy = -p.inward * DEG;
  out.armRy = p.inward * DEG;
  out.armLz = 0;
  out.armRz = 0;
}

/** Where the chop's right arm is in its cycle: 1 at the top, 0 at the hit. `cycle` is in cycles (any real). */
export function chopLift(cycle: number): number {
  const f = cycle - Math.floor(cycle);
  const s = POSES.chop.strike;
  if (f < s) {
    const x = f / s;
    return 1 - x * x; // accelerating down, stopping hard on the board
  }
  return easeInOut((f - s) / (1 - s));
}

/** An activity layer (its mask says which channels it drives). `clock` is seconds since the activity started. */
export function writeActivity(
  out: Pose,
  activity: Exclude<ChefActivity, "none">,
  clock: number,
): void {
  switch (activity) {
    case "chop": {
      const p = POSES.chop;
      const lift = chopLift(clock * p.hz);
      out.armRx = (p.down + (p.up - p.down) * lift) * DEG;
      out.armRy = 0;
      out.armRz = -p.roll * DEG;
      out.wristR = (p.wristDown + (p.wristUp - p.wristDown) * lift) * DEG;
      out.armLx = p.left * DEG;
      out.armLy = -p.leftInward * DEG;
      out.armLz = 0;
      out.bodyY = p.bob * lift;
      return;
    }
    case "cook": {
      const p = POSES.cook;
      const a = TAU * p.hz * clock;
      out.armRx = (p.arm + p.pitch * Math.cos(a)) * DEG;
      out.armRy = p.yaw * Math.sin(a) * DEG;
      out.armRz = -p.roll * DEG;
      out.wristR = (p.wrist - p.pitch * Math.cos(a)) * DEG;
      return;
    }
    case "wash": {
      const p = POSES.wash;
      const s = p.swing * Math.sin(TAU * p.hz * clock);
      out.armLx = (p.arm + s) * DEG;
      out.armRx = (p.arm - s) * DEG;
      out.armLy = -p.inward * DEG;
      out.armRy = p.inward * DEG;
      out.armLz = 0;
      out.armRz = 0;
      out.wristR = p.wrist * DEG;
      out.bodyX = p.lean * DEG;
      return;
    }
    case "spray": {
      const p = POSES.spray;
      const a = TAU * p.hz * clock;
      out.armLx = (p.arm + p.jitter * Math.sin(a)) * DEG;
      out.armRx = (p.arm + p.jitter * Math.sin(a + 1.3)) * DEG;
      out.armLy = -p.inward * DEG;
      out.armRy = p.inward * DEG;
      out.armLz = 0;
      out.armRz = 0;
      out.bodyX = p.lean * DEG;
      return;
    }
  }
}

function keyed(keys: Keys, t: number): number {
  const first = keys[0];
  if (first === undefined) return 0;
  if (t <= first[0]) return first[1];
  for (let i = 1; i < keys.length; i += 1) {
    const b = keys[i];
    const a = keys[i - 1];
    if (a === undefined || b === undefined) break;
    if (t < b[0]) return a[1] + (b[1] - a[1]) * easeInOut((t - a[0]) / (b[0] - a[0]));
  }
  return keys[keys.length - 1]?.[1] ?? 0;
}

/** A gesture's channels (its mask) at `time` seconds into it. */
export function writeGesture(out: Pose, gesture: ChefGesture, time: number): void {
  const keys = GESTURES[gesture].keys;
  for (let i = 0; i < CHANNEL_COUNT; i += 1) {
    const c = channel(i);
    const k = keys[c];
    if (k !== undefined) out[c] = c === "hop" ? keyed(k, time) : keyed(k, time) * DEG;
  }
}

/** Everything that chooses the chef's target pose, apart from the continuous clocks. */
export interface ChefPoseState {
  locomotion: ChefLocomotion;
  activity: ChefActivity;
  /** Seconds since the activity started. */
  activityClock: number;
  carrying: boolean;
  connected: boolean;
  gesture: ChefGesture | null;
  /** Seconds since the gesture started. */
  gestureTime: number;
}

export function createPoseState(): ChefPoseState {
  return {
    locomotion: "idle",
    activity: "none",
    activityClock: 0,
    carrying: false,
    connected: true,
    gesture: null,
    gestureTime: 0,
  };
}

export function copyPoseState(out: ChefPoseState, from: ChefPoseState): ChefPoseState {
  out.locomotion = from.locomotion;
  out.activity = from.activity;
  out.activityClock = from.activityClock;
  out.carrying = from.carrying;
  out.connected = from.connected;
  out.gesture = from.gesture;
  out.gestureTime = from.gestureTime;
  return out;
}

/** True when the two states choose different poses (or run their activity or gesture from different times). */
export function poseStatesDiffer(a: ChefPoseState, b: ChefPoseState): boolean {
  return (
    a.locomotion !== b.locomotion ||
    a.activity !== b.activity ||
    a.carrying !== b.carrying ||
    a.connected !== b.connected ||
    a.gesture !== b.gesture ||
    (a.activity !== "none" && a.activityClock !== b.activityClock) ||
    (a.gesture !== null && a.gestureTime !== b.gestureTime)
  );
}

/**
 * The target pose: locomotion, overridden by carry, then by the activity, then by the gesture (priority gesture >
 * activity > carry > locomotion), with the head hung when disconnected. `scratch` is overwritten.
 */
export function writeTargetPose(
  out: Pose,
  state: ChefPoseState,
  phase: number,
  time: number,
  scratch: Pose,
): void {
  writeLocomotion(out, state.locomotion, phase, time);
  if (state.carrying) {
    writeCarry(scratch, carryBeat(state.locomotion, phase, time));
    blendPose(out, scratch, 1, CARRY_MASK);
  }
  if (state.activity !== "none") {
    writeActivity(scratch, state.activity, state.activityClock);
    blendPose(out, scratch, 1, ACTIVITY_MASKS[state.activity]);
  }
  if (state.gesture !== null) {
    writeGesture(scratch, state.gesture, state.gestureTime);
    blendPose(out, scratch, 1, GESTURE_MASKS[state.gesture]);
  }
  if (!state.connected) out.headX = POSES.disconnected.head * DEG;
}
