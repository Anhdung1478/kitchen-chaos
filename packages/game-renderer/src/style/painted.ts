/** The colours of the painter's light that hand-painted models are finished with (`paint.ts`). */
export const PAINT_LIGHT = {
  /** What shadow keeps of a colour's linear red, green and blue: darker and warmer. */
  shadow: [0.5, 0.33, 0.27],
  /** The same for greens, which a warm shadow would turn olive: deeper and cooler. */
  greenShadow: [0.3, 0.5, 0.3],
  /** The colour of the light on what faces up. */
  warm: "#fff2cf",
} as const;
