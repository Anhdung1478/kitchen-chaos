import { Group, InstancedMesh, Matrix4, Mesh, type Object3D } from "three";
import type { RendererKit } from "../../kit.js";
import { instancedMaterial } from "../../materials.js";
import { createInstancePool, type ThemeMovers } from "../../scene/theme-movers.js";
import type { LevelLayout } from "../../types.js";
import { swellHalo } from "./cone.js";
import { EMBER_RADIUS } from "./hazards.js";
import { placeStones, stoneSpots } from "./stones.js";

const THEME = "volcano-rim";
/** The most of each that are drawn at once: a snapshot carries no more embers or fires. */
export const CAPACITY = 40;
/** The ember falls while its shadow grows from 1 - `share` to 1, from `height`, faster and faster. */
const FALL = { share: 0.4, height: 7 } as const;
/** The shadow lies over the light on the floor (0.004); its ring over its fill, which starts as a dot of `least`. */
const SHADOW = { ring: 0.014, fill: 0.012, least: 0.12 } as const;
/** The glow on the cone is 1 + `swell` times as large at full rumble. */
const GLOW = { swell: 1 } as const;

/** One of the shadow's two meshes, instanced: they grow apart from each other, which createInstancePool cannot do. */
function shadowLayer(kit: RendererKit, root: Group, name: string): InstancedMesh {
  const part = kit.registry.createSync("hazard:shadow", { theme: THEME }).getObjectByName(name);
  if (!(part instanceof Mesh) || Array.isArray(part.material)) throw new Error(`no ${name}`);
  const mesh = new InstancedMesh(
    part.geometry,
    instancedMaterial(kit.materials, part.material),
    CAPACITY,
  );
  mesh.name = name;
  mesh.count = 0;
  mesh.visible = false;
  // The copies move: no bounding sphere to keep up to date.
  mesh.frustumCulled = false;
  root.add(mesh);
  return mesh;
}

/** The shadows, the falling embers, the burnt tiles, the glow on the cone and the stones that hop. */
export function createVolcanoRimMovers(
  kit: RendererKit,
  layout: LevelLayout,
  env: Object3D,
): ThemeMovers {
  const root = new Group();
  const ring = shadowLayer(kit, root, "shadow-ring");
  const fill = shadowLayer(kit, root, "shadow-fill");
  const embers = createInstancePool(kit, root, "hazard:ember", THEME, CAPACITY);
  const fires = createInstancePool(kit, root, "hazard:floor-fire", THEME, CAPACITY);
  const glow = env.getObjectByName("cone-glow");
  const halos = env.getObjectByName("env-halos");
  const swell = halos instanceof InstancedMesh ? swellHalo(halos, layout) : null;
  const stones = env.getObjectByName("env-stones");
  const spots = stoneSpots(layout);
  const matrix = new Matrix4();
  let hopping = false;

  const hop = (rumble: number): void => {
    if (!(stones instanceof InstancedMesh)) return;
    // Reduced motion: the stones lie still; the glow, the banner and the sound tell of the rumble.
    const strength = kit.reducedMotion ? 0 : rumble;
    // At rest they are put down once, then left alone.
    if (strength > 0 || hopping) placeStones(stones, spots, strength, kit.time.value);
    hopping = strength > 0;
  };

  return {
    root,
    setEruption({ rumble, shadows, fires: burning }) {
      const marked = Math.min(shadows.length, CAPACITY);
      let falling = 0;
      for (let i = 0; i < marked; i += 1) {
        const mark = shadows[i];
        if (mark === undefined) continue;
        const x = mark.x + 0.5;
        const z = mark.y + 0.5;
        ring.setMatrixAt(i, matrix.makeTranslation(x, SHADOW.ring, z));
        const size = SHADOW.least + (1 - SHADOW.least) * mark.grown;
        matrix.makeScale(size, 1, size).setPosition(x, SHADOW.fill, z);
        fill.setMatrixAt(i, matrix);
        const fallen = 1 - (1 - mark.grown) / FALL.share;
        if (fallen < 0) continue;
        embers.set(falling, x, EMBER_RADIUS + FALL.height * (1 - fallen * fallen), z, 1);
        falling += 1;
      }
      ring.count = marked;
      ring.visible = marked > 0;
      ring.instanceMatrix.needsUpdate = true;
      fill.count = marked;
      fill.visible = marked > 0;
      fill.instanceMatrix.needsUpdate = true;
      embers.show(falling);
      for (let i = 0; i < burning.length; i += 1) {
        const fire = burning[i];
        if (fire !== undefined) fires.set(i, fire.x + 0.5, 0, fire.y + 0.5, 1);
      }
      fires.show(burning.length);
      glow?.scale.setScalar(1 + GLOW.swell * rumble);
      swell?.(1 + GLOW.swell * rumble);
      hop(rumble);
    },
  };
}
