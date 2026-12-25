import { Box3, Mesh, OrthographicCamera, Raycaster, Vector2, Vector3, type Object3D } from "three";
import { afterAll, describe, expect, it } from "vitest";
import type { ContainerId, ModelKey } from "../keys";
import { createRendererKit } from "../kit";
import { fitGameCamera, pixelsPerTile } from "../scene/camera";
import { DIMENSIONS } from "../style/proportions";
import { setStackCounts, stackPoint } from "./stacks";

/**
 * Piles as a player sees them. The game's own fitGameCamera frames the largest kitchen there is (17 x 11 tiles) in a
 * 1280x720 window, between the bands that the match HUD keeps free at that size: 140 pixels at the top and 24 at the
 * bottom. That makes 52.7 pixels a tile, the least of all stages.
 */
const VIEW = { width: 1280, height: 720 };
const HUD = { hudTop: 140 / 720, hudBottom: 24 / 720 };
const KITCHEN = new Box3(new Vector3(0, 0, 0), new Vector3(17, DIMENSIONS.wallHeight.back, 11));
const camera = new OrthographicCamera();
fitGameCamera(camera, KITCHEN, VIEW, HUD);

const kit = createRendererKit();
afterAll(() => kit.dispose());

/** How a station may be turned: it faces south, east, north or west. */
const FACINGS = [
  ["south", 0],
  ["east", Math.PI / 2],
  ["north", Math.PI],
  ["west", -Math.PI / 2],
] as const;

interface Pile {
  readonly name: string;
  readonly key: ModelKey;
  readonly kind: ContainerId;
  readonly most: number;
  /** The least that each further dish must show, in pixels. */
  readonly step: number;
}
const PILES: readonly Pile[] = [
  { name: "clean plates", key: "station:plate-stack", kind: "plate", most: 10, step: 2 },
  { name: "clean bowls", key: "station:bowl-stack", kind: "bowl", most: 8, step: 2 },
  { name: "plates on the rack", key: "station:dish-rack", kind: "plate", most: 10, step: 2 },
  { name: "bowls on the rack", key: "station:dish-rack", kind: "bowl", most: 8, step: 2 },
  { name: "dirty plates", key: "station:dirty-return", kind: "plate", most: 10, step: 1.7 },
  { name: "dirty bowls", key: "station:dirty-return", kind: "bowl", most: 8, step: 1.7 },
  { name: "carried plates", key: "item:dirty-stack", kind: "plate", most: 10, step: 1.7 },
  { name: "carried bowls", key: "item:dirty-stack", kind: "bowl", most: 8, step: 1.7 },
  // Drawn at two thirds of their size, to go into the basin.
  { name: "plates in the sink", key: "station:sink", kind: "plate", most: 6, step: 1 },
  { name: "bowls in the sink", key: "station:sink", kind: "bowl", most: 4, step: 1 },
];
/** So many dishes a player counts by eye; the match shows a number too. */
const COUNTED = 5;

const only = (kind: ContainerId, n: number) =>
  kind === "plate" ? { plates: n, bowls: 0 } : { plates: 0, bowls: n };

/** The height on the screen of a point, in pixels from the bottom. */
const screenY = (point: Vector3): number => (point.clone().project(camera).y * VIEW.height) / 2;

function place(key: ModelKey, yaw: number): Object3D {
  const model = kit.registry.createSync(key);
  model.position.set(8.5, 0, 5.5);
  model.rotation.y = yaw;
  model.updateMatrixWorld(true);
  return model;
}

/** What each further dish adds on the screen: how far its foot stands above that of the one before. */
function steps(pile: Pile, yaw: number): number[] {
  const model = place(pile.key, yaw);
  const feet = Array.from({ length: COUNTED + 1 }, (_, n) => {
    if (n >= pile.most) return null;
    setStackCounts(model, only(pile.kind, n));
    const foot = stackPoint(model, pile.kind);
    if (foot === null) throw new Error("no pile");
    return screenY(foot);
  }).filter((y) => y !== null);
  return feet.slice(1).map((y, i) => y - (feet[i] ?? 0));
}

/** A chef's head without its hat (chefs/parts.ts), and how far from the middle of a counter one can stand. */
const CHEF = { chin: 0.63, crown: 1.09, behind: 0.85 };

const PER_PIXEL = 8;
/**
 * The bright and the dark runs met going up the screen through the middle of a pile, from its lowest edge until the
 * inside of the top dish: their lengths in pixels.
 */
function runs(pile: Pile, yaw: number, count: number): { bright: boolean; length: number }[] {
  const model = place(pile.key, yaw);
  setStackCounts(model, only(pile.kind, count - 1));
  const top = stackPoint(model, pile.kind);
  setStackCounts(model, only(pile.kind, count));
  const mesh = model.getObjectByName("stack");
  if (!(mesh instanceof Mesh) || top === null) throw new Error("no pile");
  model.updateMatrixWorld(true);
  const colors = mesh.geometry.getAttribute("color");
  const ray = new Raycaster();
  const middle = top.clone().project(camera);
  const found: { bright: boolean; length: number }[] = [];
  /** A glint thinner than this between two dark parts is part of the line. */
  const glint = 0.35;
  const least = screenY(top) - 40;
  for (let y = least; y <= screenY(top); y += 1 / PER_PIXEL) {
    ray.setFromCamera(new Vector2(middle.x, (2 * y) / VIEW.height), camera);
    const face = ray.intersectObject(mesh)[0]?.face;
    if (face === undefined || face === null) continue;
    const { a } = face;
    const bright = colors.getX(a) + colors.getY(a) + colors.getZ(a) > 1;
    const last = found.at(-1);
    if (last?.bright === bright) last.length += 1 / PER_PIXEL;
    else found.push({ bright, length: 1 / PER_PIXEL });
  }
  return found.reduce<{ bright: boolean; length: number }[]>((all, run) => {
    const last = all.at(-1);
    if (last !== undefined && !last.bright && (run.length < glint || !run.bright))
      last.length += run.length;
    else all.push({ ...run });
    return all;
  }, []);
}

describe("a pile on the screen of a 1280x720 window", () => {
  it("is looked at from the furthest that the game goes", () => {
    expect(pixelsPerTile(camera, VIEW.height)).toBeCloseTo(52.7, 1);
  });

  it.each(PILES)("$name: each of the first dishes adds a step, whichever way it faces", (pile) => {
    for (const [name, yaw] of FACINGS) {
      const each = steps(pile, yaw);
      expect(Math.min(...each), `${pile.name}, ${name}: ${each.join(" ")}`).toBeGreaterThanOrEqual(
        pile.step,
      );
    }
  });

  it.each(PILES)(
    "$name: a bright rim under a dark line for each dish below the top one",
    (pile) => {
      // In the sink a dish has two thirds of its size.
      const least = pile.step < 1.5 ? 0.35 : 0.5;
      for (const [name, yaw] of FACINGS) {
        for (let n = 2; n <= Math.min(COUNTED, pile.most); n += 1) {
          const seen = runs(pile, yaw, n);
          // Going up, the wall of the lowest bowl is dark; a plate starts with its rim.
          if (seen[0]?.bright === false) seen.shift();
          for (let i = 0; i < n - 1; i += 1) {
            const [rim, line] = [seen[2 * i], seen[2 * i + 1]];
            const what = `${pile.name}, ${name}, dish ${i + 1} of ${n}`;
            expect(rim?.length, `${what}: rim`).toBeGreaterThanOrEqual(least);
            expect(line?.length, `${what}: line`).toBeGreaterThanOrEqual(least);
          }
        }
      }
    },
  );

  it.each(PILES)(
    "$name: a pile of all that a stage has hides no more than a third of the head of a chef behind it",
    (pile) => {
      // The carried pile is in front of its own chef, at the height of the hands.
      if (pile.key === "item:dirty-stack") return;
      for (const [name, yaw] of FACINGS) {
        const model = place(pile.key, yaw);
        setStackCounts(
          model,
          pile.kind === "plate" ? { plates: 7, bowls: 0 } : { plates: 5, bowls: 4 },
        );
        const mesh = model.getObjectByName("stack");
        if (!(mesh instanceof Mesh)) throw new Error("no pile");
        model.updateMatrixWorld(true);
        const points = mesh.geometry.getAttribute("position");
        let reach = -Infinity;
        for (let i = 0; i < points.count; i += 1)
          reach = Math.max(
            reach,
            screenY(new Vector3().fromBufferAttribute(points, i).applyMatrix4(mesh.matrixWorld)),
          );
        const chef = (y: number) => screenY(new Vector3(8.5, y, 5.5 - CHEF.behind));
        const hidden = (reach - chef(CHEF.chin)) / (chef(CHEF.crown) - chef(CHEF.chin));
        expect(hidden, `${pile.name}, ${name}`).toBeLessThan(0.35);
      }
    },
  );
});
