import type { CSSProperties, ReactNode } from "react";
import { useT } from "../i18n/useT";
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
  const portraitSize = variant === "compact" ? 32 : 38;
  const style = {
    "--slot-colour": `var(--kc-slot-${SLOT_COLOR_NAMES[slot]})`,
    "--kc-portrait-size": portraitSize,
  } as CSSProperties;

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
      <ChefPortrait chefId={player.chefId} size={portraitSize} />
      <div className={styles.body}>
        <span className={styles.head}>
          <span className={styles.name}>{player.displayName}</span>
          {isHost ? (
            <span className={styles.crown}>
              <Icon name="crown" size={15} title={t("lobby.host")} />
            </span>
          ) : null}
          {!player.connected ? (
            <span className={styles.status}>
              <Icon name="wifiOff" size={16} title={t("lobby.disconnected")} />
            </span>
          ) : null}
        </span>
        <span className={styles.sub}>
          {isYou ? <span className={styles.role}>{t("common.you")}</span> : null}
          {/* The crown says it to a screen reader. */}
          {isHost ? (
            <span className={styles.role} aria-hidden="true">
              {t("lobby.host")}
            </span>
          ) : null}
          <span className={player.ready ? styles.ready : styles.notReady}>
            {t(player.ready ? "lobby.ready" : "lobby.notReady")}
          </span>
        </span>
        {extra}
      </div>
    </div>
  );
}
