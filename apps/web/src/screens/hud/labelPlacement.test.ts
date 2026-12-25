import { getLevel } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { fitGameCamera } from "@kc/game-renderer";
import { OrthographicCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { PLAYER_FLAG } from "../../net/protocol";
import { AnchorRegistry, type AddObstacle, type AnchorOptions } from "../../scene/anchors";
import { createBlockoutLookup } from "../../scene/blockoutLookup";
import { hudFitOptions, levelBox } from "../../scene/cameraFit";
import { hudLayoutFor } from "../../ui/hudLayout";
import {
  CHEF_MID,
  HELD_RING_FORWARD,
  HELD_RING_GROUP,
  HELD_RING_LIFT,
  HELD_RING_PLACE,
  NAME_LIFT,
  NAME_TAG_GROUP,
  NAME_TAG_PLACE,
  PROMPT_PLACE,
  listObstacles,
} from "./WorldLabels";

// Every place a chef can stand on the three levels, every station it can face from there, alone and
// with a second chef on each side: what the player has to read is never under a name tag, and with
// food in every hand and on every station the tags and the prompt leave it in sight.

interface Box {
  x: number;
  top: number;
  bottom: number;
  w: number;
}
const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

function label(w: number, h: number): HTMLElement {
  const el = document.createElement("div");
  const box = document.createElement("span");
  Object.defineProperty(box, "offsetWidth", { value: w });
  Object.defineProperty(box, "offsetHeight", { value: h });
  el.append(box);
  return el;
}

function boxOf(el: HTMLElement, w: number, h: number, centred = false): Box {
  const [, x, y] =
    /translate3d\((-?\d+(?:\.\d+)?)px, (-?\d+(?:\.\d+)?)px/.exec(el.style.transform) ?? [];
  const bottom = Number(y) + (centred ? h / 2 : 0);
  return { x: Number(x), top: bottom - h, bottom, w };
}
/** The food boxes the labels are told of, as they are on screen. */
interface Food extends Box {
  slot: number;
}
const touch = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 && a.top < b.bottom && b.top < a.bottom;

describe.each(["starter-kitchen", "night-market", "floating-restaurant"])("labels on %s", (id) => {
  const level = loadLevel(getLevel(id), 4);
  const lookup = createBlockoutLookup(level);
  const stations = new Map(level.stations.map((s, i) => [`${s.x},${s.y}`, i + 1]));
  const onGrid = (x: number, y: number) => x >= 0 && y >= 0 && x < level.width && y < level.height;
  const wall = (x: number, y: number) => getLevel(id).grid[y]?.[x] === "#";
  const open = (x: number, y: number) => onGrid(x, y) && !wall(x, y) && !stations.has(`${x},${y}`);

  it.each([
    [1024, 576, 172, 18],
    [1280, 720, 214, 22],
    [1920, 1080, 321, 33],
    [640, 360, 146, 17],
  ])(
    "%ix%i: the prompt and the carried ring are clear of every name tag",
    (width, height, tagW, tagH) => {
      const size = { width, height };
      const camera = new OrthographicCamera();
      fitGameCamera(camera, levelBox(level), size, hudFitOptions(size));
      const layout = hudLayoutFor(size);
      const at = new Vector3();
      const across = (x: number) => (at.set(x, 0, 0).project(camera).x / 2) * width;
      const tile = across(1) - across(0);
      const problems: string[] = [];
      let checked = 0;
      const run = (
        cx: number,
        cy: number,
        dir: readonly [number, number],
        mate: readonly [number, number] | null,
      ) => {
        const target = stations.get(`${cx + dir[0]},${cy + dir[1]}`);
        const reg = new AnchorRegistry();
        const point = (x: number, y: number, z: number) => (out: Vector3) => (
          out.set(x, y, z),
          true
        );
        const mine = label(tagW, tagH);
        const tags = [mine];
        const tagOptions = (order: number): AnchorOptions => ({
          group: NAME_TAG_GROUP,
          order,
          place: NAME_TAG_PLACE,
        });
        reg.register("name-0", mine, point(cx + 0.5, NAME_LIFT, cy + 0.5), tagOptions(0));
        if (mate !== null) {
          const theirs = label(tagW, tagH);
          tags.push(theirs);
          reg.register(
            "name-1",
            theirs,
            point(mate[0] + 0.5, NAME_LIFT, mate[1] + 0.5),
            tagOptions(1),
          );
        }
        const promptW = Math.round(170 * Math.max(layout.scale, 0.8));
        const promptH = Math.round(30 * layout.scale);
        const prompt = label(promptW, promptH);
        if (target !== undefined) {
          reg.register("prompt", prompt, (out) => lookup.ringAnchor(target, out), {
            place: {
              ...PROMPT_PLACE,
              avoid: point(cx + 0.5, CHEF_MID, cy + 0.5),
            },
          });
        }
        const ring = document.createElement("div");
        const held = point(
          cx + 0.5 + dir[0] * HELD_RING_FORWARD,
          HELD_RING_LIFT,
          cy + 0.5 + dir[1] * HELD_RING_FORWARD,
        );
        reg.register("held-ring-0", ring, held, { group: HELD_RING_GROUP, place: HELD_RING_PLACE });
        reg.project(camera, size);
        const where = `chef ${cx},${cy} facing ${dir.join()} mate ${mate?.join() ?? "none"}`;
        const ringBox = boxOf(ring, 32, 32, true);
        const promptBox = boxOf(prompt, promptW, promptH);
        checked += 1;
        for (const tag of tags) {
          const tagBox = boxOf(tag, tagW, tagH);
          if (touch(ringBox, tagBox)) problems.push(`${where}: ring under a tag`);
          if (target !== undefined && touch(promptBox, tagBox))
            problems.push(`${where}: prompt under a tag`);
        }
        if (ring.style.visibility !== "visible") problems.push(`${where}: ring hidden`);
        if (target === undefined) return;
        if (touch(promptBox, ringBox)) problems.push(`${where}: ring under the prompt`);
        // Whatever is in its way: over or under its station, or right beside it.
        lookup.ringAnchor(target, at);
        at.project(camera);
        const aside = Math.abs(promptBox.x - ((at.x + 1) / 2) * width) - promptW / 2;
        const down = (promptBox.top + promptBox.bottom) / 2 - ((1 - at.y) / 2) * height;
        const clear = Math.max(PROMPT_PLACE.clearance, 0.6 * tile);
        if (aside > 0.5 * tile + 12 || Math.abs(down) > clear + promptH / 2 + 0.6 * tile + 1)
          problems.push(`${where}: prompt away from its station`);
        if (
          promptBox.x - promptW / 2 < 0 ||
          promptBox.x + promptW / 2 > width ||
          promptBox.top < layout.band ||
          promptBox.bottom > height - layout.bottom
        )
          problems.push(`${where}: prompt out of the window`);
      };
      for (let y = 0; y < level.height; y += 1)
        for (let x = 0; x < level.width; x += 1) {
          if (!open(x, y)) continue;
          for (const dir of DIRS) {
            run(x, y, dir, null);
            for (const [dx, dy] of DIRS) if (open(x + dx, y + dy)) run(x, y, dir, [x + dx, y + dy]);
          }
        }
      expect(checked).toBeGreaterThan(500);
      expect(problems).toEqual([]);
    },
  );

  // My own tag is gone by then, and the others are short (about six letters and the padding).
  it.each([
    [1024, 576, 90, 18],
    [1280, 720, 112, 22],
    [1920, 1080, 168, 33],
  ])(
    "%ix%i: food in every hand and on every station stays in sight",
    (width, height, tagW, tagH) => {
      const size = { width, height };
      const camera = new OrthographicCamera();
      fitGameCamera(camera, levelBox(level), size, hudFitOptions(size));
      const layout = hudLayoutFor(size);
      const point = new Vector3();
      const across = (x: number) => ((point.set(x, 0, 0).project(camera).x + 1) / 2) * width;
      const tile = across(1) - across(0);
      const view = {
        stations: new Map(level.stations.map((s, i) => [i + 1, { ...s, id: i + 1 }])),
        onStation: () => ({}),
        heldBy: () => ({}),
      } as unknown as Parameters<typeof listObstacles>[0];
      const problems: string[] = [];
      let tags = 0;
      let overLaid = 0;
      let prompts = 0;
      let overTarget = 0;
      const run = (
        cx: number,
        cy: number,
        dir: readonly [number, number],
        mate: readonly [number, number],
        // Both are teammates with a tag, side by side; else the first is me, with the prompt.
        both: boolean,
      ) => {
        const reg = new AnchorRegistry();
        const facing = Math.atan2(dir[1], dir[0]);
        const flags = PLAYER_FLAG.connected;
        // Both face the same way: the worst case is a row of chefs at one counter.
        const chefs = [
          { slot: 0, x: cx + 0.5, y: cy + 0.5, facing, flags },
          { slot: 1, x: mate[0] + 0.5, y: mate[1] + 0.5, facing, flags },
        ];
        const foods: Food[] = [];
        const collect: AddObstacle = (x, y, z, w, h, food, slot = -1) => {
          // A basin and an empty board, which only some labels mind, are no food.
          if (food === null || food <= 0) return;
          point.set(x, y, z).project(camera);
          const cyPx = ((1 - point.y) / 2) * height;
          foods.push({
            x: ((point.x + 1) / 2) * width,
            top: cyPx - (h / 2) * tile,
            bottom: cyPx + (h / 2) * tile,
            w: w * tile,
            slot,
          });
        };
        listObstacles(view, chefs, collect, lookup);
        reg.setObstacles((add) => listObstacles(view, chefs, add, lookup));
        const named = chefs.slice(both ? 0 : 1).map((c) => {
          const el = label(tagW, tagH);
          reg.register(`name-${c.slot}`, el, (out) => (out.set(c.x, NAME_LIFT, c.y), true), {
            group: NAME_TAG_GROUP,
            order: c.slot,
            place: NAME_TAG_PLACE,
          });
          return el;
        });
        const target = both ? undefined : stations.get(`${cx + dir[0]},${cy + dir[1]}`);
        const promptW = Math.round(170 * Math.max(layout.scale, 0.8));
        const promptH = Math.round(30 * layout.scale);
        const prompt = label(promptW, promptH);
        if (target !== undefined)
          reg.register("prompt", prompt, (out) => lookup.ringAnchor(target, out), {
            place: {
              ...PROMPT_PLACE,
              avoid: (out) => (out.set(chefs[0]!.x, CHEF_MID, chefs[0]!.y), true),
            },
          });
        reg.project(camera, size);
        const where = `chef ${cx},${cy} facing ${dir.join()} mate ${mate.join()}`;
        const boxes = named.map((el) => boxOf(el, tagW, tagH));
        if (both && touch(boxes[0]!, boxes[1]!)) problems.push(`${where}: a tag on a tag`);
        for (const tag of boxes) {
          if (!both) tags += 1;
          for (const f of foods)
            if (touch(tag, f)) {
              if (f.slot >= 0) problems.push(`${where}: a tag on the food in hand ${f.slot}`);
              else if (!both) overLaid += 1;
            }
        }
        if (target === undefined) return;
        prompts += 1;
        const promptBox = boxOf(prompt, promptW, promptH);
        lookup.itemAnchor(target, point);
        point.y += 0.13;
        point.project(camera);
        const targetBox = {
          x: ((point.x + 1) / 2) * width,
          top: ((1 - point.y) / 2) * height - 0.31 * tile,
          bottom: ((1 - point.y) / 2) * height + 0.31 * tile,
          w: 0.68 * tile,
        };
        if (touch(promptBox, targetBox)) overTarget += 1;
        for (const f of foods)
          if (f.slot === 0 && touch(promptBox, f)) problems.push(`${where}: prompt on my food`);
      };
      for (let y = 0; y < level.height; y += 1)
        for (let x = 0; x < level.width; x += 1) {
          if (!open(x, y)) continue;
          for (const dir of DIRS)
            for (const [dx, dy] of DIRS)
              if (open(x + dx, y + dy))
                for (const both of [false, true]) run(x, y, dir, [x + dx, y + dy], both);
        }
      // With food on every station a tag has not always a place that covers none of it.
      expect(overLaid / tags).toBeLessThan(0.25);
      expect(overTarget / prompts).toBe(0);
      expect(prompts).toBeGreaterThan(100);
      expect(problems).toEqual([]);
    },
  );
});
