/**
 * The stroke font: every glyph is a handful of straight strokes on a 4 wide, 6 tall grid (cap height 6, baseline 0),
 * drawn as round-capped capsules. The shapes are this project's own design, written here as data: chamfered corners
 * stand in for curves, so a round letter is 2 to 4 straight strokes per bowl.
 */
/** x1, y1, x2, y2 in glyph units. */
export type Stroke = readonly [number, number, number, number];

/** Glyph units: the cell is 4 wide, 6 tall; the next cell starts 5 along. */
export const CELL_WIDTH = 4;
export const CAP_HEIGHT = 6;
export const GLYPH_ADVANCE = 5;
export const SPACE_ADVANCE = 3;
/** Thickness of a stroke, in glyph units. */
export const STROKE_THICKNESS = 0.9;
/** Distance between the baselines of two lines. Room for the tallest stack of marks above and a dot below. */
export const LINE_PITCH = 16;

/** Written as code points: the combining marks must never be typed into the source, where they would fuse with a quote. */
export const GRAVE = String.fromCodePoint(0x300);
export const ACUTE = String.fromCodePoint(0x301);
export const CIRCUMFLEX = String.fromCodePoint(0x302);
export const TILDE = String.fromCodePoint(0x303);
export const BREVE = String.fromCodePoint(0x306);
export const HOOK = String.fromCodePoint(0x309);
export const HORN = String.fromCodePoint(0x31b);
export const DOT_BELOW = String.fromCodePoint(0x323);
const D_STROKE = String.fromCodePoint(0x110);
const TIMES = String.fromCodePoint(0xd7);

type Point = readonly [number, number];

/** The strokes of a polyline: one stroke per segment. */
function line(...points: Point[]): Stroke[] {
  const strokes: Stroke[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1] as Point;
    const b = points[i] as Point;
    strokes.push([a[0], a[1], b[0], b[1]]);
  }
  return strokes;
}

/** A dot is a stroke too short to show its direction: a capsule that is only its two round caps. */
function dot(x: number, y: number): Stroke[] {
  return [[x, y, x, y + 0.2]];
}

const OCTAGON = line([1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0]);

const glyphs: Record<string, readonly Stroke[]> = {
  A: [...line([0, 0], [0, 4], [1.2, 6], [2.8, 6], [4, 4], [4, 0]), ...line([0, 2.6], [4, 2.6])],
  B: [
    ...line([0, 0], [0, 6], [3, 6], [4, 5], [4, 4], [3, 3], [0, 3]),
    ...line([3, 3], [4, 2], [4, 1], [3, 0], [0, 0]),
  ],
  C: line([4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1]),
  D: line([0, 0], [0, 6], [2.5, 6], [4, 4.5], [4, 1.5], [2.5, 0], [0, 0]),
  E: [...line([4, 6], [0, 6], [0, 0], [4, 0]), ...line([0, 3], [3, 3])],
  F: [...line([4, 6], [0, 6], [0, 0]), ...line([0, 3], [3, 3])],
  G: [...line([4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1], [4, 3], [2.2, 3])],
  H: [...line([0, 0], [0, 6]), ...line([4, 0], [4, 6]), ...line([0, 3], [4, 3])],
  I: [...line([0.5, 6], [3.5, 6]), ...line([0.5, 0], [3.5, 0]), ...line([2, 0], [2, 6])],
  J: line([4, 6], [4, 1], [3, 0], [1, 0], [0, 1]),
  K: [...line([0, 0], [0, 6]), ...line([0, 3], [4, 6]), ...line([0.8, 3.6], [4, 0])],
  L: line([0, 6], [0, 0], [4, 0]),
  M: line([0, 0], [0, 6], [2, 3.4], [4, 6], [4, 0]),
  N: line([0, 0], [0, 6], [4, 0], [4, 6]),
  O: OCTAGON,
  P: line([0, 0], [0, 6], [3, 6], [4, 5], [4, 4], [3, 3], [0, 3]),
  Q: [...OCTAGON, ...line([2.4, 1.6], [4, 0])],
  R: [...line([0, 0], [0, 6], [3, 6], [4, 5], [4, 4], [3, 3], [0, 3]), ...line([2, 3], [4, 0])],
  S: line(
    [4, 5],
    [3, 6],
    [1, 6],
    [0, 5],
    [0, 4],
    [1, 3],
    [3, 3],
    [4, 2],
    [4, 1],
    [3, 0],
    [1, 0],
    [0, 1],
  ),
  T: [...line([0, 6], [4, 6]), ...line([2, 6], [2, 0])],
  U: line([0, 6], [0, 1], [1, 0], [3, 0], [4, 1], [4, 6]),
  V: line([0, 6], [2, 0], [4, 6]),
  W: line([0, 6], [1, 0], [2, 3], [3, 0], [4, 6]),
  X: [...line([0, 6], [4, 0]), ...line([4, 6], [0, 0])],
  Y: [...line([0, 6], [2, 3], [4, 6]), ...line([2, 3], [2, 0])],
  Z: line([0, 6], [4, 6], [0, 0], [4, 0]),
  "0": OCTAGON,
  "1": [...line([0.4, 4.6], [2, 6], [2, 0]), ...line([0.4, 0], [3.6, 0])],
  "2": line([0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [0, 0], [4, 0]),
  "3": [
    ...line([0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3], [1.5, 3]),
    ...line([3, 3], [4, 2], [4, 1], [3, 0], [1, 0], [0, 1]),
  ],
  "4": line([3, 0], [3, 6], [0, 2], [4, 2]),
  "5": line([4, 6], [0, 6], [0, 3.2], [3, 3.2], [4, 2.2], [4, 1], [3, 0], [1, 0], [0, 1]),
  "6": line([4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3]),
  "7": line([0, 6], [4, 6], [1.5, 0]),
  "8": [
    ...line([1, 3], [0, 4], [0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [3, 3], [1, 3]),
    ...line([1, 3], [0, 2], [0, 1], [1, 0], [3, 0], [4, 1], [4, 2], [3, 3]),
  ],
  "9": line([0, 1], [1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [1, 6], [0, 5], [0, 4], [1, 3], [4, 3]),
  "+": [...line([0.5, 3], [3.5, 3]), ...line([2, 1.5], [2, 4.5])],
  "-": line([0.5, 3], [3.5, 3]),
  [TIMES]: [...line([0.8, 1.6], [3.2, 4.4]), ...line([0.8, 4.4], [3.2, 1.6])],
  "!": [...line([2, 6], [2, 2]), ...dot(2, 0)],
  "?": [...line([0, 5], [1, 6], [3, 6], [4, 5], [4, 4], [2, 2.8], [2, 2]), ...dot(2, 0)],
  ".": dot(2, 0),
  ",": line([2, 0.6], [1, -1.2]),
  ":": [...dot(2, 0.6), ...dot(2, 3.8)],
  // D with its stem moved in, so the bar can cross it.
  [D_STROKE]: [
    ...line([1, 0], [1, 6], [2.8, 6], [4, 4.5], [4, 1.5], [2.8, 0], [1, 0]),
    ...line([0, 3], [2.6, 3]),
  ],
};

/**
 * The letters are drawn on the full 4 wide grid and narrowed about their centre by this, so that two neighbours (5
 * apart) keep a visible gap between their strokes (0.9 thick) instead of 0.1: 5 - 4 * 0.85 - 0.9 = 0.7.
 */
export const GLYPH_NARROWING = 0.85;

function narrowed(strokes: readonly Stroke[]): Stroke[] {
  const x = (value: number): number => 2 + (value - 2) * GLYPH_NARROWING;
  return strokes.map((s): Stroke => [x(s[0]), s[1], x(s[2]), s[3]]);
}

/** "0"-"9", "A"-"Z", "+", "-", "!", "?", ".", ",", ":", "Đ", and "×" (the combo sign). */
export const GLYPHS: Readonly<Record<string, readonly Stroke[]>> = Object.freeze(
  Object.fromEntries(Object.entries(glyphs).map(([key, strokes]) => [key, narrowed(strokes)])),
);

/**
 * Combining marks, drawn relative to a glyph cell (centred on x = 2). The above-marks sit in y 7.4 to 9.4: a little
 * taller and higher than the brief's 7 to 8.5, because at the size a pop-up is drawn the smaller marks fused with
 * the letter and with each other (see the gallery view "text").
 */
export const MARKS: Readonly<Record<string, readonly Stroke[]>> = Object.freeze({
  [GRAVE]: line([1, 9.4], [3, 7.5]),
  [ACUTE]: line([1, 7.5], [3, 9.4]),
  [CIRCUMFLEX]: line([0.5, 7.4], [2, 9.4], [3.5, 7.4]),
  [TILDE]: line([0.4, 7.8], [1.2, 9.4], [2.8, 7.9], [3.6, 9.5]),
  [BREVE]: line([0.5, 9.4], [1.2, 7.7], [2.8, 7.7], [3.5, 9.4]),
  [HOOK]: line([1, 9.5], [2.8, 9.5], [2.8, 8.5], [2, 7.6]),
  // Attaches to the top right of O and U, rising above the cap line.
  [HORN]: line([3.1, 5], [4, 6], [4, 7.6]),
  [DOT_BELOW]: dot(2, -1.7),
});

/** The marks that sit above the letter, lowest first: a vowel's shape mark, then its tone mark. */
export const ABOVE_MARK_ORDER: readonly string[] = [CIRCUMFLEX, BREVE, GRAVE, ACUTE, HOOK, TILDE];
/** Each further above-mark sits this much higher than the one below it. */
export const MARK_STACK_STEP = 2.9;
