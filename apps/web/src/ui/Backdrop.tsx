import type { ChapterDef } from "@kc/game-content";
import { useLayoutEffect, useState } from "react";
import floatingUrl from "../assets/pictures/backdrop-floating-restaurant.webp";
import marketUrl from "../assets/pictures/backdrop-night-market.webp";
import starterUrl from "../assets/pictures/backdrop-starter-kitchen.webp";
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
};

/** The brand picture: every screen that belongs to no chapter. */
const DEFAULT_CHAPTER: Chapter = "night-market";

/** The picture on the page now; while the next screen first renders, the one of the last screen. */
let standing: Chapter | null = null;

/** Where text stands straight on the backdrop: across the top, or in a column at the left. */
type Ground = "top" | "left";
/** The same for the ground: the one of the last screen fades out under the next. */
let standingGround: Ground | null = null;

/**
 * A kitchen behind the whole window, under two gradients that keep the plates on it readable. When
 * the chapter changes, on the same screen or with the next one, the new picture fades in over the old one.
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
  const [oldGround] = useState(() => (standingGround === ground ? null : standingGround));
  const [groundStood] = useState(() => ground !== null && standingGround === ground);
  const [shown, setShown] = useState<{ now: Chapter; before: Chapter | null }>(() => ({
    now: chapter,
    before: standing === chapter ? null : standing,
  }));
  if (shown.now !== chapter) setShown({ now: chapter, before: shown.now });
  useLayoutEffect(() => {
    standing = chapter;
    return () => {
      standing = null;
    };
  }, [chapter]);
  useLayoutEffect(() => {
    standingGround = ground;
    return () => {
      standingGround = null;
    };
  }, [ground]);
  const layers = shown.before === null ? [shown.now] : [shown.before, shown.now];
  return (
    <div
      className={styles.backdrop}
      aria-hidden="true"
      data-testid="backdrop"
      data-chapter={chapter}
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
      {oldGround === null ? null : (
        <div className={cx(styles.ground, styles.leaving, styles[oldGround])} />
      )}
      {ground === null ? null : (
        <div
          className={cx(styles.ground, groundStood && styles.stood, styles[ground])}
          data-ground={ground}
        />
      )}
    </div>
  );
}
