import { InstancedMesh, Matrix4, MeshBasicMaterial, type BufferGeometry } from "three";
import { bakeParts } from "../../geometry.js";
import type { RendererKit } from "../../kit.js";
import { markDynamic } from "../../meta.js";
import { QUALITY_PRESETS } from "../../scene/quality.js";
import { PALETTE } from "../../style/palette.js";
import type { LevelLayout } from "../../types.js";
import { POT, potX } from "./scenery-parts.js";

/** The stall pot's steam: soft puffs rising from the broth, growing, then shrinking away. */
export const STEAM = {
  count: 6,
  /** Seconds a puff takes from the broth to the top of its rise. */
  period: 3.6,
  rise: 1.1,
  radius: 0.24,
  /** The time a still frame is taken at (reduced motion): the puffs spread up the column. */
  stillTime: 0.6,
} as const;

export interface SteamRig {
  readonly mesh: InstancedMesh;
  /** Writes the puffs for `time` seconds. Allocates nothing. */
  pose(time: number): void;
  /** Per frame: off at low quality, held at `stillTime` under reduced motion, rising otherwise. */
  update(time: number): void;
}

function puffGeometry(kit: RendererKit): BufferGeometry {
  return kit.geometries.get("env:night-market|steam-puff", () =>
    bakeParts([
      {
        shape: { kind: "sphere", radius: 1, widthSegments: 7, heightSegments: 5 },
        color: PALETTE.steam,
      },
    ]),
  );
}

/** One InstancedMesh of puffs over the pot, on the translucent material, marked dynamic. */
export function createSteam(kit: RendererKit, layout: LevelLayout): SteamRig {
  const mesh = new InstancedMesh(
    puffGeometry(kit),
    // Unlit: steam is pale in the dark market too (a lit puff would go grey-brown). Its own material, instanced only.
    kit.materials.custom(
      "night-market-steam",
      () =>
        new MeshBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.5,
          depthWrite: false,
          toneMapped: false,
        }),
    ),
    STEAM.count,
  );
  mesh.name = "env-steam";
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  // The puffs move and shrink: no culling sphere to keep up to date.
  mesh.frustumCulled = false;
  markDynamic(mesh);
  const matrix = new Matrix4();
  const x = potX(layout);
  const top = POT.stand + 0.27 * POT.scale;
  const pose = (time: number): void => {
    for (let i = 0; i < STEAM.count; i += 1) {
      const f = (time / STEAM.period + i / STEAM.count) % 1;
      // A puff swells quickly, then thins out as it climbs: it never pops, it ends at size 0 at the top.
      const size = STEAM.radius * (0.45 + 0.9 * f) * Math.sqrt(1 - f * f);
      const drift = 0.08 * Math.sin(i * 2.4 + f * 5);
      matrix.makeScale(size, size, size);
      matrix.setPosition(
        x + drift,
        top + 0.12 + STEAM.rise * f,
        POT.z + 0.06 * Math.cos(i * 1.7 + f * 4),
      );
      mesh.setMatrixAt(i, matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  let heldStill = false;
  const update = (time: number): void => {
    const visible = QUALITY_PRESETS[kit.quality].particleScale >= 0.5;
    mesh.visible = visible;
    if (!visible) return;
    if (kit.reducedMotion) {
      if (!heldStill) pose(STEAM.stillTime);
      heldStill = true;
      return;
    }
    heldStill = false;
    pose(time);
  };
  pose(kit.reducedMotion ? STEAM.stillTime : kit.time.value);
  heldStill = kit.reducedMotion;
  return { mesh, pose, update };
}
