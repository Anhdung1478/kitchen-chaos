import type { CSSProperties, ReactNode } from "react";
import { useT } from "../i18n/useT";
import { Badge } from "./Badge";
import { ChefPortrait } from "./ChefPortrait";
import { cx } from "./cx";
import { Icon } from "./icons";
import { SLOT_COLOR_NAMES } from "./theme";
import styles from "./PlayerSlot.module.css";

export interface PlayerSlotPlayer {
  displayName: string;
  chefId: string;
  ready: boolean;
  connected: boolean;
  userId: string;
}

export function PlayerSlot({
  slot,
  player,
  isHost,
  isYou,
  variant = "lobby",
  extra,
  testId,
}: {
  slot: 0 | 1 | 2 | 3;
  player: PlayerSlotPlayer | null;
  isHost: boolean;
  isYou: boolean;
  variant?: "lobby" | "compact";
  extra?: ReactNode;
  testId?: string;
}) {
  const t = useT();
  const style = { "--slot-colour": `var(--kc-slot-${SLOT_COLOR_NAMES[slot]})` } as CSSProperties;
  const portraitSize = variant === "compact" ? 48 : 88;

  if (!player) {
    return (
      <div
        className={cx(styles.slot, styles[variant])}
        style={style}
        data-state="empty"
        data-slot={slot}
        data-testid={testId}
      >
        <svg
          className={styles.silhouette}
          width={portraitSize}
          height={portraitSize}
          viewBox="0 0 64 64"
          fill="currentColor"
          aria-hidden="true"
          focusable="false"
        >
          <circle cx="32" cy="38" r="14" />
          <path d="M19 30c-5-1-7-9-1-12 1-6 9-8 13-4 4-4 12-2 13 4 6 3 4 11-1 12v-2H19z" />
        </svg>
        <span className={styles.waiting}>{t("lobby.emptySlot")}</span>
      </div>
    );
  }

  return (
    <div
      className={cx(styles.slot, styles[variant])}
      style={style}
      data-state="filled"
      data-slot={slot}
      data-ready={player.ready}
      data-host={isHost}
      data-connected={player.connected}
      data-you={isYou}
      data-testid={testId}
    >
      <span className={styles.stripe} aria-hidden="true" />
      <ChefPortrait chefId={player.chefId} size={portraitSize} />
      <div className={styles.body}>
        <span className={styles.name}>{player.displayName}</span>
        <span className={styles.tags}>
          {isYou ? (
            <Badge variant="slot" slot={slot}>
              {t("common.you")}
            </Badge>
          ) : null}
          {isHost ? (
            <span className={styles.crown}>
              <Icon name="crown" size={22} title={t("lobby.host")} />
            </span>
          ) : null}
          {!player.connected ? (
            <span className={styles.status}>
              <Icon name="wifiOff" size={22} title={t("lobby.disconnected")} />
            </span>
          ) : null}
        </span>
        {player.ready ? (
          <span className={styles.stamp}>
            <Icon name="check" size={16} />
            {t("lobby.ready")}
          </span>
        ) : (
          <span className={styles.notReady}>{t("lobby.notReady")}</span>
        )}
        {extra}
      </div>
    </div>
  );
}
