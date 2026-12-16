import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ACUTE,
  BREVE,
  CIRCUMFLEX,
  DOT_BELOW,
  GLYPHS,
  GLYPH_ADVANCE,
  GRAVE,
  HOOK,
  HORN,
  LINE_PITCH,
  MARKS,
  STROKE_THICKNESS,
  TILDE,
  type Stroke,
} from "./glyphs";
import { createStrokeBuffer, layoutStrokeText, writeStrokeText } from "./layout";

const strokesOf = (text: string): readonly Stroke[] => layoutStrokeText(text).strokes;
const maxY = (strokes: readonly Stroke[]): number =>
  Math.max(...strokes.flatMap((s) => [s[1], s[3]]));
const minY = (strokes: readonly Stroke[]): number =>
  Math.min(...strokes.flatMap((s) => [s[1], s[3]]));

describe("the font", () => {
  it("has the glyphs the brief names, each with strokes inside x 0..4 and y -2..9", () => {
    const names = [..."0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ+-!?.,:"].concat("Đ", "×");
    for (const name of names) expect(GLYPHS[name], name).toBeDefined();
    for (const [name, strokes] of Object.entries(GLYPHS)) {
      expect(strokes.length, name).toBeGreaterThan(0);
      for (const [x1, y1, x2, y2] of strokes) {
        for (const x of [x1, x2]) expect(x, name).toBeGreaterThanOrEqual(0);
        for (const x of [x1, x2]) expect(x, name).toBeLessThanOrEqual(4);
        for (const y of [y1, y2]) expect(y, name).toBeGreaterThanOrEqual(-2);
        for (const y of [y1, y2]) expect(y, name).toBeLessThanOrEqual(9);
      }
    }
  });

  it("has the eight combining marks", () => {
    expect(Object.keys(MARKS).map((m) => m.codePointAt(0))).toEqual(
      expect.arrayContaining([0x300, 0x301, 0x302, 0x303, 0x306, 0x309, 0x31b, 0x323]),
    );
    expect(Object.keys(MARKS)).toHaveLength(8);
    expect(GRAVE + ACUTE + CIRCUMFLEX + TILDE + BREVE + HOOK + HORN + DOT_BELOW).toHaveLength(8);
  });

  it("keeps glyphs from touching their neighbours", () => {
    // Stroke edges of two cells GLYPH_ADVANCE apart: the gap is positive for every glyph, horned ones included.
    for (const [name, strokes] of Object.entries(GLYPHS)) {
      const right = Math.max(...strokes.flatMap((s) => [s[0], s[2]]));
      const left = Math.min(...strokes.flatMap((s) => [s[0], s[2]]));
      expect(GLYPH_ADVANCE + left - right - STROKE_THICKNESS, name).toBeGreaterThan(0.5);
    }
  });
});

describe("layoutStrokeText", () => {
  it('lays "+32" out 3 x 5 - 1 wide with every stroke inside the bounds, centred on 0', () => {
    const layout = layoutStrokeText("+32");
    expect(layout.width).toBeCloseTo(14, 9);
    expect(layout.height).toBeCloseTo(6, 9);
    for (const [x1, y1, x2, y2] of layout.strokes) {
      for (const x of [x1, x2]) expect(Math.abs(x)).toBeLessThanOrEqual(layout.width / 2 + 1e-9);
      for (const y of [y1, y2]) expect(Math.abs(y)).toBeLessThanOrEqual(layout.height / 2 + 1e-9);
    }
    expect(layout.unknown).toBe(0);
  });

  it("puts the circumflex and the acute above the A, in the order of the decomposition", () => {
    const text = "NẤU!";
    const layout = layoutStrokeText(text);
    const plain = layoutStrokeText("NAU!");
    expect(layout.strokes.length).toBe(plain.strokes.length + MARKS[CIRCUMFLEX]!.length + 1);
    // The baseline is the lowest stroke: marks sit more than the cap height above it.
    const baseline = minY(layout.strokes);
    const above = layout.strokes.filter((s) => Math.min(s[1], s[3]) > baseline + 6);
    expect(above).toHaveLength(MARKS[CIRCUMFLEX]!.length + MARKS[ACUTE]!.length);
    const circumflex = above.slice(0, MARKS[CIRCUMFLEX]!.length);
    const acute = above.slice(MARKS[CIRCUMFLEX]!.length);
    expect(Math.max(...circumflex.map((s) => maxY([s])))).toBeLessThan(
      Math.min(...acute.map((s) => minY([s]))) + 0.5,
    );
    // The acute is the higher of the two, and both are over the A, which is the second glyph.
    expect(minY(acute)).toBeGreaterThan(minY(circumflex));
    const aCentre = GLYPH_ADVANCE * 1 + 2 - layout.width / 2;
    for (const s of [...circumflex, ...acute]) expect(Math.abs(s[0] - aCentre)).toBeLessThan(2.1);
  });

  it("lays out Đ without a question mark", () => {
    const d = layoutStrokeText("Đ");
    expect(d.unknown).toBe(0);
    expect(d.strokes).not.toEqual(layoutStrokeText("?").strokes);
    expect(layoutStrokeText("đ").strokes).toEqual(d.strokes);
  });

  it('lays "@" out as "?" without throwing, and counts it', () => {
    const at = layoutStrokeText("@");
    expect(at.strokes).toEqual(layoutStrokeText("?").strokes);
    expect(at.unknown).toBe(1);
    expect(layoutStrokeText("A@B@").unknown).toBe(2);
    expect(layoutStrokeText("\u{1F600}").unknown).toBe(1);
    expect(layoutStrokeText("").strokes).toEqual([]);
  });

  it("upper-cases, and draws the minus sign and the dashes as the hyphen", () => {
    expect(strokesOf("phở bò")).toEqual(strokesOf("PHỞ BÒ"));
    expect(strokesOf("−3")).toEqual(strokesOf("-3"));
    expect(strokesOf("x3")).toEqual(strokesOf("X3"));
    expect(layoutStrokeText("1 2").width).toBeCloseTo(GLYPH_ADVANCE * 2 + 3 - 1, 9);
  });

  it("gives precomposed and decomposed input the same strokes, whatever the order of the marks", () => {
    const words = [
      "Phở bò",
      "Bánh mì",
      "Cơm chiên",
      "Gỏi cuốn",
      "Cà ri",
      "Sẵn sàng",
      "Hết giờ",
      "NẤU Đại",
      "ấầẩẫậắằẳẵặếềểễệ",
      "ốồổỗộớờởỡợứừửữự",
    ];
    for (const word of words) {
      const composed = strokesOf(word.normalize("NFC"));
      expect(strokesOf(word.normalize("NFD")), word).toEqual(composed);
      expect(layoutStrokeText(word.normalize("NFD")).unknown, word).toBe(0);
    }
    // The order of marks on one letter does not matter: a + dot below + circumflex = a + circumflex + dot below.
    expect(strokesOf(`a${DOT_BELOW}${CIRCUMFLEX}`)).toEqual(
      strokesOf(`a${CIRCUMFLEX}${DOT_BELOW}`),
    );
    expect(strokesOf(`a${CIRCUMFLEX}${ACUTE}`)).toEqual(strokesOf(`a${ACUTE}${CIRCUMFLEX}`));
  });

  it("draws every Vietnamese vowel with every tone, upper and lower case", () => {
    const vowels = ["a", "ă", "â", "e", "ê", "i", "o", "ô", "ơ", "u", "ư", "y"];
    const tones = ["", GRAVE, ACUTE, TILDE, HOOK, DOT_BELOW];
    const seen = new Set<string>();
    for (const vowel of vowels) {
      for (const tone of tones) {
        for (const text of [vowel + tone, (vowel + tone).toLocaleUpperCase("vi")]) {
          const layout = layoutStrokeText(text);
          expect(layout.unknown, text).toBe(0);
          seen.add(JSON.stringify(layout.strokes));
        }
      }
    }
    // Lower and upper case draw the same, and no two different letters draw alike.
    expect(seen.size).toBe(vowels.length * tones.length);
  });

  it("keeps the tallest stack of marks inside the line height and clear of the line above", () => {
    const stacked = ["Ấ", "Ắ", "Ế", "Ố", "Ớ", "Ứ", "Ầ", "Ồ"];
    let top = -Infinity;
    for (const text of stacked) {
      const strokes = strokesOf(text);
      const baseline = minY(strokes);
      top = Math.max(top, maxY(strokes) - baseline);
    }
    // Above the baseline: up to the stack's top plus the stroke's radius. Below the line above's baseline: its dot.
    const radius = STROKE_THICKNESS / 2;
    const dotBelow = Math.abs(minY([...(MARKS[DOT_BELOW] ?? [])]));
    expect(top + radius).toBeLessThan(LINE_PITCH - dotBelow - radius);
    // Two lines: the dot of the upper line against the stack of the lower one.
    const two = layoutStrokeText("Ạ\nẤ").strokes;
    const upper = two.slice(0, strokesOf("Ạ").length);
    const lower = two.slice(upper.length);
    expect(upper.length).toBeGreaterThan(0);
    expect(minY(upper) - radius).toBeGreaterThan(maxY(lower) + radius);
    expect(layoutStrokeText("Ạ\nẤ").height).toBeCloseTo(maxY(two) - minY(two), 9);
  });

  it("draws the horn on O and U, and a stray combining mark is dropped and counted", () => {
    expect(strokesOf("ơ").length).toBe(strokesOf("O").length + MARKS[HORN]!.length);
    expect(strokesOf("ư").length).toBe(strokesOf("U").length + MARKS[HORN]!.length);
    expect(layoutStrokeText(`${ACUTE}A`).unknown).toBe(1);
    expect(strokesOf(`${ACUTE}A`)).toEqual(strokesOf("A"));
    expect(layoutStrokeText("Ä").unknown).toBe(1);
  });
});

describe("writeStrokeText", () => {
  it("cuts a text that does not fit after the last whole glyph, and says so", () => {
    const small = createStrokeBuffer(10);
    writeStrokeText("WWWWWWWW", small);
    expect(small.truncated).toBe(true);
    expect(small.count).toBeLessThanOrEqual(10);
    expect(small.count % strokesOf("W").length).toBe(0);
    writeStrokeText("I", small);
    expect(small.truncated).toBe(false);
  });

  it("allocates nothing for characters it has seen: no normalising, no upper-casing, no arrays", () => {
    const buffer = createStrokeBuffer(96);
    const text = "Phở bò +120 ×3 NẤU!";
    writeStrokeText(text, buffer);
    const normalize = vi.spyOn(String.prototype, "normalize");
    const upper = vi.spyOn(String.prototype, "toLocaleUpperCase");
    const typed = vi.fn();
    const original = globalThis.Float64Array;
    globalThis.Float64Array = new Proxy(original, {
      construct(target, args, newTarget) {
        typed();
        return Reflect.construct(target, args, newTarget) as object;
      },
    });
    try {
      for (let i = 0; i < 50; i += 1) writeStrokeText(text, buffer);
      writeStrokeText(text.normalize("NFD"), buffer);
    } finally {
      globalThis.Float64Array = original;
    }
    // The one NFD string above is made by the test itself, before the measured call: count only the layouts.
    expect(typed).not.toHaveBeenCalled();
    expect(upper).not.toHaveBeenCalled();
    expect(normalize).toHaveBeenCalledTimes(1);
  });
});

describe("the unknown-character warning", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it("is sent once, through the development warning helper", async () => {
    vi.resetModules();
    const { hostConsole } = await import("../host-console");
    const warn = vi.spyOn(hostConsole, "warn").mockImplementation(() => undefined);
    const { layoutStrokeText: layout } = await import("./layout");
    layout("A@B");
    layout("#");
    layout("fine");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain("stroke font");
  });
});

describe("the character cache", () => {
  afterEach(() => {
    vi.resetModules();
  });

  it("is not poisoned by junk: after thousands of unknown code points a new valid letter keeps its glyph", async () => {
    vi.resetModules();
    const { hostConsole } = await import("../host-console");
    vi.spyOn(hostConsole, "warn").mockImplementation(() => undefined);
    const fresh = await import("./layout");
    const junk = Array.from({ length: 5000 }, (_, i) => String.fromCodePoint(0x4e00 + i)).join("");
    fresh.layoutStrokeText(junk);
    fresh.layoutStrokeText(junk);
    const expected = fresh.layoutStrokeText("A").strokes;
    // Letters never seen before the junk, upper and lower case, plain and with marks.
    const afterJunk = fresh.layoutStrokeText("a").strokes;
    expect(afterJunk).toEqual(expected);
    expect(fresh.layoutStrokeText("ự").unknown).toBe(0);
    expect(fresh.layoutStrokeText("ự").strokes).toEqual(fresh.layoutStrokeText("Ự").strokes);
    expect(fresh.layoutStrokeText("ự").strokes).not.toEqual(fresh.layoutStrokeText("?").strokes);
    expect(fresh.layoutStrokeText("7").unknown).toBe(0);
    vi.restoreAllMocks();
  });
});

describe("all the Vietnamese letters, against the decomposition the test makes itself", () => {
  // Every precomposed Vietnamese letter: Latin Extended Additional's block, the Latin-1 and Latin Extended-A ones.
  const points: number[] = [];
  for (let p = 0x1ea0; p <= 0x1ef9; p += 1) points.push(p);
  for (const c of "àáâãèéêìíòóôõùúýÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚÝăĂđĐĩĨũŨơƠưƯ")
    points.push(c.codePointAt(0) ?? 0);
  const MARK_POINTS = [0x300, 0x301, 0x302, 0x303, 0x306, 0x309, 0x31b, 0x323];

  /** base letter and the set of marks, from the Unicode decomposition alone. */
  const decompose = (character: string): { base: string; marks: number[] } => {
    const parts = [...character.toLocaleUpperCase("vi").normalize("NFD")];
    return {
      base: parts[0] ?? "",
      marks: parts
        .slice(1)
        .map((c) => c.codePointAt(0) ?? 0)
        .sort((a, b) => a - b),
    };
  };

  it("covers the block: every letter decomposes into a base and only the eight marks the font has", () => {
    expect(points.length).toBeGreaterThanOrEqual(134);
    for (const p of points) {
      const { base, marks } = decompose(String.fromCodePoint(p));
      expect(base).toMatch(/^[A-Z\u0110]$/);
      for (const m of marks) expect(MARK_POINTS).toContain(m);
    }
  });

  it("draws each as its base letter plus the strokes of its marks, and alike for alike decompositions", () => {
    const byKey = new Map<string, string>();
    for (const p of points) {
      const character = String.fromCodePoint(p);
      const { base, marks } = decompose(character);
      const layout = layoutStrokeText(character);
      expect(layout.unknown, character).toBe(0);
      const markStrokes = marks.reduce(
        (sum, m) => sum + (MARKS[String.fromCodePoint(m)]?.length ?? Infinity),
        0,
      );
      expect(layout.strokes.length, character).toBe(
        (GLYPHS[base]?.length ?? Infinity) + markStrokes,
      );
      // Lower case draws as upper case, precomposed as decomposed.
      expect(layout.strokes, character).toEqual(
        layoutStrokeText(character.toLocaleUpperCase("vi")).strokes,
      );
      expect(layout.strokes, character).toEqual(
        layoutStrokeText(character.normalize("NFD")).strokes,
      );
      const key = `${base}|${marks.join(",")}`;
      const picture = JSON.stringify(layout.strokes);
      const seen = byKey.get(key);
      if (seen !== undefined) expect(picture, character).toBe(seen);
      byKey.set(key, picture);
    }
    // No two different decompositions draw the same picture.
    expect(new Set(byKey.values()).size).toBe(byKey.size);
  });
});
