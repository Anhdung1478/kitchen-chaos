import { describe, expect, it } from "vitest";
import {
  placeCentred,
  placePrompt,
  placeTag,
  TAG_GAP,
  TAG_MARGIN,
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
