import type { Box3 } from "three";
import { fixtureLayoutOf } from "../../environments/fixtures";
import { buildLevel } from "../../environments/level-builder";
import type { CarPose, WalkerPose } from "../../types";
import { preset } from "./preset";
import type { GalleryContext, GalleryView } from "./types";

/** The Busy Street with people walking and cars driving, on the kit's clock. Choose it with `busy-street`. */
const VIEW = "busy-street";

function build(ctx: GalleryContext): Promise<Box3> {
  const layout = fixtureLayoutOf("busy-street");
  const level = buildLevel(ctx.kit, layout);
  ctx.scene.add(level.root);
  const { width, height } = layout;
  const looks = ["shopper", "porter", "tourist"] as const;

  const move = (): void => {
    const t = ctx.kit.time.value;
    const walkers: WalkerPose[] = looks.map((look, i) => {
      const walked = (t * 1.4 + i * 5) % width;
      return { look, x: walked, y: 7.5, angle: 0, walked };
    });
    const down = (t * 1.4) % height;
    walkers.push({ look: "shopper", x: 8.5, y: down, angle: Math.PI / 2, walked: down });
    level.setWalkers(walkers);
    const cars: CarPose[] = (layout.lanes ?? []).map((lane, i) => {
      const u = (t * 7 + i * 9) % (width + 4);
      return {
        vehicle: lane.vehicle,
        x: lane.direction === 1 ? u - 2 : width + 2 - u,
        y: lane.at + 0.5,
        angle: lane.direction === 1 ? 0 : Math.PI,
      };
    });
    level.setCars(cars);
    level.setCarWarnings((layout.lanes ?? []).map((_, i) => Math.floor(t / 2 + i) % 2 === 0));
  };
  move();
  ctx.kit.own({ update: move, dispose: () => undefined });

  ctx.scene.updateMatrixWorld(true);
  return Promise.resolve(level.bounds.clone());
}

const params = { theme: "busy-street", t: 1 } as const;

export const view: GalleryView = {
  name: VIEW,
  presets: [
    preset(VIEW, "busy-street-kitchen", { ...params, quality: "high" }),
    preset(VIEW, "busy-street-low", { ...params, quality: "low" }),
  ],
  build,
};
