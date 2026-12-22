import { getLevel } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { fitGameCamera } from "@kc/game-renderer";
import { OrthographicCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { AnchorRegistry, type AnchorOptions } from "../../scene/anchors";
import { createBlockoutLookup } from "../../scene/blockoutLookup";
import { hudFitOptions, levelBox } from "../../scene/cameraFit";
import { hudLayoutFor } from "../../ui/hudLayout";
import {
  CHEF_MID,
  CHEF_SIZE,
  HELD_RING_FORWARD,
  HELD_RING_GROUP,
  HELD_RING_LIFT,
  HELD_RING_PLACE,
  NAME_LIFT,
  NAME_TAG_GROUP,
  PROMPT_CLEARANCE,
} from "./WorldLabels";

// Every place a chef can stand on the three levels, every station it can face from there, alone and
// with a second chef on each side: what the player has to read is never under a name tag.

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
        const tagOptions = (order: number): AnchorOptions => ({ group: NAME_TAG_GROUP, order });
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
              at: "around",
              clearance: PROMPT_CLEARANCE,
              avoid: point(cx + 0.5, CHEF_MID, cy + 0.5),
              avoidSize: CHEF_SIZE,
              avoidGroups: [NAME_TAG_GROUP, HELD_RING_GROUP],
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
});
