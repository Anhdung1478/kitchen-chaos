import type { ChapterDef } from "@kc/game-content";
import streetUrl from "../assets/pictures/kitchen-busy-street.webp";
import floatingUrl from "../assets/pictures/kitchen-floating-restaurant.webp";
import marketUrl from "../assets/pictures/kitchen-night-market.webp";
import skyUrl from "../assets/pictures/kitchen-sky-balloons.webp";
import starterUrl from "../assets/pictures/kitchen-starter-kitchen.webp";
import volcanoUrl from "../assets/pictures/kitchen-volcano-rim.webp";

type Chapter = ChapterDef["id"];

/** Each chapter's kitchen at work, sharp, drawn beforehand from the game's own models. */
export const KITCHEN_URLS: Readonly<Record<Chapter, string>> = {
  "starter-kitchen": starterUrl,
  "night-market": marketUrl,
  "floating-restaurant": floatingUrl,
  "busy-street": streetUrl,
  "sky-balloons": skyUrl,
  "volcano-rim": volcanoUrl,
};

/**
 * What of each picture a small round one shows, as a CSS background-position: what it is known by.
 * It follows the framing in pictures/kitchen-settings.ts: look at the six round pictures again after
 * a change there.
 */
export const KITCHEN_FOCUS: Readonly<Record<Chapter, string>> = {
  "starter-kitchen": "84% 55%",
  "night-market": "52% 45%",
  "floating-restaurant": "19% 85%",
  "busy-street": "12% 92%",
  "sky-balloons": "0% 74%",
  "volcano-rim": "59% 0%",
};

/** Held so that the browser keeps them: turning from chapter to chapter waits for nothing. */
let images: readonly HTMLImageElement[] = [];

/** Fetches the six pictures, the first time a lobby shows. */
export function loadKitchenPictures(): void {
  if (images.length > 0) return;
  images = Object.values(KITCHEN_URLS).map((url) => {
    const image = new Image();
    image.src = url;
    return image;
  });
}
