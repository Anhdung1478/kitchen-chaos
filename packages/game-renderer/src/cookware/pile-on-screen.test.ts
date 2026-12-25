import { Box3, Mesh, OrthographicCamera, Raycaster, Vector2, Vector3, type Object3D } from "three";
import { afterAll, describe, expect, it } from "vitest";
import type { ContainerId, ModelKey } from "../keys";
import { createRendererKit } from "../kit";
import { fitGameCamera, pixelsPerTile } from "../scene/camera";
import { DIMENSIONS } from "../style/proportions";
import { bowlRimGeometry, plateRimGeometry } from "./containers";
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
  /** The least by which the foot of each further dish rises, in pixels. */
  readonly step: number;
  /** The least of a rim, and of the line over it, that counts as seen, in pixels: half of one if not given. */
  readonly seen?: number;
  /** Where the station stands before its own pile: in how many of the columns each dish is still seen at the least. */
  readonly behind?: Partial<Record<(typeof FACINGS)[number][0], number>>;
  /** The most of the pile that the station's own parts hide in any column, in pixels: nothing if not given. */
  readonly hidden?: Partial<Record<(typeof FACINGS)[number][0], number>>;
}
const PILES: readonly Pile[] = [
  {
    name: "clean plates",
    key: "station:plate-stack",
    kind: "plate",
    most: 10,
    step: 2,
    // The bar of the frame crosses the pile.
    behind: { north: 3 },
    hidden: { north: 1.75 },
  },
  { name: "clean bowls", key: "station:bowl-stack", kind: "bowl", most: 8, step: 2 },
  { name: "plates on the rack", key: "station:dish-rack", kind: "plate", most: 10, step: 2 },
  {
    name: "bowls on the rack",
    key: "station:dish-rack",
    kind: "bowl",
    most: 8,
    step: 2,
    hidden: { north: 1 },
  },
  {
    name: "dirty plates",
    key: "station:dirty-return",
    kind: "plate",
    most: 10,
    step: 2,
    hidden: { north: 0.5 },
  },
  { name: "dirty bowls", key: "station:dirty-return", kind: "bowl", most: 8, step: 2 },
  { name: "carried plates", key: "item:dirty-stack", kind: "plate", most: 10, step: 2 },
  { name: "carried bowls", key: "item:dirty-stack", kind: "bowl", most: 8, step: 2 },
  // Drawn at two thirds of their size, to go into the basin. Its edge hides the lowest plate, and most of the second
  // one, from the south and the north: there a pile is told from a single plate from the fourth plate on. From the north the faucet
  // stands before the middle of the pile as well, and hides it there from top to bottom.
  {
    name: "plates in the sink",
    key: "station:sink",
    kind: "plate",
    most: 6,
    step: 1.3,
    seen: 0.25,
    behind: { south: 0, east: 3, north: 0, west: 2 },
    hidden: { south: 4.25, east: 1.5, north: 23, west: 1.75 },
  },
  {
    name: "bowls in the sink",
    key: "station:sink",
    kind: "bowl",
    most: 4,
    step: 1.3,
    seen: 0.25,
    behind: { north: 6 },
    hidden: { south: 0.25, north: 20 },
  },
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

/** The screen is felt out in steps of a quarter of a pixel, up through each of these columns: parts of the half width. */
const PER_PIXEL = 4;
const COLUMNS = [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6];

/** Every mesh of a station that is drawn, the pile among them. */
function drawn(model: Object3D): Mesh[] {
  const meshes: Mesh[] = [];
  model.traverseVisible((o) => {
    if (o instanceof Mesh) meshes.push(o);
  });
  return meshes;
}

/**
 * For each dish below the top one, in how many of the columns a player sees both its bright rim and the dark line over
 * it, with all that the station itself puts in front of the pile.
 */
function seenDishes(pile: Pile, yaw: number, count: number): number[] {
  const least = pile.seen ?? 0.5;
  const model = place(pile.key, yaw);
  setStackCounts(model, only(pile.kind, count - 1));
  const top = stackPoint(model, pile.kind);
  setStackCounts(model, only(pile.kind, count));
  const stack = model.getObjectByName("stack");
  if (!(stack instanceof Mesh) || top === null) throw new Error("no pile");
  model.updateMatrixWorld(true);
  const colors = stack.geometry.getAttribute("color");
  const dirty = stack.material === kit.materials.matte;
  const rim = pile.kind === "plate" ? plateRimGeometry(kit, dirty) : bowlRimGeometry(kit, dirty);
  const corners = rim.getAttribute("position").count;
  const meshes = drawn(model);
  const ray = new Raycaster();
  const middle = top.clone().project(camera);
  const scale = stack.getWorldScale(new Vector3()).x;
  const half = (pile.kind === "plate" ? 0.335 : 0.269) * scale * (2 / (camera.right - camera.left));
  const seen = Array.from({ length: count - 1 }, () => 0);
  for (const column of COLUMNS) {
    const lengths = seen.map(() => ({ bright: 0, dark: 0 }));
    for (let y = screenY(top) - 35; y <= screenY(top); y += 1 / PER_PIXEL) {
      ray.setFromCamera(new Vector2(middle.x + column * half, (2 * y) / VIEW.height), camera);
      const hit = ray.intersectObjects(meshes, false)[0];
      if (hit?.object !== stack || !hit.face) continue;
      const { a } = hit.face;
      // The dishes lie in the pile from the bottom up, all but the top one as a rim.
      const dish = lengths[Math.floor(a / corners)];
      if (dish === undefined) continue;
      const bright = colors.getX(a) + colors.getY(a) + colors.getZ(a) > 1;
      dish[bright ? "bright" : "dark"] += 1 / PER_PIXEL;
    }
    lengths.forEach(({ bright, dark }, i) => {
      if (bright >= least && dark >= least) seen[i] = (seen[i] ?? 0) + 1;
    });
  }
  return seen;
}

/** The most of a pile of three that the station's own parts hide in any column, in pixels. */
function hiddenPixels(pile: Pile, yaw: number): number {
  const model = place(pile.key, yaw);
  setStackCounts(model, only(pile.kind, 3));
  model.updateMatrixWorld(true);
  const stack = model.getObjectByName("stack");
  const top = stackPoint(model, pile.kind);
  if (!(stack instanceof Mesh) || top === null) throw new Error("no pile");
  const meshes = drawn(model);
  const ray = new Raycaster();
  const middle = top.clone().project(camera);
  const scale = stack.getWorldScale(new Vector3()).x;
  const half = (pile.kind === "plate" ? 0.335 : 0.269) * scale * (2 / (camera.right - camera.left));
  const hidden = COLUMNS.map((column) => {
    let pixels = 0;
    for (let y = screenY(top) - 35; y <= screenY(top) + 20; y += 1 / PER_PIXEL) {
      ray.setFromCamera(new Vector2(middle.x + column * half, (2 * y) / VIEW.height), camera);
      if (ray.intersectObject(stack, false).length === 0) continue;
      if (ray.intersectObjects(meshes, false)[0]?.object !== stack) pixels += 1 / PER_PIXEL;
    }
    return pixels;
  });
  return Math.max(...hidden);
}

describe("a pile on the screen of a 1280x720 window", () => {
  it("is looked at from the furthest that the game goes", () => {
    expect(pixelsPerTile(camera, VIEW.height)).toBeCloseTo(52.7, 1);
  });

  it.each(PILES)(
    "$name: the foot of each further dish rises by the step, whichever way the station faces",
    (pile) => {
      for (const [name, yaw] of FACINGS) {
        const each = steps(pile, yaw);
        expect(
          Math.min(...each),
          `${pile.name}, ${name}: ${each.join(" ")}`,
        ).toBeGreaterThanOrEqual(pile.step);
      }
    },
  );

  it.each(PILES)(
    "$name: a rim and a line are seen of each dish below the top one, past the station's own parts",
    (pile) => {
      for (const [name, yaw] of FACINGS) {
        const least = pile.behind?.[name] ?? COLUMNS.length;
        for (let n = 2; n <= Math.min(COUNTED, pile.most); n += 1) {
          const seen = seenDishes(pile, yaw, n);
          const what = `${pile.name}, ${name}, ${n}: columns ${seen.join(" ")}`;
          expect(Math.min(...seen), what).toBeGreaterThanOrEqual(least);
        }
      }
    },
  );

  it.each(PILES)(
    "$name: the station's own parts hide no more of the pile than is said here",
    (pile) => {
      for (const [name, yaw] of FACINGS)
        expect(hiddenPixels(pile, yaw), `${pile.name}, ${name}`).toBeLessThanOrEqual(
          pile.hidden?.[name] ?? 0,
        );
    },
  );

  it("shows three plates of a pile of five in the sink, whichever way it faces", () => {
    const pile = PILES.find((p) => p.name === "plates in the sink");
    if (pile === undefined) throw new Error("no sink");
    for (const [name, yaw] of FACINGS) {
      const majority = seenDishes(pile, yaw, 5).filter((columns) => columns > COLUMNS.length / 2);
      expect(majority.length + 1, name).toBeGreaterThanOrEqual(3);
    }
  });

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
