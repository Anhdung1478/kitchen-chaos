import {
  Box3,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type Camera,
} from "three";
import type { IngredientLook } from "../../keys";
import { PALETTE, SLOT_COLOR_HEX, THEMES } from "../../style/palette";
import { POPUP, createTextFx } from "../../text/text-fx";
import { createTextPool, type TextPool } from "../../text/text-pool";
import { preset } from "./preset";
import type { GalleryContext, GalleryPreset, GalleryView } from "./types";

const VIEW = "text";

type Scene = "sheet" | "vowels" | "lines" | "popups" | "countdown";

/**
 * The query has no key for "which scene", so it rides on `family` (as in the overlays view): chef = the glyph sheet,
 * ingredient = the Vietnamese vowels with marks, station = the sample lines, cookware = the pop-ups,
 * container = the countdown (its number or word in `looks`).
 */
const SCENE_OF_FAMILY: Readonly<Partial<Record<GalleryContext["params"]["family"], Scene>>> = {
  chef: "sheet",
  ingredient: "vowels",
  station: "lines",
  cookware: "popups",
  container: "countdown",
};
const FAMILY_OF_SCENE: Readonly<
  Record<Scene, "chef" | "ingredient" | "station" | "cookware" | "container">
> = {
  sheet: "chef",
  vowels: "ingredient",
  lines: "station",
  popups: "cookware",
  countdown: "container",
};

/** The countdown step rides on `looks`: raw = 3, chopped = 2, cooked = 1, burnt = "COOK!", cooked:fry = "NẤU!". */
const STEP_OF_LOOK: Readonly<Partial<Record<IngredientLook, string>>> = {
  raw: "3",
  chopped: "2",
  cooked: "1",
  burnt: "COOK!",
  "cooked:fry": "NẤU!",
  "cooked:boil": "SẴN SÀNG",
  "cooked:grill": "HẾT GIỜ",
};

function floor(ctx: GalleryContext, width: number, depth: number): Box3 {
  const theme = THEMES[ctx.params.theme];
  const tiles = new Group();
  const a = new MeshStandardMaterial({ color: theme.floorA, roughness: 1 });
  const b = new MeshStandardMaterial({ color: theme.floorB, roughness: 1 });
  const plane = new PlaneGeometry(1, 1);
  for (let ix = 0; ix < Math.ceil(width); ix += 1) {
    for (let iz = 0; iz < Math.ceil(depth); iz += 1) {
      const tile = new Mesh(plane, (ix + iz) % 2 === 0 ? a : b);
      tile.rotation.x = -Math.PI / 2;
      tile.position.set(ix - width / 2 + 0.5, 0, iz - depth / 2 + 0.5);
      tile.receiveShadow = true;
      tiles.add(tile);
    }
  }
  ctx.scene.add(tiles);
  tiles.updateMatrixWorld(true);
  return new Box3().setFromObject(tiles);
}

interface Row {
  readonly text: string;
  readonly cap: number;
  readonly color?: number;
  /** Rows with the same x form a column. */
  readonly x?: number;
}

/**
 * Static lines through the pool itself (the text effects have only pop-ups and the countdown): one text per row, the
 * rows `pitch` apart going down from the top, all facing the camera.
 */
function showRows(
  ctx: GalleryContext,
  rows: readonly Row[],
  pitch: number,
  top: number,
): { readonly pool: TextPool; readonly bottom: number } {
  // The camera looks down at an angle, so a vertical world distance shows shorter on screen: rows are spaced by their
  // own cap height times `pitch` (in cap heights, as seen from the front), divided by this.
  const squash = 0.6;
  const next = new Map<number, number>();
  const pool = createTextPool(ctx.kit);
  ctx.scene.add(pool.back, pool.front);
  const rotation = new Quaternion();
  ctx.kit.own({
    update(_dt, camera: Camera | null) {
      if (camera !== null) camera.getWorldQuaternion(rotation);
      pool.update(rotation);
    },
    dispose() {
      pool.dispose();
    },
  });
  for (const row of rows) {
    const slot = pool.open();
    const x = row.x ?? 0;
    const y = next.get(x) ?? top;
    pool.addLine(slot, row.text, row.cap, row.color ?? PALETTE.white, 0, 0);
    pool.setPose(slot, x, y, 0, 1, 0);
    next.set(x, y - (row.cap * pitch) / squash);
  }
  return { pool, bottom: Math.min(top, ...next.values()) };
}

/** The ground under text hung at `height`, so the floor is where the eye expects it. */
function content(width: number, top: number, bottom = 0): Box3 {
  return new Box3(new Vector3(-width / 2, Math.min(bottom, 0), -1), new Vector3(width / 2, top, 1));
}

const SHEET: readonly string[] = ["ABCDEFGHI", "JKLMNOPQR", "STUVWXYZ", "0123456789", "+-×!?.,:Đ"];
const VOWELS: readonly string[] = ["ẤẦẨẪẬ ẮẰẲẴẶ", "ẾỀỂỄỆ ỐỒỔỖỘ", "ỚỜỞỠỢ ỨỪỬỮỰ", "ÀÁẢÃẠ ƠƯ ÊÔÂĂ"];

async function sheet(ctx: GalleryContext): Promise<Box3> {
  const rows = SHEET.map((text) => ({ text, cap: 0.7, color: SLOT_COLOR_HEX.sun }));
  const { bottom } = showRows(ctx, rows, 1.9, 4.6);
  return floor(ctx, 10, 6).union(content(8, 5.4, bottom));
}

async function vowels(ctx: GalleryContext): Promise<Box3> {
  const rows = VOWELS.map((text) => ({ text, cap: 0.5, color: PALETTE.white }));
  const { bottom } = showRows(ctx, rows, 2.9, 7.4);
  return floor(ctx, 12, 7).union(content(10, 8.4, bottom));
}

/** What a player reads: the dish names and words at the pop-up size, the small combo size and the countdown size. */
const LINES: readonly string[] = ["Phở bò", "Bánh mì", "Cơm chiên", "Gỏi cuốn", "Cà ri"];
const WORDS: readonly string[] = ["Sẵn sàng", "Hết giờ", "Sữa ơ ư o u"];
const SCORES: readonly string[] = ["+120", "−30", "×3"];

async function lines(ctx: GalleryContext): Promise<Box3> {
  const rows: Row[] = [];
  // Left: the size of a pop-up's amount. Right: the size of its combo line.
  for (const [x, cap, color] of [
    [-2.4, POPUP.capHeight, SLOT_COLOR_HEX.sun],
    [2.4, POPUP.comboCapHeight, SLOT_COLOR_HEX.coral],
  ] as const) {
    for (const text of [...LINES, ...WORDS]) rows.push({ text, cap, color, x });
    rows.push({ text: SCORES.join("  "), cap, color, x });
  }
  const { bottom } = showRows(ctx, rows, 3.05, 3.7);
  return floor(ctx, 12, 9).union(content(8, 4.4, bottom));
}

async function popups(ctx: GalleryContext): Promise<Box3> {
  const fx = createTextFx(ctx.kit);
  ctx.scene.add(fx.root);
  fx.scorePopup({ x: -2.5, y: 0.8, z: 0 }, 32, { combo: 3 });
  fx.scorePopup({ x: 0, y: 0.8, z: 0 }, 120);
  fx.scorePopup({ x: 2.5, y: 0.8, z: 0 }, -30);
  // Two started together at one place: stacked, not on top of each other.
  fx.scorePopup({ x: 2.5, y: 0.2, z: 1.6 }, 50, { combo: 2 });
  fx.scorePopup({ x: 2.5, y: 0.2, z: 1.6 }, 70, { combo: 2 });
  if (ctx.params.onCounter) fx.countdown(3, { at: { x: 0, y: 2.6, z: -1.5 } });
  return floor(ctx, 10, 6).union(content(9, 4.6));
}

async function countdown(ctx: GalleryContext): Promise<Box3> {
  const fx = createTextFx(ctx.kit);
  ctx.scene.add(fx.root);
  const first = ctx.params.looks === "all" ? undefined : ctx.params.looks[0];
  const step = (first === undefined ? undefined : STEP_OF_LOOK[first]) ?? "3";
  const n = step === "3" || step === "2" || step === "1" ? (Number(step) as 3 | 2 | 1) : 0;
  fx.countdown(n, { at: { x: 0, y: 1.8, z: 0 }, word: step });
  return floor(ctx, 14, 6).union(content(13, 4));
}

const BUILDERS: Readonly<Record<Scene, (ctx: GalleryContext) => Promise<Box3>>> = {
  sheet,
  vowels,
  lines,
  popups,
  countdown,
};

async function build(ctx: GalleryContext): Promise<Box3> {
  return BUILDERS[SCENE_OF_FAMILY[ctx.params.family] ?? "sheet"](ctx);
}

const p = (
  name: string,
  scene: Scene,
  params: Parameters<typeof preset>[2],
  size?: Parameters<typeof preset>[3],
): GalleryPreset => preset(VIEW, name, { family: FAMILY_OF_SCENE[scene], ...params }, size);

/** Pixel-exact captures of the lines: the page is as small as the text, so nothing is scaled down when read. */
const TIGHT = { width: 760, height: 900 };

export const view: GalleryView = {
  name: VIEW,
  presets: [
    p("text", "popups", { t: 0.3, px: 90, onCounter: true }),
    p("text-popup-in", "popups", { t: 0.06, px: 120 }),
    p("text-popup-rise", "popups", { t: 0.5, px: 120 }),
    p("text-popup-out", "popups", { t: 1.0, px: 120 }),
    p("text-popup-night", "popups", { t: 0.5, px: 120, theme: "night-market" }),
    p("text-sheet", "sheet", { t: 0.1, px: 90 }),
    p("text-vowels", "vowels", { t: 0.1, px: 70 }),
    p("text-vowels-close", "vowels", { t: 0.1, px: 100 }),
    p("text-vowels-night", "vowels", { t: 0.1, px: 70, theme: "night-market" }),
    p("text-lines-starter", "lines", { t: 0.1, px: 80 }, TIGHT),
    p("text-lines-night", "lines", { t: 0.1, px: 80, theme: "night-market" }, TIGHT),
    p("text-lines-zoom", "lines", { t: 0.1, px: 160 }),
    p("text-lines-small", "lines", { t: 0.1, px: 50 }, TIGHT),
    p("text-countdown-3", "countdown", { t: 0.1, px: 60, looks: ["raw"] }),
    p("text-countdown-3-hold", "countdown", { t: 0.5, px: 60, looks: ["raw"] }),
    p("text-countdown-2", "countdown", { t: 0.3, px: 60, looks: ["chopped"] }),
    p("text-countdown-1", "countdown", { t: 0.3, px: 60, looks: ["cooked"] }),
    p("text-countdown-go", "countdown", { t: 0.4, px: 60, looks: ["burnt"] }),
    p("text-countdown-go-vi", "countdown", { t: 0.4, px: 60, looks: ["cooked:fry"] }),
    p("text-countdown-ready", "countdown", { t: 0.4, px: 60, looks: ["cooked:boil"] }),
    p("text-countdown-over", "countdown", {
      t: 0.4,
      px: 60,
      looks: ["cooked:grill"],
      theme: "night-market",
    }),
    p("text-countdown-go-night", "countdown", {
      t: 0.4,
      px: 60,
      looks: ["burnt"],
      theme: "night-market",
    }),
  ],
  build,
};
