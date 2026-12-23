import type { ChapterDef } from "@kc/game-content";
import { useState, useSyncExternalStore } from "react";
import streetUrl from "../assets/pictures/backdrop-busy-street.webp";
import floatingUrl from "../assets/pictures/backdrop-floating-restaurant.webp";
import marketUrl from "../assets/pictures/backdrop-night-market.webp";
import skyUrl from "../assets/pictures/backdrop-sky-balloons.webp";
import starterUrl from "../assets/pictures/backdrop-starter-kitchen.webp";
import volcanoUrl from "../assets/pictures/backdrop-volcano-rim.webp";
import { cx } from "./cx";
import styles from "./Backdrop.module.css";

type Chapter = ChapterDef["id"];

/**
 * The picture behind the menus, by chapter: one of the game's own kitchens, already out of focus and
 * darkened when it was drawn. A chapter without a picture shows the lit lacquer ground.
 */
export const BACKDROP_URLS: Readonly<Partial<Record<Chapter, string>>> = {
  "starter-kitchen": starterUrl,
  "night-market": marketUrl,
  "floating-restaurant": floatingUrl,
  "busy-street": streetUrl,
  "sky-balloons": skyUrl,
  "volcano-rim": volcanoUrl,
};

/** The brand picture: every screen that belongs to no chapter. */
const DEFAULT_CHAPTER: Chapter = "night-market";

/** The pictures the browser has, and those that will not come: neither is waited for. */
const settled = new Map<string, HTMLImageElement>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Fetches and unpacks the pictures. Called once, when the app starts, so that no screen waits for one. */
export function loadBackdrops(): void {
  for (const url of Object.values(BACKDROP_URLS)) {
    const image = new Image();
    image.src = url;
    const settle = () => {
      settled.set(url, image);
      for (const listener of [...listeners]) listener();
    };
    image.decode().then(settle, settle);
  }
}

/** Where text stands straight on the backdrop: across the top, or in a column at the left. */
type Ground = "top" | "left";

/**
 * A kitchen behind the whole window, under two gradients that keep the plates on it readable. When
 * the chapter changes on the same screen, the new picture fades in over the old one.
 */
export function Backdrop({
  chapter = DEFAULT_CHAPTER,
  strong = false,
  ground = null,
}: {
  chapter?: Chapter;
  /** The darker edge, for a screen that is one card in the middle (the results). */
  strong?: boolean;
  /** The dark ground for a screen with text on no plate. */
  ground?: Ground | null;
}) {
  const [shown, setShown] = useState<{ now: Chapter; before: Chapter | null }>({
    now: chapter,
    before: null,
  });
  if (shown.now !== chapter) setShown({ now: chapter, before: shown.now });
  const url = BACKDROP_URLS[chapter];
  const here = useSyncExternalStore(subscribe, () => url === undefined || settled.has(url));
  const layers = shown.before === null ? [shown.now] : [shown.before, shown.now];
  return (
    <div
      className={styles.backdrop}
      aria-hidden="true"
      data-testid="backdrop"
      data-chapter={chapter}
      data-waiting={here ? undefined : ""}
    >
      {layers.map((id) => {
        const url = BACKDROP_URLS[id];
        return (
          <div
            key={id}
            className={styles.picture}
            style={url === undefined ? undefined : { backgroundImage: `url("${url}")` }}
          />
        );
      })}
      <div className={strong ? styles.vignetteStrong : styles.vignette} />
      {ground === null ? null : (
        <div className={cx(styles.ground, styles[ground])} data-ground={ground} />
      )}
    </div>
  );
}
