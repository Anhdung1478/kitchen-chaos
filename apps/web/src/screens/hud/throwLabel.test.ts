import { getLevel, listLevels, TUNING } from "@kc/game-content";
import { isWalkableTile, loadLevel } from "@kc/game-core";
import {
  buildLevel,
  createRendererKit,
  DIMENSIONS,
  fitGameCamera,
  setStackCounts,
} from "@kc/game-renderer";
import { OrthographicCamera, Vector3 } from "three";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAYER_FLAG } from "../../net/protocol";
import { AnchorRegistry, type PointerSide } from "../../scene/anchors";
import { createBlockoutLookup } from "../../scene/blockoutLookup";
import { hudFitOptions, levelBox } from "../../scene/cameraFit";
import { MATCH_CHEF_SCALE } from "../../scene/chefObject";
import { levelLayoutFrom } from "../../scene/levelLayout";
import { levelViewLookup, registerSceneLookup } from "../../scene/sceneLookup";
import { hudLayoutFor } from "../../ui/hudLayout";
import {
  CHEF_MID,
  COUNT_GROUP,
  COUNT_LIFT,
  HELD_RING_GROUP,
  NAME_LIFT,
  NAME_TAG_GROUP,
  NAME_TAG_PLACE,
  PROMPT_PLACE,
  THROW_TAG_PLACE,
  countPlace,
  countPoint,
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

/** A sliver: the most that the throw label may hide of a count, by its area. */
const SLIVER = 0.1;
const kit = createRendererKit();
afterAll(() => kit.dispose());

// The counts of the clean dishes give way to it, over a teammate and over a station: every straight throw
// to a chef within two tiles of a stack or a dish rack, on the drawn kitchen of every stage.
describe.each([
  [640, 360, 60, 17, 64, 17],
  [1280, 720, 93, 22, 88, 28],
  [2560, 1440, 186, 44, 175, 56],
])("the throw label and the counts at %ix%i", (width, height, tagW, tagH, cueW, cueH) => {
  const size = { width, height };
  const unit = 16 * hudLayoutFor(size).scale;

  it.each(listLevels().map((l) => l.id))("lie apart on %s", (id) => {
    const level = loadLevel(getLevel(id), 4);
    const drawn = buildLevel(kit, levelLayoutFrom(level));
    const lookup = levelViewLookup(drawn, () => null);
    const off = registerSceneLookup(lookup, 9);
    const camera = new OrthographicCamera();
    fitGameCamera(camera, levelBox(level), size, hudFitOptions(size));
    drawn.root.updateMatrixWorld(true);
    const view = {
      stations: new Map(level.stations.map((s) => [s.id, { ...s, plates: 2, bowls: 2 }])),
      onStation: () => null,
      heldBy: (slot: number) => (slot === 0 ? {} : null),
    } as unknown as Parameters<typeof listObstacles>[0];
    try {
      const reg = new AnchorRegistry();
      const counts: { el: HTMLElement; w: number; h: number; name: string }[] = [];
      const piles = level.stations.filter((s) =>
        ["dish-rack", "plate-stack", "bowl-stack"].includes(s.type),
      );
      for (const s of piles) {
        const rack = s.type === "dish-rack";
        setStackCounts(drawn.station(s.id), { plates: 2, bowls: 2 });
        for (const kind of ["plate", "bowl"] as const) {
          if (!rack && s.type !== `${kind}-stack`) continue;
          const w = rack ? Math.max(19, 1.375 * unit) : Math.max(21, 1.75 * unit);
          const h = Math.max(16, 1.125 * unit);
          const el = label(w, h);
          reg.register(
            `${s.id}-${kind}`,
            el,
            countPoint(s.id, kind, COUNT_LIFT[rack ? "rack" : "stack"]),
            { group: COUNT_GROUP, place: countPlace(level, s.id, kind) },
          );
          counts.push({ el, w, h, name: `${s.type} ${s.id} ${kind}` });
        }
      }
      const problems: string[] = [];
      let throws = 0;
      let hidden = 0;
      const check = (where: string, cue: HTMLElement) => {
        reg.project(camera, size);
        if (cue.style.visibility !== "visible") return;
        throws += 1;
        const a = boxOf(cue, cueW, cueH);
        for (const { el, w, h, name } of counts) {
          if (el.style.visibility !== "visible") {
            hidden += 1;
            continue;
          }
          const b = boxOf(el, w, h);
          const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          const share = (Math.max(0, across) * Math.max(0, down)) / (w * h);
          if (share > SLIVER) problems.push(`${where}: hides ${share.toFixed(2)} of ${name}`);
        }
      };
      const flags = PLAYER_FLAG.connected;
      const near = (x: number, y: number) =>
        piles.some((s) => Math.abs(s.x - x) <= 2 && Math.abs(s.y - y) <= 2);
      for (let y = 0; y < level.height; y += 1)
        for (let x = 0; x < level.width; x += 1)
          for (const [dx, dy] of DIRS)
            for (let d = 1; d <= TUNING.throwRange; d += 1) {
              const [fx, fy] = [x - dx * d, y - dy * d];
              if (!near(x, y) || !isWalkableTile(level, x, y) || !isWalkableTile(level, fx, fy))
                continue;
              const me = {
                ...{ slot: 0, x: fx + 0.5, y: fy + 0.5, flags },
                facing: Math.atan2(dy, dx),
              };
              const mate = { slot: 1, x: x + 0.5, y: y + 0.5, facing: 0, flags };
              reg.setObstacles((add) => listObstacles(view, [me, mate], add, lookup));
              const offTag = reg.register(
                "name-1",
                label(tagW, tagH),
                (out) => (out.set(mate.x, NAME_LIFT, mate.y), true),
                { group: NAME_TAG_GROUP, order: 1, place: NAME_TAG_PLACE },
              );
              const cue = label(cueW, cueH);
              const offCue = reg.register(
                "throw-cue",
                cue,
                (out) => (out.set(mate.x, 2.1, mate.y), true),
                {
                  group: HELD_RING_GROUP,
                  place: {
                    ...THROW_TAG_PLACE,
                    on: 1,
                    avoid: (out) => (out.set(me.x, CHEF_MID, me.y), true),
                  },
                },
              );
              check(`from ${fx},${fy} to ${x},${y}`, cue);
              offCue();
              offTag();
            }
      expect(throws).toBeGreaterThan(0);
      const seen = throws * counts.length;
      // And over each station next to them that takes a throw, as the prompt hangs there.
      reg.setObstacles((add) => listObstacles(view, [], add, lookup));
      for (const s of level.stations) {
        if (!["counter", "board", "grill", "stove"].includes(s.type) || !near(s.x, s.y)) continue;
        const cue = label(cueW, cueH);
        const offCue = reg.register("throw-cue", cue, (out) => lookup.ringAnchor(s.id, out), {
          group: HELD_RING_GROUP,
          place: PROMPT_PLACE,
        });
        const before = hidden;
        check(`to ${s.type} ${s.id}`, cue);
        hidden = before;
        offCue();
      }
      expect(problems).toEqual([]);
      // To hide is a count's last way out.
      expect(hidden / seen).toBeLessThan(0.1);
    } finally {
      off();
      drawn.dispose();
    }
  });
});
