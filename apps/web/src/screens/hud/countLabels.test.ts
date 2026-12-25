import { listLevels } from "@kc/game-content";
import { isWalkableTile, loadLevel } from "@kc/game-core";
import { buildLevel, createRendererKit, fitGameCamera, setStackCounts } from "@kc/game-renderer";
import { OrthographicCamera, Vector3, type Mesh, type Object3D } from "three";
import { afterAll, describe, expect, it } from "vitest";
import { PLAYER_FLAG } from "../../net/protocol";
import { AnchorRegistry } from "../../scene/anchors";
import { hudFitOptions, levelBox } from "../../scene/cameraFit";
import { levelLayoutFrom } from "../../scene/levelLayout";
import { levelViewLookup, registerSceneLookup, sceneLookup } from "../../scene/sceneLookup";
import { hudLayoutFor } from "../../ui/hudLayout";
import {
  CHEF_MID,
  COUNT_GROUP,
  COUNT_LIFT,
  PROMPT_PLACE,
  countPoint,
  listObstacles,
} from "./WorldLabels";

// The counts over the clean dishes, on the drawn kitchen of every stage: none lies on a pile, however
// high it is and whichever way its station faces, and the two of a rack stand side by side. The prompt
// of the chef at the rack leaves its piles and their counts in sight.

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

/** "Take a Bowl" with its key, in a window of 1280 by 720. */
const PROMPT_WIDTH = 127;
const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

describe.each([
  [640, 360],
  [1280, 720],
  [2560, 1440],
])("the counts of clean dishes at %ix%i", (width, height) => {
  const size = { width, height };
  const unit = 16 * hudLayoutFor(size).scale;

  it.each(listLevels().map((l) => l.id))("lie on no pile of %s", (id) => {
    const def = listLevels().find((l) => l.id === id)!;
    const runtime = loadLevel(def, 4);
    const view = buildLevel(kit, levelLayoutFrom(runtime));
    const off = registerSceneLookup(
      levelViewLookup(view, () => null),
      9,
    );
    const camera = new OrthographicCamera();
    fitGameCamera(camera, levelBox(runtime), size, hudFitOptions(size));
    camera.updateMatrixWorld();
    view.root.updateMatrixWorld(true);
    const { plateCount, bowlCount } = def.profiles["4"];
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
          if (!rack && s.type !== "plate-stack" && s.type !== "bowl-stack") continue;
          const on = view.station(s.id);
          setStackCounts(on, counts);
          for (const kind of ["plate", "bowl"] as const) {
            const none = counts[kind === "plate" ? "plates" : "bowls"] === 0;
            if (none || (!rack && s.type !== `${kind}-stack`)) continue;
            // As wide and as high as WorldLabels.module.css makes them with one figure.
            const w = Math.max(17, (rack ? 1.25 : 1.75) * unit);
            const h = Math.max(16, 1.125 * unit);
            const el = label(w, h);
            const lift = COUNT_LIFT[rack ? "rack" : "stack"];
            reg.register(`${s.id}-${kind}`, el, countPoint(s.id, kind, lift), {
              group: COUNT_GROUP,
            });
            labels.push({ on, el, w, h, name: `${s.type} ${kind}` });
          }
        }
        reg.project(camera, size);
        const rects = labels.map(({ el, w, h }): Rect => {
          const at = /translate3d\((-?\d+)px, (-?\d+)px/.exec(el.style.transform);
          const [x, y] = [Number(at?.[1]), Number(at?.[2])];
          return { left: x - w / 2, right: x + w / 2, top: y - h, bottom: y };
        });
        labels.forEach(({ on, name }, i) => {
          const rect = rects[i]!;
          const pile = on.getObjectByName("stack") as Mesh;
          const hidden = cornersIn(pile, rect, camera, width, height);
          expect(hidden, `${name} with ${JSON.stringify(counts)}`).toBe(0);
          rects.forEach((other, k) => {
            if (k > i) expect(overlap(rect, other), `${name} on ${labels[k]!.name}`).toBe(false);
          });
        });

        const rack = runtime.stations.find((s) => s.type === "dish-rack")!;
        const stations = new Map(runtime.stations.map((s) => [s.id, { ...s, ...counts }]));
        const seen = {
          stations,
          onStation: () => null,
          heldBy: () => null,
        } as unknown as Parameters<typeof listObstacles>[0];
        const w = Math.round(PROMPT_WIDTH * Math.max(unit / 16, 0.8));
        const h = Math.max(18, Math.round(30 * (unit / 16)));
        let stood = 0;
        for (const [dx, dy] of DIRS) {
          const [tx, ty] = [rack.x + dx, rack.y + dy];
          if (!isWalkableTile(runtime, tx, ty)) continue;
          stood += 1;
          const chef = { slot: 0, x: tx + 0.5, y: ty + 0.5, facing: Math.atan2(-dy, -dx) };
          const chefs = [{ ...chef, flags: PLAYER_FLAG.connected }];
          reg.setObstacles((add) => listObstacles(seen, chefs, add));
          const el = label(w, h);
          reg.register("prompt", el, (out) => sceneLookup()!.ringAnchor(rack.id, out), {
            place: {
              ...PROMPT_PLACE,
              avoid: (out) => (out.set(chef.x, CHEF_MID, chef.y), true),
            },
          });
          reg.project(camera, size);
          const at = /translate3d\((-?\d+)px, (-?\d+)px/.exec(el.style.transform);
          const [x, y] = [Number(at?.[1]), Number(at?.[2])];
          const rect = { left: x - w / 2, right: x + w / 2, top: y - h, bottom: y };
          // With its pointer, which stands out above or below it.
          const pointed = { ...rect, top: rect.top - 5, bottom: rect.bottom + 5 };
          const pile = view.station(rack.id).getObjectByName("stack") as Mesh;
          const what = `prompt from ${tx},${ty} with ${JSON.stringify(counts)}`;
          expect(cornersIn(pile, pointed, camera, width, height), what).toBe(0);
          labels.forEach(({ name }, i) => {
            if (name.startsWith("dish-rack")) expect(overlap(rect, rects[i]!), what).toBe(false);
          });
        }
        expect(stood).toBeGreaterThan(0);
      }
    } finally {
      off();
      view.dispose();
    }
  });
});
