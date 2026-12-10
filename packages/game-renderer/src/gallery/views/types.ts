import type { Box3, OrthographicCamera, Scene, Vector3 } from "three";
import type { RendererKit } from "../../kit";
import type { GalleryParams } from "../params";

export interface GalleryContext {
  kit: RendererKit;
  /** Already holds the lighting rig. Add the view's content to it. */
  scene: Scene;
  /**
   * Not fitted yet when `build` runs, but its frustum already has the canvas aspect:
   * `(right - left) / (top - bottom)` is the width over the height of the canvas, for views that lay out to fit it.
   */
  camera: OrthographicCamera;
  params: GalleryParams;
  /** An HTML caption at a world position (the page projects it). */
  addLabel(text: string, world: Vector3, options?: { readonly blockout?: boolean }): void;
}

export interface GalleryPreset {
  /** Unique across all views; it is the file name of the screenshot. */
  name: string;
  /** The whole query string, including `view=` for any view but the grid, e.g. "?family=chef&px=90&t=0". */
  params: string;
  width: number;
  height: number;
}

export interface GalleryView {
  /** Value of the `view` query parameter. */
  name: string;
  presets: readonly GalleryPreset[];
  /** Adds the content to ctx.scene and returns its bounds, which the page frames. */
  build(ctx: GalleryContext): Promise<Box3>;
}
