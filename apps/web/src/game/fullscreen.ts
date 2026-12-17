export function isFullscreen(doc: Document): boolean {
  return doc.fullscreenElement !== null;
}

/** The browser allows this only from a click or key press, so it is never called on its own. */
export async function toggleFullscreen(doc: Document): Promise<void> {
  if (isFullscreen(doc)) await doc.exitFullscreen();
  else await doc.documentElement.requestFullscreen();
}

/** Calls `cb` whenever the page enters or leaves fullscreen (also when the player presses Esc or F11). */
export function onFullscreenChange(doc: Document, cb: (on: boolean) => void): () => void {
  const handler = () => cb(isFullscreen(doc));
  doc.addEventListener("fullscreenchange", handler);
  return () => doc.removeEventListener("fullscreenchange", handler);
}
