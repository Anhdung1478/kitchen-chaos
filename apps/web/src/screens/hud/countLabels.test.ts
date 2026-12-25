import { listLevels } from "@kc/game-content";
import { isWalkableTile, loadLevel } from "@kc/game-core";
import {
  buildLevel,
  createRendererKit,
  DIMENSIONS,
  fitGameCamera,
  setStackCounts,
} from "@kc/game-renderer";
import { OrthographicCamera, Vector3, type Mesh, type Object3D } from "three";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAYER_FLAG } from "../../net/protocol";
import { AnchorRegistry, type PointerSide } from "../../scene/anchors";
import { hudFitOptions, levelBox } from "../../scene/cameraFit";
import { levelLayoutFrom } from "../../scene/levelLayout";
import { levelViewLookup, registerSceneLookup } from "../../scene/sceneLookup";
import { hudLayoutFor } from "../../ui/hudLayout";
import {
  CHEF_MID,
  COUNT_GROUP,
  COUNT_LIFT,
  PROMPT_PLACE,
  countPlace,
  countPoint,
  listObstacles,
  promptPoint,
} from "./WorldLabels";

// The counts of the clean dishes and the prompt of the chef who stands at them, on the drawn kitchen of
// every stage, from every place at a stack, a dish rack and a sink. The prompt always hangs on its own
// station and leaves its piles, and the basin beside a rack, in sight. The counts lie on no pile, on no
// picture of a neighbour and never on each other, and they give way to the prompt.

/**
 * How far the tip of the prompt's pointer may be from its station as it is drawn, in tiles: the prompt
 * touches it, but for a hair.
 */
const REACH = 0.25;
/** How much of a basin, or of the picture on a crate, a label may cover: its edge. */
const EDGE = 0.1;
// Without its glide a count is at once where it is meant to be.
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined }));
});
const kit = createRendererKit();
afterAll(() => kit.dispose());

interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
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

/** How many corners of the drawn pile lie inside `rect`; a pixel is lost to rounding. */
function cornersIn(pile: Mesh, rect: Rect, camera: OrthographicCamera, w: number, h: number) {
  const p = pile.geometry.getAttribute("position");
  const v = new Vector3();
  let inside = 0;
  for (let k = 0; k < p.count; k += 1) {
    v.fromBufferAttribute(p, k).applyMatrix4(pile.matrixWorld).project(camera);
    const x = ((v.x + 1) / 2) * w;
    const y = ((1 - v.y) / 2) * h;
    if (x > rect.left + 1 && x < rect.right - 1 && y > rect.top && y < rect.bottom - 1) inside += 1;
  }
  return inside;
}

/** Where a label was written to; one that was never placed, or at no number, fails the test. */
function placed(el: HTMLElement, w: number, h: number): Rect {
  const at = /^translate3d\((-?\d+(?:\.\d+)?)px, (-?\d+(?:\.\d+)?)px, 0px\)$/.exec(
    el.style.transform,
  );
  const [x, y] = [Number(at?.[1] ?? NaN), Number(at?.[2] ?? NaN)];
  if (!Number.isFinite(x) || !Number.isFinite(y))
    throw new Error(`not placed: ${el.style.transform}`);
  return { left: x - w / 2, right: x + w / 2, top: y - h, bottom: y };
}
const shown = (el: HTMLElement) => el.style.visibility === "visible";
const share = (a: Rect, of: Rect) =>
  (Math.max(0, Math.min(a.right, of.right) - Math.max(a.left, of.left)) *
    Math.max(0, Math.min(a.bottom, of.bottom) - Math.max(a.top, of.top))) /
  ((of.right - of.left) * (of.bottom - of.top));

/** "Take a Bowl" with its key, in a window of 1280 by 720; "Lấy một đĩa" and "Put down" are no wider. */
const PROMPT_WIDTH = 127;
const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

describe.each([
  [640, 360],
  [800, 450],
  [1280, 720],
  [2560, 1440],
])("the labels of clean dishes at %ix%i", (width, height) => {
  const size = { width, height };
  const unit = 16 * hudLayoutFor(size).scale;

  it.each(listLevels().map((l) => l.id))("keep to their places on %s", (id) => {
    const def = listLevels().find((l) => l.id === id)!;
    const runtime = loadLevel(def, 4);
    const view = buildLevel(kit, levelLayoutFrom(runtime));
    const lookup = levelViewLookup(view, () => null);
    const off = registerSceneLookup(lookup, 9);
    const camera = new OrthographicCamera();
    fitGameCamera(camera, levelBox(runtime), size, hudFitOptions(size));
    camera.updateMatrixWorld();
    view.root.updateMatrixWorld(true);
    const v = new Vector3();
    const project = (x: number, y: number, z: number) => {
      v.set(x, y, z).project(camera);
      return { x: ((v.x + 1) / 2) * width, y: ((1 - v.y) / 2) * height };
    };
    const tile = project(1, 0, 0).x - project(0, 0, 0).x;
    const boxAt = (x: number, y: number, z: number, w: number, h: number): Rect => {
      const c = project(x, y, z);
      return {
        left: c.x - (w / 2) * tile,
        right: c.x + (w / 2) * tile,
        top: c.y - (h / 2) * tile,
        bottom: c.y + (h / 2) * tile,
      };
    };
    const { plateCount, bowlCount } = def.profiles["4"];
    const isPile = (type: string) =>
      type === "dish-rack" || type === "plate-stack" || type === "bowl-stack";
    const problems: string[] = [];
    let stood = 0;
    let away = 0;
    let seenCounts = 0;
    try {
      for (const counts of [
        { plates: 1, bowls: 1 },
        { plates: 3, bowls: 2 },
        { plates: plateCount, bowls: bowlCount },
      ]) {
        const reg = new AnchorRegistry();
        const labels: { on: Object3D; el: HTMLElement; w: number; h: number; name: string }[] = [];
        for (const s of runtime.stations) {
          const rack = s.type === "dish-rack";
          if (!isPile(s.type)) continue;
          const on = view.station(s.id);
          setStackCounts(on, counts);
          for (const kind of ["plate", "bowl"] as const) {
            const none = counts[kind === "plate" ? "plates" : "bowls"] === 0;
            if (none || (!rack && s.type !== `${kind}-stack`)) continue;
            // As wide and as high as a browser makes them with one figure.
            const w = rack ? Math.max(19, 1.375 * unit) : Math.max(21, 1.75 * unit);
            const h = Math.max(16, 1.125 * unit);
            const el = label(w, h);
            const lift = COUNT_LIFT[rack ? "rack" : "stack"];
            reg.register(`${s.id}-${kind}`, el, countPoint(s.id, kind, lift), {
              group: COUNT_GROUP,
              place: countPlace(runtime, s.id, kind),
            });
            labels.push({ on, el, w, h, name: `${s.type} ${s.id} ${kind}` });
          }
        }
        const stations = new Map(runtime.stations.map((s) => [s.id, { ...s, ...counts }]));
        const seen = {
          stations,
          onStation: () => null,
          heldBy: () => null,
        } as unknown as Parameters<typeof listObstacles>[0];
        const boxes = new Map<number, Rect>();
        listObstacles(seen, [], (x, y, z, w, h, _food, _slot, station = -1) =>
          boxes.set(station, boxAt(x, y, z, w, h)),
        );

        /** What is wrong with the counts as they are; `prompt` is the box they give way to. */
        const checkCounts = (where: string, prompt: Rect | null) => {
          const rects = labels.map(({ el, w, h }) => (shown(el) ? placed(el, w, h) : null));
          rects.forEach((rect, i) => {
            const { on, name } = labels[i]!;
            if (rect === null) {
              if (prompt === null) problems.push(`${where}: ${name} is hidden`);
              return;
            }
            for (const { on: pile } of labels)
              if (cornersIn(pile.getObjectByName("stack") as Mesh, rect, camera, width, height) > 0)
                problems.push(`${where}: ${name} on ${pile === on ? "its" : "another"} pile`);
            if (prompt !== null && overlap(rect, prompt))
              problems.push(`${where}: ${name} on the prompt`);
            rects.forEach((other, k) => {
              if (k > i && other !== null && overlap(rect, other))
                problems.push(`${where}: ${name} on ${labels[k]!.name}`);
            });
            for (const s of runtime.stations) {
              const picture = boxes.get(s.id);
              if (s.type !== "crate" || picture === undefined) continue;
              const hidden = share(rect, picture);
              if (hidden > EDGE)
                problems.push(`${where}: ${name} hides ${hidden.toFixed(2)} of crate ${s.id}`);
            }
          });
        };
        reg.setObstacles((add) => listObstacles(seen, [], add));
        reg.project(camera, size);
        checkCounts(JSON.stringify(counts), null);

        const w = Math.round(PROMPT_WIDTH * Math.max(unit / 16, 0.8));
        const h = Math.max(18, Math.round(30 * (unit / 16)));
        const pointer = 0.25 * unit + 1;
        for (const s of runtime.stations) {
          if (!isPile(s.type) && s.type !== "sink") continue;
          for (const [dx, dy] of DIRS)
            for (const ring of s.type === "sink" ? [false, true] : [false]) {
              const [tx, ty] = [s.x + dx, s.y + dy];
              if (!isWalkableTile(runtime, tx, ty)) continue;
              stood += 1;
              const chef = { slot: 0, x: tx + 0.5, y: ty + 0.5, facing: Math.atan2(-dy, -dx) };
              const chefs = [{ ...chef, flags: PLAYER_FLAG.connected }];
              reg.setObstacles((add) => listObstacles(seen, chefs, add));
              const el = label(w, h);
              let side: PointerSide | null = null;
              let point = 0;
              const forget = reg.register("prompt", el, promptPoint(s.id, s.type), {
                place: {
                  ...PROMPT_PLACE,
                  clearance: ring ? PROMPT_PLACE.clearance : 0,
                  avoid: (out) => (out.set(chef.x, CHEF_MID, chef.y), true),
                  onPlaced: (x, to) => ([point, side] = [x, to]),
                },
              });
              reg.project(camera, size);
              const where = `${s.type} ${s.id} from ${tx},${ty}${ring ? " washing" : ""} with ${JSON.stringify(counts)}`;
              const rect = placed(el, w, h);
              if (!shown(el)) problems.push(`${where}: prompt hidden`);
              // The station as it is drawn: its top, its front, and what is piled on it.
              const back = project(s.x, DIMENSIONS.counterTop, s.y);
              const front = project(s.x + 1, 0, s.y + 1);
              const pile = isPile(s.type) ? (boxes.get(s.id)?.top ?? back.y) : back.y;
              const box = {
                left: back.x,
                right: front.x,
                top: Math.min(back.y, pile),
                bottom: front.y,
              };
              // The ring over it is part of it, and wider than the tile in a small window.
              if (ring) {
                v.copy(view.ringAnchor(s.id));
                const at = project(v.x, v.y, v.z).y;
                box.top = Math.min(box.top, at - 16);
                box.bottom = Math.max(box.bottom, at + 16);
              }
              // The prompt itself covers none of its station's piles. Its pointer is not counted there: it
              // aims at them, and its tip may lie on the rim of a dish.
              const middle = (rect.left + rect.right) / 2;
              const tip =
                side === "below" || side === "above"
                  ? {
                      x: middle + point,
                      y: side === "below" ? rect.bottom + pointer : rect.top - pointer,
                    }
                  : {
                      x: side === "left" ? rect.left - pointer : rect.right + pointer,
                      y: (rect.top + rect.bottom) / 2,
                    };
              const off = Math.max(
                box.left - tip.x,
                tip.x - box.right,
                box.top - tip.y,
                tip.y - box.bottom,
              );
              if (side === null || off > REACH * tile)
                problems.push(`${where}: ${off} px from its station`);
              if (rect.left < 0 || rect.right > width)
                problems.push(`${where}: prompt out of the window`);
              const stack = view.station(s.id).getObjectByName("stack");
              if (isPile(s.type) && cornersIn(stack as Mesh, rect, camera, width, height) > 0)
                problems.push(`${where}: prompt on its own piles`);
              for (const sink of runtime.stations) {
                if (sink.type !== "sink" || s.type !== "dish-rack") continue;
                if (sink.x !== s.x || Math.abs(sink.y - s.y) !== 1) continue;
                const hidden = share(rect, boxes.get(sink.id)!);
                if (hidden > EDGE)
                  problems.push(`${where}: prompt hides ${hidden.toFixed(2)} of the basin`);
              }
              checkCounts(where, rect);
              const gone = labels.filter((l) => !shown(l.el)).length;
              away += gone;
              seenCounts += labels.length;
              forget();
            }
        }
      }
      expect(problems).toEqual([]);
      expect(stood).toBeGreaterThan(0);
      // To hide is a count's last way out: where the window ends right under the station.
      expect(away / seenCounts).toBeLessThan(0.3);
    } finally {
      off();
      view.dispose();
    }
  });
});
