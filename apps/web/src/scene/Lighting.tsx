import { createLightingRig, LEVEL_IDS, type LevelId } from "@kc/game-renderer";
import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import type { Box3 } from "three";
import { useRendererKit } from "./kit";

const isLevelId = (id: string): id is LevelId => (LEVEL_IDS as readonly string[]).includes(id);

/**
 * The renderer's lighting rig for the level: its lights in the scene, the scene background (and fog
 * when the rig has one), and the shadow camera fitted to the level's bounds. The rig follows the
 * kit's quality by itself; it is disposed on unmount.
 */
export function Lighting({ levelId, bounds }: { levelId: string; bounds: Box3 }): null {
  const kit = useRendererKit();
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const rig = createLightingRig(kit, isLevelId(levelId) ? levelId : "starter-kitchen");
    rig.fitShadow(bounds);
    scene.add(rig.root);
    scene.background = rig.background;
    scene.fog = rig.fog;
    return () => {
      if (scene.background === rig.background) scene.background = null;
      if (scene.fog === rig.fog) scene.fog = null;
      scene.remove(rig.root);
      rig.dispose();
    };
  }, [kit, scene, levelId, bounds]);
  return null;
}
