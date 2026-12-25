import { getLevel, TUNING } from "@kc/game-content";
import { isWalkableTile, loadLevel } from "@kc/game-core";
import { DIMENSIONS, fitGameCamera } from "@kc/game-renderer";
import { OrthographicCamera, Vector3 } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PLAYER_FLAG } from "../../net/protocol";
import { AnchorRegistry, type PointerSide } from "../../scene/anchors";
import { createBlockoutLookup } from "../../scene/blockoutLookup";
import { hudFitOptions, levelBox } from "../../scene/cameraFit";
import { MATCH_CHEF_SCALE } from "../../scene/chefObject";
import { hudLayoutFor } from "../../ui/hudLayout";
import {
  CHEF_MID,
  HELD_RING_GROUP,
  NAME_LIFT,
  NAME_TAG_GROUP,
  NAME_TAG_PLACE,
  THROW_TAG_PLACE,
  listObstacles,
} from "./WorldLabels";

// The throw label over a teammate, for every straight throw from one open tile to another: next to a
// wall, under the HUD's band and between stations, with food in the thrower's hands and on two stations
// in five. It hangs on the catcher, its pointer on the name tag or the chef, and never on the thrower.

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined }));
});

interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
/** How far apart two boxes are; 0 when they touch. */
const gap = (a: Rect, b: Rect) =>
  Math.max(a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom, 0);
const overlap = (a: Rect, b: Rect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

function label(w: number, h: number): HTMLElement {
  const el = document.createElement("div");
  const box = document.createElement("span");
  Object.defineProperty(box, "offsetWidth", { value: w });
  Object.defineProperty(box, "offsetHeight", { value: h });
  el.append(box);
  return el;
}

function boxOf(el: HTMLElement, w: number, h: number): Rect {
  const at = /^translate3d\((-?[\d.]+)px, (-?[\d.]+)px, 0px\)$/.exec(el.style.transform);
  const [x, y] = [Number(at?.[1] ?? NaN), Number(at?.[2] ?? NaN)];
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("the label was never placed");
  return { left: x - w / 2, right: x + w / 2, top: y - h, bottom: y };
}

const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

describe.each(["starter-kitchen", "night-market", "floating-restaurant", "wide-water"])(
  "the throw label on %s",
  (id) => {
    const level = loadLevel(getLevel(id), 4);
    const lookup = createBlockoutLookup(level);

    // The short name tag of a teammate and the label "Q Throw", as a browser measures them.
    it.each([
      [640, 360, 60, 17, 64, 17],
      [800, 450, 62, 17, 66, 18],
      [1280, 720, 93, 22, 88, 28],
      [1920, 1080, 140, 33, 131, 42],
      [2560, 1440, 186, 44, 175, 56],
    ])("%ix%i: hangs on the catcher", (width, height, tagW, tagH, cueW, cueH) => {
      const size = { width, height };
      const camera = new OrthographicCamera();
      fitGameCamera(camera, levelBox(level), size, hudFitOptions(size));
      const layout = hudLayoutFor(size);
      const unit = 16 * layout.scale;
      const pointer = 0.25 * unit + 1;
      const v = new Vector3();
      const project = (x: number, y: number, z: number) => {
        v.set(x, y, z).project(camera);
        return { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height };
      };
      const tile = project(1, 0, 0).x - project(0, 0, 0).x;
      /** A chef as drawn (listObstacles). */
      const body = (x: number, y: number): Rect => {
        const c = project(x, 0.6 * MATCH_CHEF_SCALE, y);
        const [w, h] = [0.75 * MATCH_CHEF_SCALE * tile, 1.1 * MATCH_CHEF_SCALE * tile];
        return { left: c.x - w / 2, right: c.x + w / 2, top: c.y - h / 2, bottom: c.y + h / 2 };
      };
      const view = {
        stations: new Map(level.stations.map((s) => [s.id, { ...s, plates: 2, bowls: 2 }])),
        onStation: (station: number) => (station % 5 < 2 ? {} : null),
        heldBy: (slot: number) => (slot === 0 ? {} : null),
      } as unknown as Parameters<typeof listObstacles>[0];

      const problems: string[] = [];
      let throws = 0;
      let onTag = 0;
      let meansOther = 0;
      const takers = level.stations.filter((s) => ["board", "grill", "stove"].includes(s.type));
      const run = (from: readonly [number, number], to: readonly [number, number]) => {
        const flags = PLAYER_FLAG.connected;
        const facing = Math.atan2(to[1] - from[1], to[0] - from[0]);
        const me = { slot: 0, x: from[0] + 0.5, y: from[1] + 0.5, facing, flags };
        const mate = { slot: 1, x: to[0] + 0.5, y: to[1] + 0.5, facing: 0, flags };
        const reg = new AnchorRegistry();
        reg.setObstacles((add) => listObstacles(view, [me, mate], add, lookup));
        const tag = label(tagW, tagH);
        reg.register("name-1", tag, (out) => (out.set(mate.x, NAME_LIFT, mate.y), true), {
          group: NAME_TAG_GROUP,
          order: 1,
          place: NAME_TAG_PLACE,
        });
        const cue = label(cueW, cueH);
        let point = 0;
        let side: PointerSide | null = null;
        reg.register("throw-cue", cue, (out) => (out.set(mate.x, 2.1, mate.y), true), {
          group: HELD_RING_GROUP,
          place: {
            ...THROW_TAG_PLACE,
            on: 1,
            avoid: (out) => (out.set(me.x, CHEF_MID, me.y), true),
            onPlaced: (dx, to) => ([point, side] = [dx, to]),
          },
        });
        reg.project(camera, size);
        // A catcher whose head is behind the HUD has no labels.
        if (cue.style.visibility !== "visible") return;
        throws += 1;
        const where = `from ${from.join()} to ${to.join()}`;
        const tagBox = boxOf(tag, tagW, tagH);
        const cueBox = boxOf(cue, cueW, cueH);
        const catcher = body(mate.x, mate.y);
        const tip: Rect = { left: 0, right: 0, top: 0, bottom: 0 };
        tip.left = tip.right = (cueBox.left + cueBox.right) / 2 + point;
        tip.top = tip.bottom = side === "below" ? cueBox.bottom + pointer : cueBox.top - pointer;
        if (gap(tip, tagBox) <= 3) onTag += 1;
        else if (gap(tip, catcher) > 3) problems.push(`${where}: points at neither tag nor chef`);
        if (Math.abs(point) > cueW / 2 - 0.75 * unit)
          problems.push(`${where}: the pointer is off the label`);
        // At most over the counter behind the chef: what is on that one may be hidden else.
        if (gap(tagBox, catcher) > 0.9 * tile) problems.push(`${where}: the tag left its chef`);
        for (const s of takers) {
          const c = project(s.x + 0.5, DIMENSIONS.counterTop, s.y + 0.5);
          const [w, h] = [0.8 * tile, 0.7 * tile];
          const top = {
            left: c.x - w / 2,
            right: c.x + w / 2,
            top: c.y - h / 2,
            bottom: c.y + h / 2,
          };
          if (overlap(cueBox, top)) {
            meansOther += 1;
            break;
          }
        }
        if (overlap(cueBox, tagBox)) problems.push(`${where}: on the tag's words`);
        const thrower = body(me.x, me.y);
        if (overlap(cueBox, thrower) || overlap(tip, thrower))
          problems.push(`${where}: on the chef who throws`);
        if (
          cueBox.left < 0 ||
          cueBox.right > width ||
          cueBox.top < layout.band ||
          cueBox.bottom > height - layout.bottom
        )
          problems.push(`${where}: out of the window`);
      };
      for (let y = 0; y < level.height; y += 1)
        for (let x = 0; x < level.width; x += 1) {
          if (!isWalkableTile(level, x, y)) continue;
          for (const [dx, dy] of DIRS)
            for (let d = 1; d <= TUNING.throwRange; d += 1)
              if (isWalkableTile(level, x + dx * d, y + dy * d))
                run([x, y], [x + dx * d, y + dy * d]);
        }
      expect(problems).toEqual([]);
      expect(throws).toBeGreaterThan(200);
      // Boards, grills and stoves take a throw too. In the smallest window the label is three tiles wide
      // and cannot always miss them; its pointer is on the catcher all the same.
      expect(meansOther / throws).toBeLessThan(width < 800 ? 0.3 : 0.2);
      // The rest hangs at the feet: over the tag it would hide the thrower, or food.
      expect(onTag / throws).toBeGreaterThan(0.75);
    });
  },
);
