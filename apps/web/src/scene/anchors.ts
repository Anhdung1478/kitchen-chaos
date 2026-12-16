// World-anchored DOM labels: each label element is registered with a function giving its world
// point; once per frame the scene projects every point through the camera and writes the element's
// transform and visibility directly (no React state per frame).
import type { Camera } from "three";
import { Vector3 } from "three";
import { hudLayoutFor } from "../ui/hudLayout";

interface Entry {
  readonly el: HTMLElement;
  readonly world: (out: Vector3) => boolean;
  x: number;
  y: number;
  shown: boolean | null;
}

const point = new Vector3();

function show(e: Entry, shown: boolean): void {
  if (e.shown === shown) return;
  e.shown = shown;
  e.el.style.visibility = shown ? "visible" : "hidden";
}

export class AnchorRegistry {
  private readonly entries = new Map<string, Entry>();

  get size(): number {
    return this.entries.size;
  }

  /**
   * Follows `world` with `el` from the next projection. `world` writes the point and returns false
   * to hide the label. The returned function unregisters (only this registration: an id registered
   * again since then is kept).
   */
  register(id: string, el: HTMLElement, world: (out: Vector3) => boolean): () => void {
    const entry: Entry = { el, world, x: Number.NaN, y: Number.NaN, shown: null };
    this.entries.set(id, entry);
    return () => {
      if (this.entries.get(id) === entry) this.entries.delete(id);
    };
  }

  /**
   * Places every label at its projected point (CSS pixels of a viewport of `size`), hidden when
   * world() says so, off-screen, or behind the top or bottom HUD band. The transform is an
   * important inline declaration so the reduced-motion rule (`transform: none !important`) leaves
   * it alone.
   */
  project(camera: Camera, size: { width: number; height: number }): void {
    if (this.entries.size === 0) return;
    camera.updateMatrixWorld();
    const { width, height } = size;
    // The same bands the camera fit keeps clear for this window size (ui/hudLayout.ts).
    const layout = hudLayoutFor(size);
    const top = layout.band;
    const bottom = height - layout.bottom;
    for (const e of this.entries.values()) {
      if (!e.world(point)) {
        show(e, false);
        continue;
      }
      point.project(camera);
      const sx = Math.round(((point.x + 1) / 2) * width);
      const sy = Math.round(((1 - point.y) / 2) * height);
      const visible =
        point.z >= -1 && point.z <= 1 && sx >= 0 && sx <= width && sy >= top && sy <= bottom;
      if (visible && (sx !== e.x || sy !== e.y)) {
        e.x = sx;
        e.y = sy;
        e.el.style.setProperty("transform", `translate3d(${sx}px, ${sy}px, 0px)`, "important");
      }
      show(e, visible);
    }
  }

  /** Forgets every label (a new match generation). */
  clear(): void {
    this.entries.clear();
  }
}

/** The app's one registry: WorldLabels registers, the scene projects. */
export const anchors = new AnchorRegistry();
