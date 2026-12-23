/** How the pictures are drawn. Shared by the drawing page and the fingerprints. */

/** The quality the models are built at. */
export const PICTURE_KIT = "low";
/** Each picture is drawn this many times larger and scaled down, for smooth edges. */
export const SUPERSAMPLE = 4;
/** Of the sheets, 0 to 1. */
export const WEBP_QUALITY = 0.9;

/** The eggshell edge round every food picture, like a sticker's. */
export const STICKER = { colour: "#f6ead4", /** Of the cell. */ width: 0.03 } as const;
/** How much of its cell a food picture fills on its longest side, sticker edge included. */
export const FOOD_FILL = 0.9;

/** The kitchens behind the menus: out of focus, so that they never compete with what is on them. */
export const BACKDROP = {
  width: 1280,
  height: 720,
  /** Drawn on every side and cut off after the blur. */
  bleed: 24,
  blur: 7,
  saturation: 1.25,
  webpQuality: 0.8,
  /**
   * Per chapter: how the camera frames the kitchen (see fitGameCamera), how much of the chapter's
   * own light is left at night, the tint of its sky, haze and water, and how strong the lamps are
   * (a pale kitchen needs less of both than a dark one).
   */
  kitchens: {
    "starter-kitchen": {
      fit: { margin: 0, hudTop: 0.03, hudBottom: 0.01 },
      own: 0.2,
      air: "#2a2233",
      lamps: 0.22,
    },
    "night-market": {
      fit: { margin: 0.4, hudTop: 0.16, hudBottom: 0.04 },
      own: 0.32,
      air: "#8a86a8",
      lamps: 0.55,
    },
    "floating-restaurant": {
      fit: { margin: 0.4, hudTop: 0.1, hudBottom: 0.04 },
      own: 0.14,
      air: "#2c3350",
      lamps: 0.38,
    },
    "busy-street": {
      fit: { margin: 0.4, hudTop: 0.1, hudBottom: 0.04 },
      own: 0.22,
      air: "#4d4a6e",
      lamps: 0.4,
    },
    "sky-balloons": {
      fit: { margin: 0.4, hudTop: 0.1, hudBottom: 0.04 },
      own: 0.24,
      air: "#6a70a8",
      lamps: 0.3,
    },
    "volcano-rim": {
      fit: { margin: 0.4, hudTop: 0.1, hudBottom: 0.04 },
      own: 0.18,
      air: "#462238",
      lamps: 0.3,
    },
  },
  /** The colour of what is left of the chapter's own light. */
  moon: "#d6d0ea",
  lamps: {
    lantern: { colour: 0xffb37a, strength: 14, disc: 0.3 },
    window: { colour: 0xffcf96, strength: 7, disc: 0 },
    fire: { colour: 0xff8a4d, strength: 5, disc: 0 },
    reach: 6,
    discColour: 0xffa24d,
    discOpacity: 0.6,
  },
} as const;
