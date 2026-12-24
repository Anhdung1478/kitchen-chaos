import { useT } from "../i18n/useT";
import { cx } from "./cx";
import { useEntry } from "./entry";
import styles from "./Logo.module.css";

/** The game's name as its logo: two lines of drawn letters with an ink edge, a chef's hat on the first. */
export function Logo({ as: Tag = "h1", className }: { as?: "h1" | "p"; className?: string }) {
  const [first, ...rest] = useT()("common.appName").split(" ");
  const animationDelay = `${useEntry("logo")}ms`;
  return (
    <Tag className={cx(styles.logo, className)} data-testid="logo">
      <span className={styles.drawn} style={{ animationDelay }}>
        <svg className={styles.hat} viewBox="0 0 64 56" aria-hidden="true" focusable="false">
          <path
            className={styles.cloth}
            d="M14 34c-8-2-12-9-9-16 3-6 10-8 15-5 2-7 9-11 16-9 6 1 10 6 10 12 6-2 12 1 14 7 2 7-3 13-10 14v13H14z"
          />
          <path className={styles.band} d="M17 42h30" />
          <path className={styles.fold} d="M24 33v-6M32 34v-8M40 33v-6" />
        </svg>
        <span className={styles.first}>{first}</span>{" "}
        <span className={styles.second}>{rest.join(" ")}</span>
      </span>
    </Tag>
  );
}
