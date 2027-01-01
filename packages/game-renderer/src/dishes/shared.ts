/** The inside bottom of a plate: food stands on this (the plate's content anchors are at 0.025, its floor at 0.0225). */
export const PLATE_FLOOR = 0.022;
/** How high the broth stands in a bowl: full, a finger under the rim. */
export const BROTH_Y = 0.128;
/** The broth reaches into the wall of the bowl, so that its edge never shows. */
export const BROTH_RADIUS = 0.243;
/** The footprint every dish promises (half-extents): the plate with a little air round it. */
export const DISH_FOOTPRINT = [0.36, 0.36] as const;
