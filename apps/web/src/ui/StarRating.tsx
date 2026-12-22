import type { CSSProperties } from "react";
import { useT } from "../i18n/useT";
import { cx } from "./cx";
import styles from "./StarRating.module.css";

const SIZES = { sm: 16, md: 32, lg: 56 } as const;
const STAR_POINTS =
  "12,2.5 14.9,8.9 21.8,9.6 16.6,14.2 18.1,21 12,17.5 5.9,21 7.4,14.2 2.2,9.6 9.1,8.9";

export function StarRating({
  stars,
  size = "md",
  reveal = false,
  captions,
}: {
  stars: 0 | 1 | 2 | 3;
  size?: "sm" | "md" | "lg";
  reveal?: boolean;
  captions?: readonly [string, string, string];
}) {
  const t = useT();
  const px = SIZES[size];
  return (
    <div className={styles.root} role="img" aria-label={t("common.a11y.stars", { n: stars })}>
      {[0, 1, 2].map((i) => {
        const filled = i < stars;
        return (
          <div key={i} className={styles.item}>
            <svg
              className={cx(styles.star, reveal && styles.reveal)}
              style={{ "--star-index": i, "--star-size": px } as CSSProperties}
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
