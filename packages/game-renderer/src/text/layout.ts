import { warnInDevelopment } from "../overlays/dev-warning";
import {
  ABOVE_MARK_ORDER,
  DOT_BELOW,
  HORN,
  GLYPHS,
  GLYPH_ADVANCE,
  LINE_PITCH,
  MARKS,
  MARK_STACK_STEP,
  SPACE_ADVANCE,
  type Stroke,
} from "./glyphs";

export interface StrokeTextLayout {
  /** In glyph units, centred on (0, 0): x by the advance box and the strokes, y by the strokes. */
  readonly strokes: readonly Stroke[];
  readonly width: number;
  readonly height: number;
  /** Characters outside the font that were drawn as "?" (or, for a stray combining mark, dropped). */
  readonly unknown: number;
}

/**
 * Where the layout writes: preallocated, reused for every string. `data` holds x1, y1, x2, y2 for `count` strokes.
 */
export interface StrokeBuffer {
  readonly data: Float64Array;
  readonly capacity: number;
  count: number;
  width: number;
  height: number;
  unknown: number;
  /** True when the text did not fit: it was cut after the last whole glyph that did. */
  truncated: boolean;
}

export function createStrokeBuffer(capacity: number): StrokeBuffer {
  return {
    data: new Float64Array(capacity * 4),
    capacity,
    count: 0,
    width: 0,
    height: 0,
    unknown: 0,
    truncated: false,
  };
}

/** The most strokes one character can need: a glyph, a shape mark, a tone mark and a horn or dot. */
export const MAX_GLYPH_STROKES = 24;

// Mark bits, in the order of the combining code points.
const MARK_BITS = new Map<number, number>([
  [0x300, 1],
  [0x301, 2],
  [0x302, 4],
  [0x303, 8],
  [0x306, 16],
  [0x309, 32],
  [0x31b, 64],
  [0x323, 128],
]);
const COMBINING_FIRST = 0x300;
const COMBINING_LAST = 0x36f;
const HORN_BIT = 64;
const DOT_BELOW_BIT = 128;
const QUESTION = 0x3f;

const KIND_GLYPH = 0;
const KIND_MARK = 1;
const KIND_SPACE = 2;
const KIND_NEWLINE = 3;
const KIND_UNKNOWN = 4;

interface CharClass {
  readonly kind: number;
  /** Glyph: the upper-case base letter. */
  readonly base: number;
  /** Glyph: the marks it carries. Mark: its bit (0 for a combining mark the font lacks). */
  readonly mask: number;
}

const UNKNOWN: CharClass = { kind: KIND_UNKNOWN, base: QUESTION, mask: 0 };
const SPACE: CharClass = { kind: KIND_SPACE, base: 0, mask: 0 };
const NEWLINE: CharClass = { kind: KIND_NEWLINE, base: 0, mask: 0 };

/**
 * Both caches are filled the first time a character is seen and only read afterwards: that is what keeps laying out
 * text free of allocation (no normalising, upper-casing or array building per character once warmed up). Only
 * recognised characters are kept, and only up to the bound; anything else is classified again each time, so a stream
 * of unique junk characters can never make a later valid letter draw as "?".
 */
const CACHE_LIMIT = 2048;
/** Unknown characters are remembered too (a stray "@" every frame must not allocate), in a small set of their own. */
const UNKNOWN_LIMIT = 256;
const classes = new Map<number, CharClass>();
const unknowns = new Set<number>();
const runs = new Map<number, Float64Array>();

function addStrokes(out: number[], strokes: readonly Stroke[], dy: number): void {
  for (const s of strokes) out.push(s[0], s[1] + dy, s[2], s[3] + dy);
}

/** The strokes of one letter with its marks. Same marks in any order give the same strokes. */
function composeRun(base: number, mask: number): Float64Array {
  const key = base * 256 + mask;
  const cached = runs.get(key);
  if (cached !== undefined) return cached;
  const flat: number[] = [];
  addStrokes(flat, GLYPHS[String.fromCodePoint(base)] ?? [], 0);
  let level = 0;
  for (const mark of ABOVE_MARK_ORDER) {
    const bit = MARK_BITS.get(mark.codePointAt(0) ?? 0) ?? 0;
    if ((mask & bit) === 0) continue;
    addStrokes(flat, MARKS[mark] ?? [], level * MARK_STACK_STEP);
    level += 1;
  }
  if ((mask & HORN_BIT) !== 0) addStrokes(flat, MARKS[HORN] ?? [], 0);
  if ((mask & DOT_BELOW_BIT) !== 0) addStrokes(flat, MARKS[DOT_BELOW] ?? [], 0);
  const run = Float64Array.from(flat);
  if (runs.size < CACHE_LIMIT) runs.set(key, run);
  return run;
}

function classify(codePoint: number): CharClass {
  if (codePoint === 0x0a) return NEWLINE;
  if (codePoint === 0x20 || codePoint === 0x09 || codePoint === 0xa0) return SPACE;
  if (codePoint >= COMBINING_FIRST && codePoint <= COMBINING_LAST) {
    return { kind: KIND_MARK, base: 0, mask: MARK_BITS.get(codePoint) ?? 0 };
  }
  // The minus sign and the dashes draw as the hyphen.
  if (codePoint === 0x2212 || codePoint === 0x2013 || codePoint === 0x2014) {
    return { kind: KIND_GLYPH, base: 0x2d, mask: 0 };
  }
  const upper = String.fromCodePoint(codePoint).toLocaleUpperCase("vi").normalize("NFD");
  let base = -1;
  let mask = 0;
  for (const character of upper) {
    const point = character.codePointAt(0) ?? 0;
    const bit = MARK_BITS.get(point);
    if (base < 0 && bit === undefined) base = point;
    else if (bit !== undefined && base >= 0) mask |= bit;
    else return UNKNOWN;
  }
  if (base < 0 || GLYPHS[String.fromCodePoint(base)] === undefined) return UNKNOWN;
  return { kind: KIND_GLYPH, base, mask };
}

function classOf(codePoint: number): CharClass {
  const cached = classes.get(codePoint);
  if (cached !== undefined) return cached;
  if (unknowns.has(codePoint)) return UNKNOWN;
  const made = classify(codePoint);
  if (made === UNKNOWN) {
    if (unknowns.size < UNKNOWN_LIMIT) unknowns.add(codePoint);
  } else if (classes.size < CACHE_LIMIT) {
    classes.set(codePoint, made);
  }
  return made;
}

let warnedUnknown = false;
/** Test hook: lets the one-time warning fire again. Not exported from the package. */
export function resetUnknownGlyphWarning(): void {
  warnedUnknown = false;
}

// The state of the string being laid out, module-level so the loop makes no closures.
let penX = 0;
let lineIndex = 0;
let lineStart = 0;
let pendingBase = -1;
let pendingMask = 0;
let widestLine = 0;

function flush(out: StrokeBuffer): void {
  if (pendingBase < 0) return;
  const run = composeRun(pendingBase, pendingMask);
  const strokes = run.length / 4;
  if (out.count + strokes > out.capacity) {
    out.truncated = true;
  } else {
    const dy = -lineIndex * LINE_PITCH;
    let at = out.count * 4;
    for (let i = 0; i < run.length; i += 4) {
      out.data[at] = (run[i] ?? 0) + penX;
      out.data[at + 1] = (run[i + 1] ?? 0) + dy;
      out.data[at + 2] = (run[i + 2] ?? 0) + penX;
      out.data[at + 3] = (run[i + 3] ?? 0) + dy;
      at += 4;
    }
    out.count += strokes;
  }
  penX += GLYPH_ADVANCE;
  pendingBase = -1;
  pendingMask = 0;
}

function endLine(out: StrokeBuffer): void {
  flush(out);
  const width = Math.max(penX - (GLYPH_ADVANCE - 4), 0);
  const shift = -width / 2;
  for (let i = lineStart * 4; i < out.count * 4; i += 2) out.data[i] = (out.data[i] ?? 0) + shift;
  widestLine = Math.max(widestLine, width);
  lineStart = out.count;
  penX = 0;
}

/**
 * Lays `text` out into `out`: upper-cased (Vietnamese rules), decomposed so that precomposed and decomposed input give
 * the same strokes, one line per "\n" (lines `LINE_PITCH` apart, each centred), the whole centred on (0, 0). A
 * character the font lacks draws as "?" and is counted. Allocates nothing once its characters have been seen.
 */
export function writeStrokeText(text: string, out: StrokeBuffer): void {
  out.count = 0;
  out.unknown = 0;
  out.truncated = false;
  penX = 0;
  lineIndex = 0;
  lineStart = 0;
  pendingBase = -1;
  pendingMask = 0;
  widestLine = 0;
  for (let i = 0; i < text.length;) {
    const codePoint = text.codePointAt(i) ?? 0;
    i += codePoint > 0xffff ? 2 : 1;
    const kind = classOf(codePoint);
    if (kind.kind === KIND_MARK) {
      if (pendingBase >= 0 && kind.mask !== 0) pendingMask |= kind.mask;
      else out.unknown += 1; // a mark with nothing to sit on, or one the font lacks: dropped
    } else if (kind.kind === KIND_GLYPH) {
      flush(out);
      pendingBase = kind.base;
      pendingMask = kind.mask;
    } else if (kind.kind === KIND_SPACE) {
      flush(out);
      penX += SPACE_ADVANCE;
    } else if (kind.kind === KIND_NEWLINE) {
      endLine(out);
      lineIndex += 1;
    } else {
      flush(out);
      pendingBase = kind.base;
      out.unknown += 1;
    }
  }
  endLine(out);
  if (out.unknown > 0 && !warnedUnknown) {
    warnedUnknown = true;
    warnInDevelopment(
      `text uses a character the stroke font lacks: drawn as "?" (first seen in "${text.slice(0, 24)}")`,
    );
  }

  let minX = -widestLine / 2;
  let maxX = widestLine / 2;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < out.count * 4; i += 2) {
    const x = out.data[i] ?? 0;
    const y = out.data[i + 1] ?? 0;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (out.count === 0) {
    out.width = 0;
    out.height = 0;
    return;
  }
  const shiftX = -(minX + maxX) / 2;
  const shiftY = -(minY + maxY) / 2;
  for (let i = 0; i < out.count * 4; i += 2) {
    out.data[i] = (out.data[i] ?? 0) + shiftX;
    out.data[i + 1] = (out.data[i + 1] ?? 0) + shiftY;
  }
  out.width = maxX - minX;
  out.height = maxY - minY;
}

const DEFAULT_LENGTH = 64;

/**
 * The same layout as a plain value, for tests and tools (it allocates; the game's text goes through writeStrokeText).
 */
export function layoutStrokeText(text: string): StrokeTextLayout {
  const out = createStrokeBuffer(Math.max(DEFAULT_LENGTH, text.length * MAX_GLYPH_STROKES));
  writeStrokeText(text, out);
  const strokes: Stroke[] = [];
  for (let i = 0; i < out.count; i += 1) {
    strokes.push([
      out.data[i * 4] ?? 0,
      out.data[i * 4 + 1] ?? 0,
      out.data[i * 4 + 2] ?? 0,
      out.data[i * 4 + 3] ?? 0,
    ]);
  }
  return { strokes, width: out.width, height: out.height, unknown: out.unknown };
}
