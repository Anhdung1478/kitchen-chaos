/** Fixed labels by `KeyboardEvent.code`. Space is not here: its word comes from the catalogue. */
const NAMED: Readonly<Record<string, string>> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  ShiftLeft: "Shift",
  ShiftRight: "Shift",
  ControlLeft: "Ctrl",
  ControlRight: "Ctrl",
  AltLeft: "Alt",
  AltRight: "Alt",
  Enter: "Enter",
  Backspace: "Backspace",
  Escape: "Esc",
};

/** Punctuation keys as printed on a US keyboard. */
const PUNCTUATION: Readonly<Record<string, string>> = {
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backquote: "`",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
  Backslash: "\\",
};

const LETTER = /^Key([A-Z])$/;
const DIGIT = /^Digit([0-9])$/;
const NUMPAD_DIGIT = /^Numpad([0-9])$/;

/**
 * A short label for a physical key. `spaceWord` is the catalogue's `keys.space` text. With a
 * layout map (from `loadLayoutMap`), letters, digits and punctuation show the character the
 * player's layout prints; without one they show the US-layout character.
 */
export function keyLabel(
  code: string,
  spaceWord: string,
  layout?: ReadonlyMap<string, string> | null,
): string {
  if (code === "Space") return spaceWord;
  const letter = LETTER.exec(code)?.[1];
  const digit = DIGIT.exec(code)?.[1];
  const punctuation = PUNCTUATION[code];
  const printed = letter ?? digit ?? punctuation;
  if (printed !== undefined) {
    const fromLayout = layout?.get(code)?.trim();
    return fromLayout ? fromLayout.toUpperCase() : printed;
  }
  const numpad = NUMPAD_DIGIT.exec(code)?.[1];
  if (numpad !== undefined) return `Num ${numpad}`;
  return NAMED[code] ?? (code === "" ? "?" : code);
}

interface KeyboardApi {
  getLayoutMap?: () => Promise<Iterable<readonly [string, string]>>;
}

/** The player's keyboard layout (`navigator.keyboard.getLayoutMap()`), or null where unavailable. */
export async function loadLayoutMap(): Promise<ReadonlyMap<string, string> | null> {
  const keyboard = (globalThis.navigator as { keyboard?: KeyboardApi } | undefined)?.keyboard;
  if (typeof keyboard?.getLayoutMap !== "function") return null;
  try {
    return new Map(await keyboard.getLayoutMap());
  } catch {
    return null;
  }
}
