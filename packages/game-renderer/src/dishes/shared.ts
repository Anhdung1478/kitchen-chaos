/** The inside bottom of a plate: food stands on this (the plate's content anchors are at 0.025, its floor at 0.0225). */
export const PLATE_FLOOR = 0.022;
/**
 * Where the broth puddle of a soup sits: 0.015 lower and 0.05 wider than the bowl's liquid anchor (0.12, scale 1.1), so
 * the wall of the bowl hides the puddle's edge and the rim stands above the soup instead of a flat pie showing.
 */
export const BROTH_Y = 0.105;
export const BROTH_SCALE = 1.15;
/** The footprint every dish promises (half-extents): the plate with a little air round it. */
export const DISH_FOOTPRINT = [0.36, 0.36] as const;
