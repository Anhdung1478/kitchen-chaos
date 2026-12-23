import { RENDER_SETTINGS } from "@kc/game-renderer";
import { LinearSRGBColorSpace, type ToneMapping, type WebGLRenderTarget } from "three";

/**
 * Runs `draw` so that what it draws (or compiles) into `target` is tone mapped by the scene's own
 * materials, as on the canvas, and stays linear light.
 *
 * three only does that for a target it takes for a headset's (`isXRRenderTarget`: WebGLPrograms and
 * WebGLRenderer, checked at r187); for any other the materials leave the tone mapping out.
 */
export function withSceneToneMapping(
  gl: { toneMapping: ToneMapping },
  target: WebGLRenderTarget,
  draw: () => void,
): void {
  const marked = target as WebGLRenderTarget & { isXRRenderTarget?: boolean };
  const { toneMapping } = gl;
  const { colorSpace } = target.texture;
  gl.toneMapping = RENDER_SETTINGS.toneMapping;
  marked.isXRRenderTarget = true;
  target.texture.colorSpace = LinearSRGBColorSpace;
  try {
    draw();
  } finally {
    gl.toneMapping = toneMapping;
    marked.isXRRenderTarget = false;
    target.texture.colorSpace = colorSpace;
  }
}
