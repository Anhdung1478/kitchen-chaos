import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import { useSettings } from "../state/settings";
import { useRendererKit } from "./kit";
import { applyQuality } from "./quality";

/**
 * Applies the account's graphics quality to the live canvas whenever it changes, without remounting.
 * R3F's `dpr` prop on the Canvas also sets the pixel ratio; both use min(devicePixelRatio, the
 * preset's maxPixelRatio), so they agree.
 */
export function QualityApplier(): null {
  const kit = useRendererKit();
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const quality = useSettings((s) => s.value.graphics.quality);
  useEffect(() => {
    applyQuality({ kit, renderer: gl, scene, devicePixelRatio: window.devicePixelRatio }, quality);
  }, [kit, gl, scene, quality]);
  return null;
}
