import { formatGalleryParams, type GalleryParams } from "../params";
import type { GalleryPreset } from "./types";

/**
 * The one way to write a preset: the query always names the view and always carries `t` (0 unless given), so a
 * screenshot is frozen and reproducible. Size defaults to 1600 x 900.
 */
export function preset(
  viewName: string,
  presetName: string,
  params: Partial<GalleryParams>,
  size: { readonly width: number; readonly height: number } = { width: 1600, height: 900 },
): GalleryPreset {
  return {
    name: presetName,
    params: formatGalleryParams(
      { ...params, view: viewName, t: params.t ?? 0 },
      { always: ["view", "t"] },
    ),
    width: size.width,
    height: size.height,
  };
}
