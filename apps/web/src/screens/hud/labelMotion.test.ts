import { getLevel } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { fitGameCamera } from "@kc/game-renderer";
import { OrthographicCamera, Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLAYER_FLAG } from "../../net/protocol";
import { AnchorRegistry, type AddObstacle } from "../../scene/anchors";
import { createBlockoutLookup } from "../../scene/blockoutLookup";
import { hudFitOptions, levelBox } from "../../scene/cameraFit";
import { NAME_LIFT, NAME_TAG_GROUP, NAME_TAG_PLACE, listObstacles } from "./WorldLabels";

// Three teammates who never stand still, in a kitchen where two stations in five have food on them:
// their name tags stay calm, and off the food in every hand.

const SIZE = { width: 1280, height: 720 };
const TAG = { w: 112, h: 22 };
const SPEED = 4.2;
const FPS = 60;
const SECONDS = 30;

let clock = 0;
beforeEach(() => {
  clock = 0;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  // Without its glide a tag is where it is meant to be, so each change of place is one jump.
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined }));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function randomFrom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

interface Walker {
  slot: number;
  x: number;
  y: number;
  facing: number;
  flags: number;
  holds: boolean;
  path: [number, number][];
}

function simulate(id: string) {
  const level = loadLevel(getLevel(id), 4);
  const lookup = createBlockoutLookup(level);
  const random = randomFrom(7);
  const taken = new Set(level.stations.map((s) => `${s.x},${s.y}`));
  const open = (x: number, y: number) =>
    getLevel(id).grid[y]?.[x] !== undefined &&
    getLevel(id).grid[y]?.[x] !== "#" &&
    !taken.has(`${x},${y}`);
  const tiles: [number, number][] = [];
  for (let y = 0; y < level.height; y += 1)
    for (let x = 0; x < level.width; x += 1) if (open(x, y)) tiles.push([x, y]);
  const pick = <T>(of: readonly T[]): T => of[Math.floor(random() * of.length)] as T;
  /** The way over open tiles from one to another; empty when there is none. */
  const way = (from: [number, number], to: [number, number]): [number, number][] => {
    const before = new Map<string, [number, number] | null>([[from.join(), null]]);
    const queue = [from];
    for (const at of queue) {
      if (at.join() === to.join()) break;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const next: [number, number] = [at[0] + dx, at[1] + dy];
        if (!open(...next) || before.has(next.join())) continue;
        before.set(next.join(), at);
        queue.push(next);
      }
    }
    const path: [number, number][] = [];
    for (
      let at = before.get(to.join()) === undefined ? null : to;
      at;
      at = before.get(at.join()) ?? null
    )
      path.unshift(at);
    return path.slice(1);
  };

  const full = new Set(level.stations.map((_, i) => i + 1).filter(() => random() < 0.4));
  const chefs: Walker[] = [1, 2, 3].map((slot) => {
    const [x, y] = pick(tiles);
    const flags = PLAYER_FLAG.connected;
    return { slot, x: x + 0.5, y: y + 0.5, facing: 0, flags, holds: slot % 2 === 1, path: [] };
  });
  const view = {
    stations: new Map(
      level.stations.map((s, i) => [i + 1, { ...s, id: i + 1, plates: 3, bowls: 3 }]),
    ),
    onStation: (station: number) => (full.has(station) ? {} : null),
    heldBy: (slot: number) => (chefs.find((c) => c.slot === slot)?.holds ? {} : null),
  } as unknown as Parameters<typeof listObstacles>[0];

  const camera = new OrthographicCamera();
  fitGameCamera(camera, levelBox(level), SIZE, hudFitOptions(SIZE));
  const at = new Vector3();
  const screen = (x: number, y: number, z: number) => {
    at.set(x, y, z).project(camera);
    return { x: ((at.x + 1) / 2) * SIZE.width, y: ((1 - at.y) / 2) * SIZE.height };
  };
  const tile = screen(1, 0, 0).x - screen(0, 0, 0).x;
  const reg = new AnchorRegistry();
  reg.setObstacles((add) => listObstacles(view, chefs, add, lookup));
  const tags = chefs.map((c) => {
    const el = document.createElement("div");
    const box = document.createElement("span");
    Object.defineProperty(box, "offsetWidth", { value: TAG.w });
    Object.defineProperty(box, "offsetHeight", { value: TAG.h });
    el.append(box);
    reg.register(`name-${c.slot}`, el, (out) => (out.set(c.x, NAME_LIFT, c.y), true), {
      group: NAME_TAG_GROUP,
      order: c.slot,
      place: NAME_TAG_PLACE,
    });
    return { el, c, dx: 0, dy: 0 };
  });

  let changes = 0;
  let onHeld = 0;
  let onLaid = 0;
  let onTag = 0;
  const run = (seconds: number, walking: boolean) => {
    changes = onHeld = onLaid = onTag = 0;
    for (let frame = 0; frame < seconds * FPS; frame += 1) {
      clock += 1000 / FPS;
      if (walking)
        for (const c of chefs) {
          let left = SPEED / FPS;
          while (left > 0) {
            const to = c.path[0];
            if (to === undefined) {
              c.path = way([Math.floor(c.x), Math.floor(c.y)], pick(tiles));
              c.holds = random() < 0.5;
              break;
            }
            const [dx, dy] = [to[0] + 0.5 - c.x, to[1] + 0.5 - c.y];
            const far = Math.hypot(dx, dy);
            const step = Math.min(left, far);
            if (far > 0) {
              c.facing = Math.atan2(dy, dx);
              c.x += (dx / far) * step;
              c.y += (dy / far) * step;
            }
            left -= step;
            if (step === far) c.path.shift();
          }
        }
      reg.project(camera, SIZE);
      const boxes = tags.map((tag) => {
        const [, x, y] =
          /translate3d\((-?[\d.]+)px, (-?[\d.]+)px/.exec(tag.el.style.transform) ?? [];
        const home = screen(tag.c.x, NAME_LIFT, tag.c.y);
        const [dx, dy] = [Number(x) - home.x, Number(y) - home.y];
        if (clock > 100 && Math.hypot(dx - tag.dx, dy - tag.dy) > TAG.h / 2) changes += 1;
        tag.dx = dx;
        tag.dy = dy;
        return { x: Number(x), bottom: Number(y) };
      });
      const count: AddObstacle = (x, y, z, w, h, food, slot = -1) => {
        if (food === null) return;
        const p = screen(x, y, z);
        for (const b of boxes) {
          const over =
            Math.abs(p.x - b.x) < (w * tile + TAG.w) / 2 - 1 &&
            Math.abs(p.y - (b.bottom - TAG.h / 2)) < (h * tile + TAG.h) / 2 - 1;
          if (over && slot >= 0) onHeld += 1;
          else if (over && food > 3) onLaid += 1;
        }
      };
      listObstacles(view, chefs, count, lookup);
      boxes.forEach((a, i) =>
        boxes.slice(i + 1).forEach((b) => {
          if (Math.abs(a.x - b.x) < TAG.w && Math.abs(a.bottom - b.bottom) < TAG.h) onTag += 1;
        }),
      );
    }
    const frames = seconds * FPS * tags.length;
    return {
      changesPerMinute: changes / tags.length / (seconds / 60),
      onHeld: onHeld / frames,
      onLaid: onLaid / frames,
      onTag: onTag / frames,
    };
  };
  const walking = run(SECONDS, true);
  // Then they all stop: the tags find their places, and keep them.
  run(2, false);
  return { walking, standing: run(5, false) };
}

describe.each(["starter-kitchen", "night-market", "floating-restaurant"])("tags on %s", (id) => {
  it("change place seldom while everyone walks, and leave food in hand in sight", () => {
    const { walking, standing } = simulate(id);
    expect(walking.changesPerMinute).toBeLessThan(40);
    // But for a moment where all three meet.
    expect(walking.onHeld).toBeLessThan(0.002);
    expect(walking.onTag).toBe(0);
    expect(standing.changesPerMinute).toBe(0);
    expect(standing.onHeld).toBe(0);
    expect(standing.onLaid).toBeLessThan(0.1);
  }, 60000);
});
