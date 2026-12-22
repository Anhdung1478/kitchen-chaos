import { createLightingRig, type LevelTheme, type LightingRig } from "@kc/game-renderer";
import { useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import type { Box3 } from "three";
import { useRendererKit } from "./kit";

/**
 * The renderer's lighting rig for the level's theme: its lights in the scene, the scene background (and fog
 * when the rig has one), restored on unmount. The rig exists from the theme alone, so it is in
 * place before the level is built; the shadow camera is fitted when the level's bounds arrive (null
 * until then) and again when they change, without making a new rig. The rig follows the kit's
 * quality by itself and is disposed on unmount.
 */
export function Lighting({ theme, bounds }: { theme: LevelTheme; bounds: Box3 | null }): null {
  const kit = useRendererKit();
  const scene = useThree((s) => s.scene);
  const rigRef = useRef<LightingRig | null>(null);
  useEffect(() => {
    const rig = createLightingRig(kit, theme);
    const previousBackground = scene.background;
    const previousFog = scene.fog;
    rigRef.current = rig;
    scene.add(rig.root);
    scene.background = rig.background;
    scene.fog = rig.fog;
    return () => {
      rigRef.current = null;
      if (scene.background === rig.background) scene.background = previousBackground;
      if (scene.fog === rig.fog) scene.fog = previousFog;
      scene.remove(rig.root);
      rig.dispose();
    };
  }, [kit, scene, theme]);
  // Declared after the rig's effect: it runs after it in the same commit, so the rig exists.
  useEffect(() => {
    if (bounds !== null) rigRef.current?.fitShadow(bounds);
  }, [kit, scene, theme, bounds]);
  return null;
}
