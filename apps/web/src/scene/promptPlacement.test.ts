import { describe, expect, it } from "vitest";
import {
  placeAtStation,
  placeCentred,
  placeCount,
  placeOnTag,
  placePrompt,
  placeTag,
  TAG_GAP,
  TAG_MARGIN,
  type OnTag,
  type PlaceInput,
  type ScreenRect,
} from "./promptPlacement";

const base: PlaceInput = {
  x: 400,
  y: 300,
  w: 120,
  h: 28,
  clearance: 30,
  avoid: [],
  top: 150,
  bottom: 700,
  width: 800,
};

describe("placePrompt", () => {
  it("sits above the target, clear of its ring (the ring's radius plus a gap)", () => {
    expect(placePrompt(base)).toEqual({ x: 400, y: 270 });
  });

  it("goes below the target when the chef stands where the prompt would be", () => {
    const chef = { left: 370, right: 430, top: 200, bottom: 290, soft: true };
    expect(placePrompt({ ...base, avoid: [chef] })).toEqual({ x: 400, y: 358 });
  });

  it("goes below when above would enter the HUD band", () => {
    expect(placePrompt({ ...base, y: 170 }).y).toBe(170 + 30 + 28);
  });

  it("stays above when below would leave the canvas", () => {
    expect(placePrompt({ ...base, y: 690 }).y).toBe(660);
  });

  it("prefers a spot that fits over one that avoids the chef when only one fits", () => {
    const chef = { left: 370, right: 430, top: 200, bottom: 290, soft: true };
    // below does not fit (bottom 700), above overlaps the chef: above still wins over leaving the canvas
    expect(placePrompt({ ...base, y: 690, avoid: [{ ...chef, top: 600, bottom: 680 }] }).y).toBe(
      660,
    );
  });

  it("keeps the whole prompt inside the window sideways", () => {
    expect(placePrompt({ ...base, x: 10 }).x).toBe(64);
    expect(placePrompt({ ...base, x: 795 }).x).toBe(736);
  });

  it("goes below when a second rectangle (another chef's name tag) is in the way above", () => {
    const tag = { left: 340, right: 460, top: 244, bottom: 272 };
    expect(placePrompt({ ...base, avoid: [tag] })).toEqual({ x: 400, y: 358 });
  });

  it("never goes under a name tag to spare the chef: with the tag above and the chef below, it lifts over the tag", () => {
    // Starter Kitchen stove, chef at its left: the tag reaches over the stove, the chef stands beside.
    const tag = { left: 300, right: 460, top: 250, bottom: 270 };
    const chef = { left: 330, right: 386, top: 270, bottom: 370, soft: true };
    expect(placePrompt({ ...base, avoid: [chef, tag] })).toEqual({ x: 400, y: 250 - TAG_GAP });
  });

  it("covers the chef rather than a name tag when there is nothing else", () => {
    const tag = { left: 0, right: 800, top: 200, bottom: 270 };
    const chef = { left: 370, right: 430, top: 300, bottom: 400, soft: true };
    // over the tag is out of the band (top 180), and the tag fills the row
    expect(placePrompt({ ...base, top: 180, avoid: [chef, tag] }).y).toBe(358);
  });

  it("with tags above and below, takes the nearest place clear of both; a tie goes up", () => {
    const above = { left: 340, right: 460, top: 244, bottom: 272 };
    const below = { left: 340, right: 460, top: 328, bottom: 356 };
    expect(placePrompt({ ...base, avoid: [above, below] })).toEqual({ x: 400, y: 240 });
    const nearer = { ...below, top: 310, bottom: 332 };
    expect(placePrompt({ ...base, avoid: [above, nearer] })).toEqual({ x: 400, y: 332 + 4 + 28 });
  });

  it("goes beside the tag where the band leaves no room over it", () => {
    const tag = { left: 330, right: 410, top: 155, bottom: 272 };
    const chef = { left: 370, right: 430, top: 300, bottom: 420, soft: true };
    const placed = placePrompt({ ...base, avoid: [chef, tag] });
    expect(placed).toEqual({ x: 410 + TAG_GAP + 60, y: 270 });
  });

  it("writes into the object it is given (no allocation per frame)", () => {
    const out = { x: 0, y: 0 };
    expect(placePrompt(base, out)).toBe(out);
    expect(out).toEqual({ x: 400, y: 270 });
  });
});

describe("placePrompt and food", () => {
  it("leaves food in sight rather than the chef, but never goes under a name tag for it", () => {
    const above = { left: 330, right: 470, top: 330, bottom: 372, food: 6 };
    const below = { left: 360, right: 440, top: 428, bottom: 520, soft: true };
    const spot = placePrompt({ ...base, avoid: [above, below] });
    expect(spot.y - 28 >= above.bottom || spot.y <= above.top).toBe(true);
    const tag = { left: 330, right: 470, top: 280, bottom: 330 };
    const other = placePrompt({ ...base, avoid: [above, tag, { ...below, soft: false }] });
    expect(other.y - 28 >= tag.bottom || other.y <= tag.top).toBe(true);
  });
});

describe("placeTag", () => {
  const p: PlaceInput = {
    x: 400,
    y: 300,
    w: 100,
    h: 20,
    clearance: 0,
    top: 100,
    bottom: 700,
    width: 1280,
    avoid: [],
  };
  const TILE = 60;
  const spot = { x: 0, y: 0 };
  const food = { left: 370, right: 430, top: 270, bottom: 310, food: 6 };

  it("sits over the chef when nothing is there", () => {
    expect(placeTag(p, TILE, -1, TAG_MARGIN.standing, spot)).toBe(0);
    expect(spot).toEqual({ x: 400, y: 300 });
  });

  it("goes where it covers no food", () => {
    placeTag({ ...p, avoid: [food] }, TILE, -1, TAG_MARGIN.standing, spot);
    expect(spot.y - 20 >= food.bottom || spot.y <= food.top).toBe(true);
  });

  it("keeps the place it has while another is no better, and leaves it for food", () => {
    expect(placeTag(p, TILE, 1, TAG_MARGIN.standing, spot)).toBe(1);
    const under = { left: 370, right: 430, top: 400, bottom: 430, food: 6 };
    expect(placeTag({ ...p, avoid: [under] }, TILE, 1, TAG_MARGIN.standing, spot)).not.toBe(1);
  });

  it("leaves its place for the edge of food only when that is in a hand", () => {
    const edge = { left: 445, right: 505, top: 270, bottom: 310, food: 6 };
    const stays = (r: ScreenRect, margin: number) =>
      placeTag({ ...p, avoid: [r] }, TILE, 0, margin, spot) === 0;
    expect(stays(edge, TAG_MARGIN.standing)).toBe(true);
    expect(stays(food, TAG_MARGIN.standing)).toBe(false);
    expect(stays(food, Infinity)).toBe(true);
    expect(stays({ ...edge, food: 20, held: true }, Infinity)).toBe(false);
  });

  it("covers food rather than another tag", () => {
    const wall = { left: 0, right: 1280, top: 100, bottom: 700 };
    const only = { left: 0, right: 1280, top: 310, bottom: 700 };
    placeTag({ ...p, avoid: [food, only] }, TILE, -1, TAG_MARGIN.standing, spot);
    expect(spot.y).toBeLessThanOrEqual(310);
    expect(placeTag({ ...p, avoid: [wall] }, TILE, -1, TAG_MARGIN.standing, spot)).toBe(0);
  });
});

describe("placeCentred", () => {
  const ring: PlaceInput = { ...base, w: 32, h: 32, clearance: 0 };

  it("sits right on its point when no tag is in the way", () => {
    expect(placeCentred(ring)).toEqual({ x: 400, y: 300 });
  });

  it("moves the shorter way out from behind a name tag", () => {
    // as measured with a vessel held facing up: the ring's box was inside the holder's own tag
    const tag = { left: 320, right: 480, top: 283, bottom: 303 };
    expect(placeCentred({ ...ring, avoid: [tag] })).toEqual({ x: 400, y: 303 + TAG_GAP + 16 });
    const lower = { ...tag, top: 295, bottom: 315 };
    expect(placeCentred({ ...ring, avoid: [lower] })).toEqual({ x: 400, y: 295 - TAG_GAP - 16 });
  });

  it("clears a second chef's tag as well", () => {
    const own = { left: 320, right: 480, top: 283, bottom: 303 };
    const other = { left: 380, right: 540, top: 305, bottom: 325 };
    const at = placeCentred({ ...ring, avoid: [own, other] });
    for (const t of [own, other]) {
      const apart =
        at.x + 16 <= t.left || at.x - 16 >= t.right || at.y + 16 <= t.top || at.y - 16 >= t.bottom;
      expect(apart).toBe(true);
    }
  });
});

describe("placeAtStation", () => {
  const hold = { slide: 50, lift: 30, beside: 30 };
  const food = (left: number, right: number, top: number, bottom: number): ScreenRect => ({
    left,
    right,
    top,
    bottom,
    food: 6,
  });
  const put = (avoid: ScreenRect[], more: Partial<PlaceInput> = {}) =>
    placeAtStation({ ...base, avoid, ...more }, hold);

  it("is over the station, or under it where the chef stands", () => {
    expect(put([])).toEqual({ x: 400, y: 270 });
    expect(put([{ left: 370, right: 430, top: 200, bottom: 290, soft: true }])).toEqual({
      x: 400,
      y: 358,
    });
  });

  it("goes higher only over what is piled on the station itself", () => {
    const pile = food(380, 420, 255, 320);
    expect(put([pile, food(380, 420, 330, 380)])).toEqual({ x: 400, y: 255 - TAG_GAP });
    // What is on the station behind does not lift it: it goes under its own.
    expect(put([food(380, 420, 230, 265)])).toEqual({ x: 400, y: 358 });
  });

  it("goes beside the station where food is over and under it, on the side that is free", () => {
    const both = [food(300, 500, 230, 268), food(300, 500, 332, 380)];
    expect(put([...both, food(430, 470, 280, 320)])).toEqual({ x: 400 - 30 - 60, y: 314 });
  });

  it("slides aside only as far as its pointer reaches the station", () => {
    // A name tag over and one under, both to the left: a little to the right is free of them.
    const [over, under] = [240, 330].map((top) => ({
      left: 300,
      right: 380,
      top,
      bottom: top + 25,
    }));
    expect(put([over!, under!])).toEqual({ x: 380 + TAG_GAP + 60, y: 270 });
    // Tags all along both ways: it stays, and they have to go.
    const row = [240, 285, 330].map((top) => ({ left: 0, right: 800, top, bottom: top + 25 }));
    expect(Math.abs(put(row).x - 400)).toBeLessThanOrEqual(90);
  });

  it("covers what lies on two stations rather than what is in a hand", () => {
    const held = { ...food(380, 420, 332, 380), held: true };
    const row = food(0, 800, 230, 268);
    const beside = food(0, 800, 290, 312);
    expect(put([held, row, beside])).toEqual({ x: 400, y: 270 });
  });
});

describe("placeOnTag", () => {
  const tag: ScreenRect = { left: 350, right: 450, top: 240, bottom: 262 };
  const input = { ...base, w: 80, h: 24, y: 270, clearance: 6 };
  const own = { left: 370, right: 430, top: 265, bottom: 360, soft: true };
  const put = (
    on: ScreenRect | null,
    avoid: ScreenRect[],
    more: Partial<PlaceInput> = {},
    now = -1,
  ) => {
    const out: OnTag = { x: 0, y: 0, spot: -1, aim: 0 };
    placeOnTag({ ...input, avoid, ...more }, on, 360, 30, now, out);
    return out;
  };

  it("stands on the tag, its pointer on the middle", () => {
    expect(put(tag, [])).toEqual({ x: 400, y: 234, spot: 0, aim: 400 });
  });

  it("stands on the near end of a tag beside the catcher", () => {
    const aside = { left: 430, right: 530, top: 290, bottom: 312 };
    expect(put(aside, [])).toMatchObject({ x: 470, y: 284, aim: 470 });
  });

  it("slides aside to leave the thrower in sight, or goes to the catcher's feet", () => {
    const thrower = (left: number) => ({
      left,
      right: left + 60,
      top: 150,
      bottom: 236,
      soft: true,
    });
    expect(put(tag, [thrower(310)])).toMatchObject({ x: 370 + 1 + 40, y: 234, spot: 0 });
    expect(put(tag, [own, thrower(370)])).toEqual({ x: 400, y: 390, spot: 3, aim: 400 });
  });

  it("goes under the tag or the feet where the HUD leaves no room over it", () => {
    expect(put(tag, [own], { top: 230 }).spot).toBe(3);
    expect(put({ ...tag, top: 362, bottom: 384 }, [own], { top: 365 })).toMatchObject({
      y: 414,
      spot: 1,
    });
  });

  it("keeps its side when food comes in the way for a moment", () => {
    const food = { left: 380, right: 420, top: 215, bottom: 230, food: 6 };
    const wide = { ...food, left: 340, right: 460 };
    expect(put(tag, [own, wide]).spot).toBe(3);
    expect(put(tag, [own, wide], {}, 0).spot).toBe(0);
  });

  it("is over the head when no tag is there", () => {
    expect(put(null, [])).toMatchObject({ x: 400, y: 264, spot: 2 });
  });
});

describe("placeCount", () => {
  const spots = [
    { at: "left", cost: 0 },
    { at: "over", cost: 0.2 },
    { at: "front", cost: 0.5 },
  ] as const;
  const station = { cx: 400, cy: 300, beside: 25, front: 22, row: 0, column: 0 };
  const input = { ...base, x: 405, y: 280, w: 20, h: 16 };
  const put = (avoid: ScreenRect[], of = station) => {
    const out = { x: 0, y: 0 };
    return { spot: placeCount({ ...input, avoid }, spots, of, out), ...out };
  };
  const prompt = (left: number, right: number, top: number, bottom: number) => ({
    left,
    right,
    top,
    bottom,
  });

  it("is on the first side of its list, two of them one over the other", () => {
    expect(put([])).toEqual({ spot: 0, x: 365, y: 308 });
    expect(put([], { ...station, row: 0.5 }).y - put([], { ...station, row: -0.5 }).y).toBe(17);
  });

  it("leaves a neighbour's picture in sight", () => {
    expect(put([{ ...prompt(350, 372, 290, 320), food: 3 }])).toEqual({ spot: 1, x: 405, y: 280 });
  });

  it("goes higher or lower on its side past a prompt that hangs there, the upper of two up", () => {
    const wall = [
      { at: "left", cost: 0 },
      { at: "left", past: -1, cost: 0.2 },
      { at: "left", past: 1, cost: 0.2 },
    ] as const;
    const at = (row: number) => {
      const out = { x: 0, y: 0 };
      const avoid = [prompt(270, 373, 291, 309)];
      placeCount({ ...input, avoid }, wall, { ...station, row }, out);
      return out;
    };
    expect(at(-0.5)).toEqual({ x: 365, y: 283 });
    expect(at(0.5)).toEqual({ x: 365, y: 333 });
  });

  it("gives way to the prompt, and is gone when no side is left", () => {
    expect(put([prompt(340, 380, 290, 320)]).spot).toBe(1);
    expect(put([prompt(300, 500, 250, 320)]).spot).toBe(2);
    expect(put([prompt(300, 500, 250, 360)]).spot).toBe(-1);
    // A picture is not hidden for it either.
    const picture = { ...prompt(380, 420, 315, 345), food: 3 };
    expect(put([prompt(300, 500, 250, 320), picture]).spot).toBe(-1);
  });
});
