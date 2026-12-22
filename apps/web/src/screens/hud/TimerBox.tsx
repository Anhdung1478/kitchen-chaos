import { useEffect, useRef } from "react";
import { useT } from "../../i18n/useT";
import { useMatchHud } from "../../state/matchHud";
import { useToasts } from "../../state/toasts";
import { cx } from "../../ui/cx";
import styles from "./Hud.module.css";

/** Seconds at which the clock turns red. */
export const LAST_SECONDS = 30;

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * The match clock as m:ss. It changes once a second, so it is a `timer` that is not read out
 * (aria-live off); the last-30-seconds warning is a toast (a polite live region), once.
 */
export function TimerBox() {
  const t = useT();
  const seconds = useMatchHud((s) => s.timerSeconds);
  const playing = useMatchHud((s) => s.phase === "playing");
  const danger = playing && seconds <= LAST_SECONDS;
  const warned = useRef(false);
  const warn = playing && seconds > 0 && seconds <= LAST_SECONDS;

  useEffect(() => {
    if (seconds > LAST_SECONDS) warned.current = false;
    else if (warn && !warned.current) {
      warned.current = true;
      useToasts.getState().push("warning", t("hud.lastSeconds"));
    }
  }, [warn, seconds, t]);

  const text = formatClock(seconds);
  return (
    <div
      className={cx(styles.timer, text.length > 4 && styles.long, danger && styles.danger)}
      role="timer"
      aria-live="off"
      aria-label={`${t("hud.time")} ${text}`}
      data-testid="hud-timer"
      data-seconds={seconds}
    >
      {/* In the last seconds each one is a new element, so that the beat plays again. */}
      <span key={danger ? seconds : undefined} className={cx(danger && styles.tick)}>
        {text}
      </span>
    </div>
  );
}
