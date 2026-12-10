let handler: (() => void) | null = null;

/** Registers the function that plays the UI click sound (null removes it). */
export function setUiSoundHandler(fn: (() => void) | null): void {
  handler = fn;
}

/** Plays the UI click sound; does nothing until a handler is registered. */
export function uiClick(): void {
  handler?.();
}
