import { deepFreeze } from "./freeze";
import type { VehicleId } from "./schema";

/** The box of each vehicle seen from above, in tiles: `length` along its lane, `width` across it. */
export const VEHICLES: Readonly<Record<VehicleId, { length: number; width: number }>> = deepFreeze({
  van: { length: 1.9, width: 0.9 },
  scooter: { length: 1.3, width: 0.7 },
});
