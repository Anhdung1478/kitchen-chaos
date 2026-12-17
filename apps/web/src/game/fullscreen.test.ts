import { describe, expect, it, vi } from "vitest";
import { isFullscreen, onFullscreenChange, toggleFullscreen } from "./fullscreen";

function fakeDoc(on: boolean) {
  const listeners = new Map<string, () => void>();
  const doc = {
    fullscreenElement: on ? {} : null,
    documentElement: { requestFullscreen: vi.fn(() => Promise.resolve()) },
    exitFullscreen: vi.fn(() => Promise.resolve()),
    addEventListener: vi.fn((type: string, cb: () => void) => listeners.set(type, cb)),
    removeEventListener: vi.fn((type: string) => listeners.delete(type)),
  };
  return { doc: doc as unknown as Document, raw: doc, listeners };
}

describe("fullscreen", () => {
  it("requests fullscreen when off and exits when on", async () => {
    const off = fakeDoc(false);
    expect(isFullscreen(off.doc)).toBe(false);
    await toggleFullscreen(off.doc);
    expect(off.raw.documentElement.requestFullscreen).toHaveBeenCalledTimes(1);
    expect(off.raw.exitFullscreen).not.toHaveBeenCalled();

    const on = fakeDoc(true);
    expect(isFullscreen(on.doc)).toBe(true);
    await toggleFullscreen(on.doc);
    expect(on.raw.exitFullscreen).toHaveBeenCalledTimes(1);
    expect(on.raw.documentElement.requestFullscreen).not.toHaveBeenCalled();
  });

  it("reports changes until unsubscribed", () => {
    const f = fakeDoc(false);
    const cb = vi.fn();
    const off = onFullscreenChange(f.doc, cb);
    f.raw.fullscreenElement = {} as never;
    f.listeners.get("fullscreenchange")?.();
    expect(cb).toHaveBeenCalledWith(true);
    off();
    expect(f.listeners.has("fullscreenchange")).toBe(false);
  });
});
