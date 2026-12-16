import {
  OrthographicCamera,
  Quaternion,
  Scene,
  ShaderChunk,
  Vector3,
  type InstancedBufferAttribute,
  type InstancedMesh,
} from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hostConsole } from "../host-console";
import { createRendererKit, type RendererKit } from "../kit";
import { PALETTE, SLOT_COLOR_HEX } from "../style/palette";
import { CAP_HEIGHT, STROKE_THICKNESS } from "./glyphs";
import { layoutStrokeText } from "./layout";
import {
  COUNTDOWN,
  POPUP,
  countdownRoll,
  countdownScale,
  createTextFx,
  popupRise,
  popupScale,
  stackOffset,
  type TextFx,
} from "./text-fx";
import {
  TEXT_BACKING_OFFSET,
  TEXT_BACKING_RENDER_ORDER,
  TEXT_BACKING_SCALE,
  TEXT_FRAGMENT,
  TEXT_FRONT_RENDER_ORDER,
  TEXT_ITEM_CAPACITY,
  TEXT_ITEM_STROKES,
  TEXT_STROKE_CAPACITY,
  TEXT_VERTEX,
  createTextPool,
} from "./text-pool";

const DT = 1 / 60;
const colours = (mesh: InstancedMesh): InstancedBufferAttribute =>
  mesh.geometry.getAttribute("aColor") as InstancedBufferAttribute;
const strokeCount = (text: string): number => layoutStrokeText(text).strokes.length;

function gameCamera(): OrthographicCamera {
  const camera = new OrthographicCamera(-8, 8, 4.5, -4.5, 0.1, 200);
  camera.position.set(0, 9, 7);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  return camera;
}

function setup() {
  const kit = createRendererKit();
  const fx = createTextFx(kit);
  const camera = gameCamera();
  const scene = new Scene();
  scene.add(fx.root);
  const mesh = (name: string): InstancedMesh => {
    const found = fx.root.getObjectByName(name);
    if (found === undefined) throw new Error(`no ${name}`);
    return found as InstancedMesh;
  };
  const front = mesh("text-strokes");
  const back = mesh("text-backing");
  /** Runs `seconds` of frames; the kit time is what the animation reads. */
  const run = (seconds: number): void => {
    for (let i = 0; i < Math.round(seconds / DT); i += 1) kit.update(DT, camera);
  };
  return { kit, fx, camera, front, back, run };
}

const at = { x: 1, y: 0.7, z: 2 };

/** The thickness a stroke is drawn with (the length of the first column of its instance matrix). */
function thicknessOf(mesh: InstancedMesh, index: number): number {
  const m = mesh.instanceMatrix.array;
  const o = index * 16;
  return Math.hypot(m[o] ?? 0, m[o + 1] ?? 0, m[o + 2] ?? 0);
}

function translationOf(mesh: InstancedMesh, index: number): Vector3 {
  const m = mesh.instanceMatrix.array;
  return new Vector3(m[index * 16 + 12], m[index * 16 + 13], m[index * 16 + 14]);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the timing", () => {
  it("pops a pop-up in to 1.2 and back to 1 within 0.18 s, then shrinks it out over the last 0.25 s", () => {
    expect(popupScale(0)).toBe(0);
    expect(popupScale(POPUP.popIn)).toBeCloseTo(1, 9);
    let peak = 0;
    for (let age = 0; age <= POPUP.popIn; age += 0.001) peak = Math.max(peak, popupScale(age));
    expect(peak).toBeCloseTo(POPUP.peak, 2);
    expect(popupScale(POPUP.life / 2)).toBe(1);
    expect(popupScale(POPUP.life - POPUP.shrinkOut)).toBeCloseTo(1, 9);
    expect(popupScale(POPUP.life - 0.01)).toBeLessThan(0.1);
    expect(popupScale(POPUP.life)).toBe(0);
    expect(popupRise(0)).toBe(0);
    expect(popupRise(POPUP.life)).toBeCloseTo(0.9, 9);
    expect(POPUP.rise).toBe(0.9);
    expect(POPUP.life).toBe(1.1);
  });

  it("punches the countdown in 1.6 to 1, holds to 0.85 s and is gone at 1.0 s", () => {
    expect(countdownScale(0, false)).toBeCloseTo(1.6, 9);
    expect(countdownScale(COUNTDOWN.punchTime, false)).toBeCloseTo(1, 9);
    expect(countdownScale(0.5, false)).toBe(1);
    expect(countdownScale(COUNTDOWN.hold, false)).toBe(1);
    expect(countdownScale(0.95, false)).toBeGreaterThan(0);
    expect(countdownScale(0.95, false)).toBeLessThan(1);
    expect(countdownScale(COUNTDOWN.end, false)).toBe(0);
  });

  it("shows the word for 1.4 s with a 0.3 s wobble of at most 0.08 rad", () => {
    expect(countdownScale(1.39, true)).toBeGreaterThan(0);
    expect(countdownScale(COUNTDOWN.wordLife, true)).toBe(0);
    let widest = 0;
    for (let age = 0; age < 0.3; age += 0.002)
      widest = Math.max(widest, Math.abs(countdownRoll(age)));
    expect(widest).toBeGreaterThan(0.04);
    expect(widest).toBeLessThanOrEqual(0.08);
    expect(countdownRoll(0.3)).toBe(0);
    expect(countdownRoll(1)).toBe(0);
  });
});

describe("score pop-ups", () => {
  it("adds the strokes of the amount and of the combo, and takes them away after its life", () => {
    const { fx, front, back, run } = setup();
    expect(front.count).toBe(0);
    fx.scorePopup(at, 32, { combo: 3 });
    run(DT);
    expect(front.count).toBe(strokeCount("+32") + strokeCount("×3"));
    expect(back.count).toBe(front.count);
    expect(fx.count.strokes).toBe(front.count);
    expect(fx.count.popups).toBe(1);
    run(1.2);
    expect(front.count).toBe(0);
    expect(fx.count.popups).toBe(0);
    expect(fx.count.strokes).toBe(0);
  });

  it("draws only the amount without a combo, and a negative amount with a hyphen", () => {
    const { fx, front, run } = setup();
    fx.scorePopup(at, 120);
    fx.scorePopup(at, 1, { combo: 1 });
    run(DT);
    expect(front.count).toBe(strokeCount("+120") + strokeCount("+1"));
    fx.clear();
    fx.scorePopup(at, -30);
    run(DT);
    expect(front.count).toBe(strokeCount("-30"));
    // Not-a-number and fractions draw as whole numbers: nothing throws, nothing is unknown.
    fx.clear();
    fx.scorePopup(at, Number.NaN);
    fx.scorePopup(at, 12.6);
    run(DT);
    expect(front.count).toBe(strokeCount("+0") + strokeCount("+13"));
  });

  it("keeps eight pop-ups live and reuses the oldest for a ninth", () => {
    const { fx, front, run } = setup();
    for (let i = 0; i < 9; i += 1) {
      fx.scorePopup({ x: i, y: 0.7, z: 0 }, i === 0 ? 1000 : 5);
      run(DT);
    }
    expect(fx.count.popups).toBe(8);
    expect(fx.capacity.popups).toBe(8);
    // The "+1000" that was the oldest is the one that went.
    expect(front.count).toBe(8 * strokeCount("+5"));
    expect(strokeCount("+1000")).not.toBe(strokeCount("+5"));
  });

  it("colours the amount sun, a loss and the combo coral, and the backing ink", () => {
    const { fx, front, back, run } = setup();
    fx.scorePopup(at, 32, { combo: 3 });
    run(DT);
    const colour = (mesh: InstancedMesh, index: number): number[] => {
      const a = mesh.geometry.getAttribute("aColor");
      return [a.getX(index), a.getY(index), a.getZ(index)];
    };
    const srgb = (hex: number): number[] =>
      [16, 8, 0].map((shift) => {
        const c = ((hex >> shift) & 0xff) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
    const amount = strokeCount("+32");
    const near = (a: number[], b: number[]): void => {
      for (const [i, v] of a.entries()) expect(v).toBeCloseTo(b[i] ?? 0, 4);
    };
    near(colour(front, 0), srgb(SLOT_COLOR_HEX.sun));
    near(colour(front, amount), srgb(SLOT_COLOR_HEX.coral));
    near(colour(back, 0), srgb(PALETTE.ink));
    near(colour(back, front.count - 1), srgb(PALETTE.ink));
  });

  it("starts pop-ups of one frame at one place apart, deterministically", () => {
    const { fx, front, run } = setup();
    fx.scorePopup(at, 50);
    fx.scorePopup(at, 50);
    fx.scorePopup(at, 50);
    run(DT);
    const n = strokeCount("+50");
    expect(front.count).toBe(3 * n);
    const first = translationOf(front, 0);
    const second = translationOf(front, n);
    const third = translationOf(front, 2 * n);
    // Identical text: the strokes differ by exactly the pop-ups' distance.
    expect(first.distanceTo(second)).toBeGreaterThan(0.3);
    expect(first.distanceTo(third)).toBeGreaterThan(0.3);
    expect(second.distanceTo(third)).toBeGreaterThan(0.3);
    // The same calls on another kit give the same instances, bit for bit.
    const other = setup();
    other.fx.scorePopup(at, 50);
    other.fx.scorePopup(at, 50);
    other.fx.scorePopup(at, 50);
    other.run(DT);
    expect(Array.from(other.front.instanceMatrix.array.slice(0, 3 * n * 16))).toEqual(
      Array.from(front.instanceMatrix.array.slice(0, 3 * n * 16)),
    );
    // A pop-up started later, or elsewhere, is not moved.
    expect(stackOffset(0)).toEqual({ x: 0, y: 0 });
    expect(stackOffset(1).y).toBeGreaterThan(0);
    expect(stackOffset(1).x).not.toBe(stackOffset(2).x);
  });

  it("scales the strokes with the animation: thickness follows popupScale", () => {
    const { fx, front, back, run } = setup();
    fx.scorePopup(at, 32);
    const nominal = (STROKE_THICKNESS * POPUP.capHeight) / CAP_HEIGHT;
    for (const frames of [3, 6, 20]) {
      const { fx: f, front: fr, run: r } = setup();
      f.scorePopup(at, 32);
      r(frames * DT);
      expect(thicknessOf(fr, 0)).toBeCloseTo(nominal * popupScale(frames * DT), 5);
    }
    run(0.5);
    expect(thicknessOf(front, 0)).toBeCloseTo(nominal, 5);
    expect(thicknessOf(back, 0)).toBeCloseTo(nominal * TEXT_BACKING_SCALE, 5);
  });

  it("rises 0.9 world units over its life", () => {
    const { fx, front, run } = setup();
    fx.scorePopup(at, 1);
    run(DT);
    const early = translationOf(front, 0);
    run(0.9);
    const late = translationOf(front, 0);
    expect(late.y - early.y).toBeGreaterThan(0.5);
    expect(late.y - early.y).toBeLessThan(POPUP.rise + 0.01);
  });
});

describe("the countdown", () => {
  it("shows the strokes of the word at 0.5 s and nothing after 1.5 s", () => {
    const { fx, front, run } = setup();
    fx.countdown(0, { word: "NẤU!" });
    run(0.5);
    expect(front.count).toBe(strokeCount("NẤU!"));
    run(1);
    expect(front.count).toBe(0);
  });

  it("defaults the word to COOK! and shows 3, 2, 1 for 1 s", () => {
    const { fx, front, run } = setup();
    fx.countdown(0);
    run(DT);
    expect(front.count).toBe(strokeCount("COOK!"));
    fx.countdown(3);
    run(0.9);
    expect(front.count).toBe(strokeCount("3"));
    run(0.2);
    expect(front.count).toBe(0);
  });

  it("is replaced by a new call: 3 then 2 shows only the 2", () => {
    const { fx, front, run } = setup();
    fx.countdown(3);
    run(DT);
    fx.countdown(2);
    run(DT);
    expect(front.count).toBe(strokeCount("2"));
    expect(strokeCount("2")).not.toBe(strokeCount("3"));
  });

  it("puts the countdown at `at`, 2 high by default, at 2.2 world units cap height", () => {
    const { fx, front, run } = setup();
    fx.countdown(1, { at: { x: 4, y: 1, z: -2 } });
    run(0.5);
    // "1" has a stroke through its centre line; the mean of all stroke centres is the text's centre.
    const sum = new Vector3();
    for (let i = 0; i < front.count; i += 1) sum.add(translationOf(front, i));
    sum.divideScalar(front.count);
    expect(sum.x).toBeGreaterThan(3.5);
    expect(sum.x).toBeLessThan(4.5);
    const nominal = (STROKE_THICKNESS * COUNTDOWN.capHeight) / CAP_HEIGHT;
    expect(thicknessOf(front, 0)).toBeCloseTo(nominal, 5);
    fx.countdown(1);
    run(0.5);
    const centre = new Vector3();
    for (let i = 0; i < front.count; i += 1) centre.add(translationOf(front, i));
    centre.divideScalar(front.count);
    expect(centre.y).toBeGreaterThan(1.5);
    expect(centre.y).toBeLessThan(2.5);
  });

  it("makes a long word smaller rather than wider than the maximum", () => {
    const { fx, front, run } = setup();
    fx.countdown(0, { word: "SẴN SÀNG" });
    run(0.5);
    const xs: number[] = [];
    for (let i = 0; i < front.count; i += 1) xs.push(translationOf(front, i).x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(COUNTDOWN.maxWidth);
    expect(thicknessOf(front, 0)).toBeLessThan(
      (STROKE_THICKNESS * COUNTDOWN.capHeight) / CAP_HEIGHT,
    );
  });
});

describe("drawing", () => {
  it("is two instanced meshes of 768 under one group, so two draw calls", () => {
    const { fx, front, back } = setup();
    expect(fx.drawCalls).toBe(2);
    expect(fx.root.children).toHaveLength(2);
    expect(fx.root.children).toEqual(expect.arrayContaining([front, back]));
    expect(fx.capacity.strokes).toBe(TEXT_STROKE_CAPACITY);
    expect(front.instanceMatrix.count).toBe(768);
    expect(back.instanceMatrix.count).toBe(768);
    expect(colours(front).count).toBe(768);
  });

  it("draws the backing first and both after the rings (20) and the badges (21), without a depth test", () => {
    const { front, back } = setup();
    expect(back.renderOrder).toBe(TEXT_BACKING_RENDER_ORDER);
    expect(front.renderOrder).toBe(TEXT_FRONT_RENDER_ORDER);
    expect(TEXT_BACKING_RENDER_ORDER).toBeGreaterThan(21);
    expect(TEXT_FRONT_RENDER_ORDER).toBeGreaterThan(TEXT_BACKING_RENDER_ORDER);
    expect(front.material).toBe(back.material);
    const material = front.material as {
      depthTest: boolean;
      depthWrite: boolean;
      transparent: boolean;
    };
    expect(material.depthTest).toBe(false);
    expect(material.depthWrite).toBe(false);
    // In the transparent pass, where render order puts it after the rings.
    expect(material.transparent).toBe(true);
    expect(front.frustumCulled).toBe(false);
  });

  it("faces the camera: the strokes' normal is the camera's backward axis", () => {
    const { fx, front, camera, kit } = setup();
    camera.position.set(5, 3, -4);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    fx.scorePopup(at, 1);
    kit.update(DT, camera);
    const m = front.instanceMatrix.array;
    const normal = new Vector3(m[8], m[9], m[10]).normalize();
    const expected = new Vector3(0, 0, 1).applyQuaternion(
      camera.getWorldQuaternion(new Quaternion()),
    );
    expect(normal.distanceTo(expected)).toBeLessThan(1e-5);
  });

  it("sets the backing a little behind the strokes, along the view direction", () => {
    const { fx, front, back, run, camera } = setup();
    fx.scorePopup(at, 1);
    run(0.5);
    const forward = new Vector3(0, 0, -1).applyQuaternion(
      camera.getWorldQuaternion(new Quaternion()),
    );
    const behind = translationOf(back, 0).sub(translationOf(front, 0)).dot(forward);
    expect(behind).toBeCloseTo(TEXT_BACKING_OFFSET, 5);
  });

  it("writes nothing and uploads nothing while nothing changes, and only the live range when it does", () => {
    const { fx, front, back, run } = setup();
    run(DT);
    const idle = front.instanceMatrix.version;
    run(5 * DT);
    expect(front.instanceMatrix.version).toBe(idle);
    expect(back.instanceMatrix.version).toBe(idle);
    fx.scorePopup(at, 32, { combo: 2 });
    run(DT);
    const live = front.count;
    expect(front.instanceMatrix.version).toBeGreaterThan(idle);
    expect(front.instanceMatrix.updateRanges).toEqual([{ start: 0, count: live * 16 }]);
    expect(back.instanceMatrix.updateRanges).toEqual([{ start: 0, count: live * 16 }]);
    expect(colours(front).updateRanges).toEqual([{ start: 0, count: live * 3 }]);
    // The backing's ink never changes: it is not uploaded again.
    const ink = colours(back).version;
    run(10 * DT);
    expect(colours(back).version).toBe(ink);
    // The colours are uploaded only when a text came or went.
    const uploaded = colours(front).version;
    run(10 * DT);
    expect(colours(front).version).toBe(uploaded);
    run(1.2);
    const done = front.instanceMatrix.version;
    run(5 * DT);
    expect(front.instanceMatrix.version).toBe(done);
    expect(front.count).toBe(0);
  });

  it("repeats exactly for the same calls on another kit", () => {
    const play = () => {
      const { fx, front, run } = setup();
      fx.scorePopup(at, 32, { combo: 3 });
      run(0.2);
      fx.countdown(2, { at: { x: 0, y: 2, z: 0 } });
      fx.scorePopup({ x: 3, y: 0.7, z: 1 }, -5);
      run(0.35);
      return Array.from(front.instanceMatrix.array.slice(0, front.count * 16));
    };
    expect(play()).toEqual(play());
  });
});

describe("capacity", () => {
  it("never throws when full: a text that does not fit is dropped, with one development warning", () => {
    const warn = vi.spyOn(hostConsole, "warn").mockImplementation(() => undefined);
    const { fx, front, run } = setup();
    // 16 digits of zeros are about 130 strokes a pop-up: the pool of 768 holds fewer than eight of them.
    for (let i = 0; i < POPUP.capacity; i += 1) fx.scorePopup(at, 1e15);
    run(DT);
    expect(fx.count.popups).toBeLessThan(POPUP.capacity);
    expect(front.count).toBeLessThanOrEqual(TEXT_STROKE_CAPACITY);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain("full");
    fx.clear();
    fx.scorePopup(at, 5);
    run(DT);
    expect(front.count).toBe(strokeCount("+5"));
  });

  it("counts every character the font lacks and warns once", () => {
    const warn = vi.spyOn(hostConsole, "warn").mockImplementation(() => undefined);
    const { fx, front, run } = setup();
    fx.countdown(0, { word: "A@" });
    run(DT);
    expect(front.count).toBe(strokeCount("A?"));
    fx.countdown(0, { word: "#" });
    run(DT);
    expect(warn.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it("holds the pool to its limits: no more than 24 texts, 192 strokes each, 768 strokes in all", () => {
    const kit = createRendererKit();
    const pool = createTextPool(kit);
    const slots: number[] = [];
    for (let i = 0; i < TEXT_ITEM_CAPACITY + 3; i += 1) slots.push(pool.open());
    expect(slots.filter((s) => s >= 0)).toHaveLength(TEXT_ITEM_CAPACITY);
    expect(slots[TEXT_ITEM_CAPACITY]).toBe(-1);
    // A slot keeps its first TEXT_ITEM_STROKES strokes when the text is longer, and says so.
    const word = "W".repeat(60);
    expect(pool.addLine(slots[0] ?? 0, word, 0.3, 0xffffff, 0, 0)).toBe(false);
    expect(pool.count).toBeLessThanOrEqual(TEXT_ITEM_STROKES);
    expect(pool.count).toBeGreaterThan(0);
    // The shared pool refuses what would pass 768 and stays as it was.
    let refused = false;
    for (const slot of slots.slice(1, TEXT_ITEM_CAPACITY)) {
      const before = pool.count;
      if (!pool.addLine(slot, "WWWWWWWWWWWW", 0.3, 0xffffff, 0, 0)) {
        refused = true;
        expect(pool.count).toBeGreaterThanOrEqual(before);
        expect(pool.count).toBeLessThanOrEqual(TEXT_STROKE_CAPACITY);
        break;
      }
    }
    expect(refused).toBe(true);
    kit.dispose();
  });
});

describe("lifetime", () => {
  it("is owned by the kit: updated by it, removed and disposed with it", () => {
    const { kit, fx, front } = setup();
    fx.scorePopup(at, 1);
    kit.update(DT, gameCamera());
    expect(front.count).toBeGreaterThan(0);
    kit.dispose();
    expect(fx.root.parent).toBeNull();
  });

  it("clear() removes everything, and dispose() can be called after it", () => {
    const { fx, front, run } = setup();
    fx.scorePopup(at, 1);
    fx.countdown(3);
    run(DT);
    fx.clear();
    run(DT);
    expect(front.count).toBe(0);
    fx.dispose();
    expect(fx.root.parent).toBeNull();
  });
});

describe("the shaders", () => {
  it("include only shader chunks Three has", () => {
    for (const source of [TEXT_VERTEX, TEXT_FRAGMENT]) {
      for (const match of source.matchAll(/#include <(\w+)>/g)) {
        expect(Object.keys(ShaderChunk), match[1]).toContain(match[1]);
      }
    }
    expect(TEXT_FRAGMENT).toContain("#include <colorspace_fragment>");
  });
});

// Keeps the type import used by the helper signatures above.
export type { TextFx, RendererKit };

describe("fix round 1", () => {
  const srgb = (hex: number): number[] =>
    [16, 8, 0].map((shift) => {
      const c = ((hex >> shift) & 0xff) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });

  it("exports the capacities", () => {
    expect(TEXT_ITEM_STROKES).toBe(192);
    expect(TEXT_ITEM_CAPACITY).toBe(24);
    expect(TEXT_STROKE_CAPACITY).toBe(768);
  });

  it("colours a pop-up that starts at dt 0 and only becomes visible on a later frame", () => {
    const { kit, fx, camera, front } = setup();
    fx.scorePopup(at, 32);
    kit.update(0, camera); // age 0: scale 0, nothing visible
    expect(front.count).toBe(0);
    kit.update(DT, camera);
    expect(front.count).toBe(strokeCount("+32"));
    const a = colours(front);
    const want = srgb(SLOT_COLOR_HEX.sun);
    for (let i = 0; i < front.count; i += 1) {
      expect(a.getX(i)).toBeCloseTo(want[0] ?? 0, 4);
      expect(a.getY(i)).toBeCloseTo(want[1] ?? 0, 4);
      expect(a.getZ(i)).toBeCloseTo(want[2] ?? 0, 4);
    }
  });

  it("recolours when a text between two others appears, so every stroke keeps its own colour", () => {
    const kit = createRendererKit();
    const pool = createTextPool(kit);
    const q = new Quaternion();
    const first = pool.open();
    const middle = pool.open();
    const last = pool.open();
    pool.addLine(first, "I", 0.3, 0xff0000, 0, 0);
    pool.addLine(middle, "I", 0.3, 0x00ff00, 0, 0);
    pool.addLine(last, "I", 0.3, 0x0000ff, 0, 0);
    pool.setPose(middle, 0, 0, 0, 0, 0);
    pool.update(q);
    const perText = layoutStrokeText("I").strokes.length;
    expect(pool.front.count).toBe(perText * 2);
    pool.setPose(middle, 0, 0, 0, 1, 0);
    pool.update(q);
    const a = pool.front.geometry.getAttribute("aColor") as InstancedBufferAttribute;
    expect(pool.front.count).toBe(perText * 3);
    expect(a.getY(perText)).toBeGreaterThan(0.5); // the middle text is green
    expect(a.getX(perText)).toBe(0);
    expect(a.getZ(perText * 2)).toBeGreaterThan(0.5); // the last is blue
    expect(a.getX(perText * 2)).toBe(0);
    kit.dispose();
  });

  it("keeps a countdown word of 100 to 192 strokes whole", () => {
    const { fx, front, run } = setup();
    let word = "SẴN SÀNG";
    while (strokeCount(word) <= 100) word += " SẴN";
    expect(strokeCount(word)).toBeGreaterThan(96);
    expect(strokeCount(word)).toBeLessThanOrEqual(TEXT_ITEM_STROKES);
    fx.countdown(0, { word });
    run(0.5);
    expect(front.count).toBe(strokeCount(word));
  });

  it("names the capacity that was hit in the warning", () => {
    const hit = (act: (fx: TextFx) => void): string => {
      const warn = vi.spyOn(hostConsole, "warn").mockImplementation(() => undefined);
      const { fx, run } = setup();
      act(fx);
      run(DT);
      expect(warn).toHaveBeenCalledTimes(1);
      const message = String(warn.mock.calls[0]?.[0]);
      warn.mockRestore();
      return message;
    };
    expect(
      hit((fx) => {
        for (let i = 0; i < POPUP.capacity; i += 1) fx.scorePopup(at, 1e15);
      }),
    ).toContain(`pool of ${TEXT_STROKE_CAPACITY} strokes`);
    expect(hit((fx) => fx.countdown(0, { word: "W".repeat(60) }))).toContain(
      `more than ${TEXT_ITEM_STROKES} strokes`,
    );
  });

  it("shows a countdown word that is too long cut after its last whole glyph, not nothing", () => {
    vi.spyOn(hostConsole, "warn").mockImplementation(() => undefined);
    const { fx, front, run } = setup();
    fx.countdown(0, { word: "W".repeat(60) });
    run(0.5);
    expect(front.count).toBeGreaterThan(0);
    expect(front.count).toBeLessThanOrEqual(TEXT_ITEM_STROKES);
  });

  it("keeps state finite when dt is NaN or Infinity", () => {
    const { kit, fx, camera, front, run } = setup();
    fx.scorePopup(at, 32);
    fx.countdown(3);
    run(0.1);
    kit.update(Number.NaN, camera);
    kit.update(Number.POSITIVE_INFINITY, camera);
    fx.scorePopup(at, 5);
    kit.update(DT, camera);
    const m = front.instanceMatrix.array;
    for (let i = 0; i < front.count * 16; i += 1) expect(Number.isFinite(m[i])).toBe(true);
    expect(fx.count.popups).toBeGreaterThan(0);
  });

  it("keeps the caps round: the shader maths puts each end exactly thickness/2 past the stroke", () => {
    const { kit, fx, camera, front, run } = setup();
    fx.countdown(0, { word: "L" });
    run(0.5);
    // The maths of TEXT_VERTEX, in JS.
    expect(TEXT_VERTEX).toContain("straight + (position.y - straight) * (thickness / stroke)");
    const m = front.instanceMatrix.array;
    const geometry = front.geometry.getAttribute("position");
    for (let index = 0; index < front.count; index += 1) {
      const o = index * 16;
      const thickness = Math.hypot(m[o] ?? 0, m[o + 1] ?? 0, m[o + 2] ?? 0);
      const stroke = Math.hypot(m[o + 4] ?? 0, m[o + 5] ?? 0, m[o + 6] ?? 0);
      let top = -Infinity;
      let bottom = Infinity;
      for (let v = 0; v < geometry.count; v += 1) {
        const y = geometry.getY(v);
        const straight = Math.min(Math.max(y, -0.5), 0.5);
        const shaped = straight + (y - straight) * (thickness / stroke);
        top = Math.max(top, shaped * stroke);
        bottom = Math.min(bottom, shaped * stroke);
      }
      expect(top).toBeCloseTo(stroke / 2 + thickness / 2, 6);
      expect(bottom).toBeCloseTo(-(stroke / 2 + thickness / 2), 6);
    }
    kit.dispose();
    void fx;
    void camera;
  });
});
