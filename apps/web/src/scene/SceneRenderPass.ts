import { RenderPass } from "postprocessing";
import { withSceneToneMapping } from "./sceneToneMapping";

/**
 * Draws the scene into the composer's buffer with the tone mapping in its materials. A tone mapping
 * effect after the bloom would also map what the scene keeps out of it (`toneMapped: false`: lava,
 * flames, lamps, sky, water), which turns those pale and pink at High quality only.
 */
export class SceneRenderPass extends RenderPass {
  override render(...args: Parameters<RenderPass["render"]>): void {
    const [renderer, inputBuffer] = args;
    if (inputBuffer === null) super.render(...args);
    else withSceneToneMapping(renderer, inputBuffer, () => super.render(...args));
  }
}
