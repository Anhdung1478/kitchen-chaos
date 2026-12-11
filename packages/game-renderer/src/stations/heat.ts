import type { Object3D } from "three";

/**
 * Shows or hides the station's `heat` child (the stove's burner glow, the grill's glowing coals) or, on a sink, its
 * `water`. A no-op on anything else. Works on a station model or on the level's dynamic handle of one; allocation-free.
 */
export function setHeatActive(object: Object3D, active: boolean): void {
  const part = object.getObjectByName("heat") ?? object.getObjectByName("water");
  if (part !== undefined) part.visible = active;
}
