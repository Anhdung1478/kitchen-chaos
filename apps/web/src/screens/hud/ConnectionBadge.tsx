import { useT } from "../../i18n/useT";
import { useMatchHud, type HudConnection } from "../../state/matchHud";
import { Icon } from "../../ui/icons";
import styles from "./Hud.module.css";

/**
 * Online / Laggy / Offline: a small signal mark, and the word beside it as soon as the link is not
 * stable (colour is never the only sign of trouble). A stable link's word is there for screen readers.
 */
export function ConnectionBadge() {
  const t = useT();
  const status: HudConnection = useMatchHud((s) => s.connection);
  return (
    <span
      className={styles.connection}
      aria-live="polite"
      data-testid="hud-connection"
      data-status={status}
    >
      <span className={status === "good" ? "kc-visually-hidden" : undefined}>
        {t(`hud.connection.${status}`)}
      </span>
      <Icon name={status === "lost" ? "wifiOff" : "wifi"} size={16} />
    </span>
  );
}
