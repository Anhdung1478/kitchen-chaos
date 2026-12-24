import type { CSSProperties } from "react";
import { useT } from "../i18n/useT";
import { cx } from "./cx";
import styles from "./StarRating.module.css";

const SIZES = { sm: 16, md: 32, lg: 56 } as const;
const STAR_POINTS =
  "12,2.5 14.9,8.9 21.8,9.6 16.6,14.2 18.1,21 12,17.5 5.9,21 7.4,14.2 2.2,9.6 9.1,8.9";
/** Twelve rays round the star, every other one shorter: the burst as it lands. */
const RAYS = Array.from({ length: 12 }, (_, i) => {
  const angle = (i * Math.PI) / 6;
  const at = (r: number) =>
    `${(12 + r * Math.sin(angle)).toFixed(2)} ${(12.5 - r * Math.cos(angle)).toFixed(2)}`;
  return `M${at(11.5)}L${at(i % 2 === 0 ? 19 : 16)}`;
}).join("");

export function StarRating({
  stars,
  size = "md",
  reveal,
  captions,
}: {
  stars: 0 | 1 | 2 | 3;
  size?: "sm" | "md" | "lg";
  /** The stars won come one by one, the first after so many milliseconds. Without it all are there. */
  reveal?: number;
  captions?: readonly [string, string, string];
}) {
  const t = useT();
  const px = SIZES[size];
  return (
    <div className={styles.root} role="img" aria-label={t("common.a11y.stars", { n: stars })}>
      {[0, 1, 2].map((i) => {
        const filled = i < stars;
        const won = filled && reveal !== undefined;
        return (
          <div
            key={i}
            className={cx(styles.item, won && styles.reveal)}
            style={{ "--star-index": i, "--reveal": `${reveal ?? 0}ms` } as CSSProperties}
          >
            {won ? (
              <svg
                className={cx(styles.star, styles.burst)}
                style={{ "--star-size": px } as CSSProperties}
                viewBox="0 0 24 24"
                aria-hidden="true"
                focusable="false"
              >
                <path d={RAYS} />
              </svg>
            ) : null}
            {/* The empty star that the won one lands on. */}
            {won ? (
              <svg
                className={cx(styles.star, styles.under)}
                style={{ "--star-size": px } as CSSProperties}
                viewBox="0 0 24 24"
                aria-hidden="true"
                focusable="false"
              >
                <polygon points={STAR_POINTS} />
              </svg>
            ) : null}
            <svg
              className={styles.star}
              style={{ "--star-size": px } as CSSProperties}
              width={px}
              height={px}
              viewBox="0 0 24 24"
              aria-hidden="true"
              focusable="false"
              data-filled={filled}
            >
              <polygon points={STAR_POINTS} />
            </svg>
            {captions ? (
              <span className={styles.caption} aria-hidden="true">
                {captions[i]}
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
