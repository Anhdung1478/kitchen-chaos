import {
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  type BufferGeometry,
  type Material,
  type Object3D,
} from "three";
import { bakeParts, type PartSpec } from "../../geometry.js";
import type { RendererKit } from "../../kit.js";
import { instancedMaterial } from "../../materials.js";
import { markDynamic, setModelMeta } from "../../meta.js";
import type { ModelContext } from "../../registry.js";
import { lighten, darken } from "../../stations/shared.js";
import { PALETTE, THEMES } from "../../style/palette.js";
import type { LevelLayout } from "../../types.js";
import { apronGround } from "../apron-ground.js";
import { layoutFromAscii } from "../ascii-layout.js";
import { LEVEL_FIXTURES } from "../fixtures.js";
import {
  BACKDROP,
  awningBoardParts,
  backAwningParts,
  backdropParts,
  glowParts,
  puddleParts,
  sideProps,
  windowPlacements,
} from "./scenery-parts.js";
import {
  backPoleParts,
  cableParts,
  createBulbs,
  frontPoleParts,
  strandLines,
} from "./string-lights.js";
import { roofParts, wallBlocks } from "./stall-roofs.js";
import { createSteam } from "./steam.js";

const theme = THEMES["night-market"];

/** The time the bulbs hold their steady pattern at (low quality, reduced motion). */
const TWINKLE_STILL_TIME = 1.7;

/** The paper lanterns: hanging string length, sway amplitude and speed. */
export const LANTERN = {
  count: 6,
  string: 0.3,
  radius: 0.16,
  height: 0.3,
  swayAmplitude: 0.05,
  swaySpeed: 1.3,
} as const;

function layer(
  kit: RendererKit,
  layout: LevelLayout,
  name: string,
  material: Material,
  parts: () => readonly PartSpec[],
): Mesh {
  const id = `env:night-market|${layout.width}x${layout.height}|${name}`;
  const mesh = new Mesh(
    kit.geometries.get(id, () => bakeParts(parts())),
    material,
  );
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

/** A lantern hangs from its origin: the string, a cap, the paper lathe and a cap below. */
function lanternGeometry(kit: RendererKit): BufferGeometry {
  return kit.geometries.get("env:night-market|lantern", () => {
    const top = -LANTERN.string;
    const bottom = top - LANTERN.height;
    const cap = (y: number): PartSpec => ({
      shape: {
        kind: "cylinder",
        radiusTop: 0.07,
        radiusBottom: 0.07,
        height: 0.03,
        radialSegments: 8,
      },
      color: PALETTE.ink,
      position: [0, y, 0],
    });
    const mid = (top + bottom) / 2;
    return bakeParts([
      {
        shape: {
          kind: "cylinder",
          radiusTop: 0.006,
          radiusBottom: 0.006,
          height: LANTERN.string,
          radialSegments: 4,
        },
        color: PALETTE.ink,
        position: [0, top / 2, 0],
      },
      cap(top - 0.015),
      cap(bottom + 0.015),
      {
        shape: {
          kind: "lathe",
          points: [
            [0.07, bottom + 0.03],
            [0.14, bottom + 0.07],
            [LANTERN.radius, mid],
            [0.14, top - 0.07],
            [0.07, top - 0.03],
          ],
          segments: 12,
        },
        color: theme.accentA,
        gradient: { axis: "y", from: darken(theme.accentA, 0.15), to: lighten(theme.accentA, 0.2) },
      },
    ]);
  });
}

/** Six lanterns on the side strands, three each: marked dynamic, swaying in `sway`. */
function createLanterns(kit: RendererKit, layout: LevelLayout): Mesh[] {
  const geometry = lanternGeometry(kit);
  const lines = strandLines(layout);
  const sides = [lines[2], lines[3]];
  const lanterns: Mesh[] = [];
  for (const line of sides) {
    for (const index of [4, 8, 12]) {
      const point = line?.[index];
      if (point === undefined) continue;
      const lantern = new Mesh(geometry, kit.materials.unlit);
      lantern.name = "env-lantern";
      lantern.position.set(point[0], point[1], point[2]);
      lantern.castShadow = false;
      markDynamic(lantern);
      lanterns.push(lantern);
    }
  }
  return lanterns;
}

function windows(kit: RendererKit, layout: LevelLayout): InstancedMesh {
  const [w, h] = BACKDROP.windowSize;
  const geometry = kit.geometries.get("env:night-market|pane", () =>
    bakeParts([
      {
        shape: { kind: "roundedBox", size: [w, h, 0.02], radius: 0.005, segments: 1 },
        color: PALETTE.glow,
      },
    ]),
  );
  const placements = windowPlacements(layout);
  const mesh = new InstancedMesh(
    geometry,
    instancedMaterial(kit.materials, kit.materials.unlit),
    placements.length,
  );
  mesh.name = "env-windows";
  const m = new Matrix4();
  placements.forEach(([x, y, z], i) => mesh.setMatrixAt(i, m.makeTranslation(x, y, z)));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

/**
 * The Night Market around the play area: asphalt apron with five puddles and three manhole covers; striped awnings
 * over the back row and canopies on wall blocks inside the grid; poles, cables and twinkling bulbs of the string lights with six swaying paper lanterns; three
 * lit stalls and a skyline of windowed buildings behind the back wall; a moon; stools, crates and a glowing stall pot
 * outside the grid, with a puff of steam over it. The bulbs, lanterns and steam are live (updated through the kit); everything else is baked by material.
 */
export function createNightMarketEnv(ctx: ModelContext): Object3D {
  const { kit } = ctx;
  const fixture = LEVEL_FIXTURES["night-market"];
  const layout =
    ctx.variant.layout ?? layoutFromAscii("night-market", fixture.rows, fixture.crates);
  const matte = kit.materials.matte;
  const root = new Group();
  root.name = ctx.key;
  const bulbs = createBulbs(kit, layout);
  markDynamic(bulbs.mesh);
  const lanterns = createLanterns(kit, layout);
  const steam = createSteam(kit, layout);
  root.add(
    apronGround(kit, layout),
    layer(kit, layout, "env-puddles", kit.materials.liquid, () => puddleParts(layout)),
    // Awnings and cables hang at y >= 1.4; the back poles and the backing board lie in the wall row or behind it;
    // the front poles stand in front of it; so no mesh box reaches into the play area.
    layer(kit, layout, "env-awnings", matte, () => [
      ...backAwningParts(layout),
      ...cableParts(layout),
    ]),
    // The back poles, the backing board and the skyline share one draw: all of it lies in the wall row or behind it.
    layer(kit, layout, "env-backdrop", matte, () => [
      ...backPoleParts(layout),
      ...awningBoardParts(layout),
      ...backdropParts(layout),
    ]),
    layer(kit, layout, "env-front-poles", matte, () => frontPoleParts(layout)),
    // One mesh a canopy, so that each lies over its own wall block only; the level builder merges them.
    ...wallBlocks(layout).map((b, i) =>
      layer(kit, layout, `env-roof-${b.x}-${b.y}-${b.width}x${b.height}`, matte, () =>
        roofParts(b, i),
      ),
    ),
    layer(kit, layout, "env-props", matte, () => sideProps(layout)),
    layer(kit, layout, "env-glow", kit.materials.unlit, () => glowParts(layout)),
    windows(kit, layout),
    bulbs.mesh,
    steam.mesh,
    ...lanterns,
  );
  // The twinkle holds one steady pattern at low quality and under reduced motion; the lanterns stop at rest under
  // reduced motion only. Each is written once when it goes still, and again when it starts moving.
  let twinkleStill = false;
  let swayStill = false;
  const untrack = kit.own({
    update() {
      const time = kit.time.value;
      const reduced = kit.reducedMotion;
      if (reduced || kit.quality === "low") {
        if (!twinkleStill) bulbs.twinkle(TWINKLE_STILL_TIME);
        twinkleStill = true;
      } else {
        twinkleStill = false;
        bulbs.twinkle(time);
      }
      if (reduced) {
        if (!swayStill) for (const lantern of lanterns) lantern.rotation.z = 0;
        swayStill = true;
      } else {
        swayStill = false;
        for (let i = 0; i < lanterns.length; i += 1) {
          const lantern = lanterns[i];
          if (lantern !== undefined) {
            lantern.rotation.z = LANTERN.swayAmplitude * Math.sin(time * LANTERN.swaySpeed + i);
          }
        }
      }
      steam.update(time);
    },
    dispose: () => undefined,
  });
  // The level view disposes its instanced meshes when it goes: stop updating then.
  bulbs.mesh.addEventListener("dispose", untrack);
  setModelMeta(root, {
    key: ctx.key,
    family: "env",
    blockout: false,
    anchors: {},
    footprint: [0, 0],
  });
  return root;
}
