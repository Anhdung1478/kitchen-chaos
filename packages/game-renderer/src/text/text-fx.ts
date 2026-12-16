import { Group, Quaternion, Vector3, type Camera } from "three";
import type { RendererKit } from "../kit";
import { warnInDevelopment } from "../overlays/dev-warning";
import { PALETTE, SLOT_COLOR_HEX } from "../style/palette";
import type { Vec3Like } from "../types";
import { CAP_HEIGHT } from "./glyphs";
import { createStrokeBuffer, writeStrokeText } from "./layout";
import {
  createTextPool,
  TEXT_ITEM_CAPACITY,
  TEXT_ITEM_STROKES,
  TEXT_STROKE_CAPACITY,
} from "./text-pool";

/** Score pop-ups: sizes in world units, times in seconds. Shared by the code and its tests. */
export const POPUP = {
  /** Live pop-ups; a ninth reuses the oldest. */
  capacity: 8,
  capHeight: 0.32,
  comboCapHeight: 0.22,
  /** Between the centres of the amount line and the combo line below it. */
  comboOffset: 0.36,
  rise: 0.9,
  life: 1.1,
  /** Scale goes 0 to `peak` to 1 over this long. */
  popIn: 0.18,
  peak: 1.2,
  shrinkOut: 0.25,
  /** Pop-ups started within this long of each other, and `stackRadius` apart, are stacked (see stackOffset). */
  stackWindow: 0.15,
  stackRadius: 0.3,
  /** Each further pop-up of such a group sits this much higher on the screen, and `stackShift` aside, alternating. */
  stackRise: 0.75,
  stackShift: 0.12,
} as const;

/** The match countdown. */
export const COUNTDOWN = {
  capHeight: 2.2,
  /** The word is made smaller, not wider, than this (world units). */
  maxWidth: 12,
  defaultHeight: 2,
  punchScale: 1.6,
  punchTime: 0.25,
  /** 3, 2, 1: full size until `hold`, gone at `end`. */
  hold: 0.85,
  end: 1,
  /** The word: shown this long, wobbling for the first `wobbleTime`, shrinking out over the last `wordShrink`. */
  wordLife: 1.4,
  wordShrink: 0.2,
  wobbleTime: 0.3,
  wobbleAngle: 0.08,
} as const;

export interface TextFx {
  /** Add to the scene root (identity transform). Two draw calls whatever the number of texts. */
  readonly root: Group;
  /** Live strokes and pop-ups, as of the last update. */
  readonly count: { readonly strokes: number; readonly popups: number };
  /** What the pools hold. A pop-up that does not fit is dropped, with one development warning. */
  readonly capacity: { readonly strokes: number; readonly popups: number };
  /** The instanced meshes under `root`: the backing and the strokes. */
  readonly drawCalls: number;
  /** "+<amount>", with a second line "x<combo>" when combo > 1. Starts drawing at the next kit update. */
  scorePopup(at: Vec3Like, amount: number, options?: { readonly combo?: number }): void;
  /** 3, 2, 1, then 0 shows `word` (default "COOK!"; pass the i18n string). Replaces the countdown on screen. */
  countdown(n: 3 | 2 | 1 | 0, options?: { readonly at?: Vec3Like; readonly word?: string }): void;
  clear(): void;
  dispose(): void;
}

const easeOut = (u: number): number => 1 - (1 - u) * (1 - u);
const easeIn = (u: number): number => u * u;
const clamp01 = (u: number): number => Math.min(Math.max(u, 0), 1);

/** Scale of a pop-up `age` seconds after it started; 0 outside its life. */
export function popupScale(age: number): number {
  if (age < 0 || age >= POPUP.life) return 0;
  let scale = 1;
  if (age < POPUP.popIn) {
    const u = age / POPUP.popIn;
    // Up to the peak in the first 60 %, settling to 1 in the rest.
    scale =
      u < 0.6 ? POPUP.peak * easeOut(u / 0.6) : POPUP.peak + (1 - POPUP.peak) * ((u - 0.6) / 0.4);
  }
  const outStart = POPUP.life - POPUP.shrinkOut;
  if (age > outStart) scale *= 1 - easeIn(clamp01((age - outStart) / POPUP.shrinkOut));
  return scale;
}

/** How far a pop-up has risen `age` seconds after it started. */
export function popupRise(age: number): number {
  return POPUP.rise * easeOut(clamp01(age / POPUP.life));
}

/** Scale of the countdown `age` seconds after it started; 0 once it is over. `word` is the "0" step. */
export function countdownScale(age: number, word: boolean): number {
  const life = word ? COUNTDOWN.wordLife : COUNTDOWN.end;
  if (age < 0 || age >= life) return 0;
  let scale = 1;
  if (age < COUNTDOWN.punchTime) {
    scale = 1 + (COUNTDOWN.punchScale - 1) * (1 - easeOut(age / COUNTDOWN.punchTime));
  }
  const outStart = word ? life - COUNTDOWN.wordShrink : COUNTDOWN.hold;
  if (age > outStart) scale *= 1 - easeIn(clamp01((age - outStart) / (life - outStart)));
  return scale;
}

/** Roll of the countdown word (radians about the view direction): a decaying shake in its first 0.3 s. */
export function countdownRoll(age: number): number {
  if (age < 0 || age >= COUNTDOWN.wobbleTime) return 0;
  const u = age / COUNTDOWN.wobbleTime;
  return COUNTDOWN.wobbleAngle * Math.sin(u * Math.PI * 4) * (1 - u);
}

/** The offsets of a pop-up that starts with `earlier` pop-ups already stacked at its place. */
export function stackOffset(earlier: number): { readonly x: number; readonly y: number } {
  const side = earlier % 2 === 1 ? 1 : -1;
  return {
    x: earlier === 0 ? 0 : side * POPUP.stackShift * Math.ceil(earlier / 2),
    y: earlier * POPUP.stackRise,
  };
}

function wholeNumber(value: number): number {
  return Number.isFinite(value) ? Math.round(Math.abs(value)) : 0;
}

export function createTextFx(kit: RendererKit): TextFx {
  const pool = createTextPool(kit);
  const root = new Group();
  root.name = "text-fx";
  root.add(pool.back, pool.front);
  // Until the first update with a camera, text faces +z: the direction a camera at identity looks from.
  const rotation = new Quaternion();
  const measure = createStrokeBuffer(TEXT_ITEM_STROKES);

  const popSlot = new Int8Array(POPUP.capacity).fill(-1);
  const popStart = new Float64Array(POPUP.capacity);
  const popX = new Float64Array(POPUP.capacity);
  const popY = new Float64Array(POPUP.capacity);
  const popZ = new Float64Array(POPUP.capacity);
  // The stacking offset is along the camera's right and up directions, so it shows the same from any camera tilt.
  const popStackX = new Float64Array(POPUP.capacity);
  const popStackY = new Float64Array(POPUP.capacity);
  const right = new Vector3();
  const up = new Vector3();
  let popups = 0;

  let countSlot = -1;
  let countStart = 0;
  let countWord = false;
  let countX = 0;
  let countY = 0;
  let countZ = 0;

  // The animation clock. A NaN or infinite dt makes the kit's time so: the last finite time is kept instead.
  let lastTime = 0;
  const clock = (): number => {
    const time = kit.time.value;
    if (Number.isFinite(time)) lastTime = time;
    return lastTime;
  };

  let warned = false;
  /** Says which of the three limits was hit; one warning per fx. */
  const warnFull = (slot: number): void => {
    if (warned) return;
    warned = true;
    const which =
      slot < 0
        ? `all ${TEXT_ITEM_CAPACITY} text slots are in use`
        : pool.lastReject === "slot"
          ? `a text has more than ${TEXT_ITEM_STROKES} strokes`
          : `the pool of ${TEXT_STROKE_CAPACITY} strokes is full`;
    warnInDevelopment(`text is full (${which}): a text was dropped`);
  };

  const endPopup = (index: number): void => {
    const slot = popSlot[index] ?? -1;
    if (slot >= 0) pool.release(slot);
    popSlot[index] = -1;
    popups -= 1;
  };
  const endCountdown = (): void => {
    if (countSlot >= 0) pool.release(countSlot);
    countSlot = -1;
  };

  const release = kit.own({
    update(_dt: number, camera: Camera | null) {
      if (camera !== null) camera.getWorldQuaternion(rotation);
      const now = clock();
      right.set(1, 0, 0).applyQuaternion(rotation);
      up.set(0, 1, 0).applyQuaternion(rotation);
      for (let i = 0; i < POPUP.capacity; i += 1) {
        const slot = popSlot[i] ?? -1;
        if (slot < 0) continue;
        const age = now - (popStart[i] ?? 0);
        if (age >= POPUP.life) {
          endPopup(i);
          continue;
        }
        const sx = popStackX[i] ?? 0;
        const sy = popStackY[i] ?? 0;
        pool.setPose(
          slot,
          (popX[i] ?? 0) + right.x * sx + up.x * sy,
          (popY[i] ?? 0) + popupRise(age) + right.y * sx + up.y * sy,
          (popZ[i] ?? 0) + right.z * sx + up.z * sy,
          popupScale(age),
          0,
        );
      }
      if (countSlot >= 0) {
        const age = now - countStart;
        const scale = countdownScale(age, countWord);
        if (scale === 0 && age > 0) endCountdown();
        else {
          pool.setPose(
            countSlot,
            countX,
            countY,
            countZ,
            scale,
            countWord ? countdownRoll(age) : 0,
          );
        }
      }
      pool.update(rotation);
    },
    dispose() {
      pool.dispose();
      root.removeFromParent();
    },
  });

  return {
    root,
    count: {
      get strokes() {
        return pool.count;
      },
      get popups() {
        return popups;
      },
    },
    capacity: { strokes: TEXT_STROKE_CAPACITY, popups: POPUP.capacity },
    drawCalls: 2,
    scorePopup(at, amount, options) {
      const now = clock();
      let index = popSlot.indexOf(-1);
      if (index < 0) {
        // Full: the oldest gives way (the first of equals).
        index = 0;
        for (let i = 1; i < POPUP.capacity; i += 1) {
          if ((popStart[i] ?? 0) < (popStart[index] ?? 0)) index = i;
        }
        endPopup(index);
      }
      let earlier = 0;
      for (let i = 0; i < POPUP.capacity; i += 1) {
        if ((popSlot[i] ?? -1) < 0 || now - (popStart[i] ?? 0) >= POPUP.stackWindow) continue;
        if (
          Math.abs((popX[i] ?? 0) - at.x) < POPUP.stackRadius &&
          Math.abs((popZ[i] ?? 0) - at.z) < POPUP.stackRadius
        ) {
          earlier += 1;
        }
      }
      const slot = pool.open();
      const combo = options?.combo ?? 1;
      const sign = amount < 0 ? "-" : "+";
      const fits =
        slot >= 0 &&
        pool.addLine(
          slot,
          `${sign}${wholeNumber(amount)}`,
          POPUP.capHeight,
          amount < 0 ? SLOT_COLOR_HEX.coral : SLOT_COLOR_HEX.sun,
          0,
          0,
        ) &&
        (!(combo > 1) ||
          pool.addLine(
            slot,
            `×${wholeNumber(combo)}`,
            POPUP.comboCapHeight,
            SLOT_COLOR_HEX.coral,
            0,
            -POPUP.comboOffset,
          ));
      if (!fits) {
        warnFull(slot);
        if (slot >= 0) pool.release(slot);
        return;
      }
      const stack = stackOffset(earlier);
      popSlot[index] = slot;
      popStart[index] = now;
      popX[index] = at.x;
      popY[index] = at.y;
      popZ[index] = at.z;
      popStackX[index] = stack.x;
      popStackY[index] = stack.y;
      popups += 1;
      pool.setPose(slot, popX[index] ?? 0, popY[index] ?? 0, popZ[index] ?? 0, 0, 0);
    },
    countdown(n, options) {
      endCountdown();
      const word = n === 0;
      const text = word ? (options?.word ?? "COOK!") : String(n);
      writeStrokeText(text, measure);
      // A long word is made smaller to stay on screen.
      const cap = Math.min(
        COUNTDOWN.capHeight,
        measure.width > 0 ? (COUNTDOWN.maxWidth * CAP_HEIGHT) / measure.width : COUNTDOWN.capHeight,
      );
      const slot = pool.open();
      const color = word ? SLOT_COLOR_HEX.sun : PALETTE.white;
      const whole = slot >= 0 && pool.addLine(slot, text, cap, color, 0, 0);
      // A word over the slot's strokes is shown cut after its last whole glyph, with a warning; nothing at all is shown
      // only when the pool itself has no room.
      if (!whole) {
        warnFull(slot);
        if (slot < 0 || pool.strokesOf(slot) === 0) {
          if (slot >= 0) pool.release(slot);
          return;
        }
      }
      countSlot = slot;
      countStart = clock();
      countWord = word;
      countX = options?.at?.x ?? 0;
      countY = options?.at?.y ?? COUNTDOWN.defaultHeight;
      countZ = options?.at?.z ?? 0;
      pool.setPose(slot, countX, countY, countZ, COUNTDOWN.punchScale, 0);
    },
    clear() {
      for (let i = 0; i < POPUP.capacity; i += 1) if ((popSlot[i] ?? -1) >= 0) endPopup(i);
      endCountdown();
    },
    dispose() {
      release();
      pool.dispose();
      root.removeFromParent();
    },
  };
}
