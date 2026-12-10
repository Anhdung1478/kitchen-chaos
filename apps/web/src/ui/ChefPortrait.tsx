import { CHEF_COLORS } from "./theme";
import { useT } from "../i18n/useT";
import { cx } from "./cx";
import styles from "./ChefPortrait.module.css";

/** A chef's portrait: a circle in the chef's colour with a hat. Task 21 adds the rendered thumbnail. */
export function ChefPortrait({
  chefId,
  size = 64,
  className,
}: {
  chefId: string;
  size?: number;
  className?: string;
}) {
  const t = useT();
  const key = `chef.${chefId}`;
  const name = t.has(key) ? t(key) : chefId;
  const colour = CHEF_COLORS[chefId] ?? "var(--kc-cream-300)";
  return (
    <svg
      className={cx(styles.portrait, className)}
      width={size}
      height={size}
      viewBox="0 0 64 64"
      role="img"
      aria-label={t("common.a11y.chefPortrait", { chef: name })}
      data-chef={chefId}
    >
      <circle className={styles.bg} cx="32" cy="32" r="30" fill={colour} />
      <circle className={styles.face} cx="32" cy="38" r="14" />
      <circle className={styles.eye} cx="27" cy="38" r="2" />
      <circle className={styles.eye} cx="37" cy="38" r="2" />
      <path
        className={styles.hat}
        d="M19 30c-5-1-7-9-1-12 1-6 9-8 13-4 4-4 12-2 13 4 6 3 4 11-1 12v-2H19z"
      />
    </svg>
  );
}
